/**
 * Сканер музыкальной библиотеки.
 * Отвечает за обход файловой системы, извлечение метаданных треков,
 * ведение индекса папок и управление машиной состояний ресканирования.
 */

import { stat } from "node:fs/promises";
import type { BigIntStats } from "node:fs";
import { dirname, extname, join, resolve, sep } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { FolderTrack, LibraryRescanStatus, MusicRoot } from "@shumi/shared";
import { parseCueSheet } from "./cue.js";
import { createIdleRescanStatus, RescanStoppedError } from "./defaults.js";
import { readTrackMetadata } from "./track-metadata.js";

import { FolderUnavailableError, AUDIO_EXTENSIONS, readMediaDirectory } from "./media-files.js";

/** Зависимости, необходимые сканеру из других репозиториев. */
interface ScannerDeps {
  /** Возвращает уже проиндексированные треки из папки (для проверки изменений). */
  getTracksByFolder: (folderPath: string) => FolderTrack[];
  /** Возвращает список всех корней библиотеки. */
  getMusicRoots: () => MusicRoot[];
  rememberFile?: (path: string, info: BigIntStats) => Promise<boolean>;
}

/** Возвращает объект с функциями сканирования и управления статусом ресканирования. */
export function createScanner(db: DatabaseSync, deps: ScannerDeps) {
  // --- Подготовленные запросы ---

  const selectTrackState = db.prepare(`
    SELECT file_size, mtime_ms FROM tracks WHERE path = ?
  `);

  const upsertTrack = db.prepare(`
    INSERT INTO tracks (
      path, parent_path, file_name, title, artist, album, genre, year, duration_label,
      stream_path, artwork_path, start_offset_seconds, end_offset_seconds,
      file_size, mtime_ms, indexed_at
    ) VALUES (
      @path, @parentPath, @fileName, @title, @artist, @album, @genre, @year, @durationLabel,
      @streamPath, @artworkPath, @startOffsetSeconds, @endOffsetSeconds,
      @fileSize, @mtimeMs, @indexedAt
    )
    ON CONFLICT(path) DO UPDATE SET
      parent_path = excluded.parent_path,
      file_name = excluded.file_name,
      title = excluded.title,
      artist = excluded.artist,
      album = excluded.album,
      genre = excluded.genre,
      year = excluded.year,
      duration_label = excluded.duration_label,
      stream_path = excluded.stream_path,
      artwork_path = excluded.artwork_path,
      start_offset_seconds = excluded.start_offset_seconds,
      end_offset_seconds = excluded.end_offset_seconds,
      file_size = excluded.file_size,
      mtime_ms = excluded.mtime_ms,
      indexed_at = excluded.indexed_at
    WHERE tracks.parent_path IS NOT excluded.parent_path OR
      tracks.file_name IS NOT excluded.file_name OR
      tracks.title IS NOT excluded.title OR
      tracks.artist IS NOT excluded.artist OR
      tracks.album IS NOT excluded.album OR
      tracks.genre IS NOT excluded.genre OR
      tracks.year IS NOT excluded.year OR
      tracks.duration_label IS NOT excluded.duration_label OR
      tracks.stream_path IS NOT excluded.stream_path OR
      tracks.artwork_path IS NOT excluded.artwork_path OR
      tracks.start_offset_seconds IS NOT excluded.start_offset_seconds OR
      tracks.end_offset_seconds IS NOT excluded.end_offset_seconds OR
      tracks.file_size IS NOT excluded.file_size OR
      tracks.mtime_ms IS NOT excluded.mtime_ms
  `);

  const markFolderScanned = db.prepare(`
    INSERT INTO scanned_folders (path, last_scanned_at) VALUES (?, ?)
    ON CONFLICT(path) DO UPDATE SET last_scanned_at = excluded.last_scanned_at
  `);

  const selectScannedFolder = db.prepare(`
    SELECT path FROM scanned_folders WHERE path = ?
  `);

  const selectScannedFoldersByRoot = db.prepare(`
    SELECT path FROM scanned_folders WHERE path = ? OR instr(path, ?) = 1
  `);

  const deleteTrackByPath = db.prepare(`
    DELETE FROM tracks WHERE path = ?
  `);

  const deleteFolderTracks = db.prepare("DELETE FROM tracks WHERE parent_path = ?");
  const deleteScannedFolder = db.prepare("DELETE FROM scanned_folders WHERE path = ?");

  const deleteTracksByRootPrefix = db.prepare(`
    DELETE FROM tracks WHERE path = ? OR instr(path, ?) = 1
  `);

  const deleteScannedFoldersByRootPrefix = db.prepare(`
    DELETE FROM scanned_folders WHERE path = ? OR instr(path, ?) = 1
  `);

  // --- Состояние машины ресканирования ---
  // Используем числовой ID для различения параллельных запросов на остановку

  let rescanStatus: LibraryRescanStatus = createIdleRescanStatus();
  let scanTask = Promise.resolve();
  let closing = false;
  let activeRescanId = 0;
  let stopRequestedRescanId: number | null = null;

  // --- Вспомогательные функции ---

  /** Проверяет, была ли уже просканирована указанная папка. */
  function hasFolderBeenScanned(folderPath: string): boolean {
    return selectScannedFolder.get(folderPath) !== undefined;
  }

  /**
   * Очищает индекс треков и отметки сканирования для корня и всех его подпапок.
   * Используется при удалении корня.
   */
  function clearRootIndex(rootPath: string): void {
    const normalizedPath = resolve(rootPath);
    const prefix = normalizedPath.endsWith(sep) ? normalizedPath : normalizedPath + sep;
    deleteTracksByRootPrefix.run(normalizedPath, prefix);
    deleteScannedFoldersByRootPrefix.run(normalizedPath, prefix);
  }

  /**
   * Синхронизирует индекс треков одной папки с файловой системой:
   * - Обрабатывает CUE-листы (виртуальные треки на основе одного аудиофайла)
   * - Для одиночных аудиофайлов пропускает неизменённые (по размеру и mtime)
   * - Удаляет записи о файлах, которые были удалены с диска
   */
  async function syncFolder(folderPath: string, entries: Awaited<ReturnType<typeof readMediaDirectory>>, full = false): Promise<FolderTrack[]> {
    if (stopRequestedRescanId === activeRescanId && rescanStatus.active) {
      throw new RescanStoppedError();
    }

    const roots = deps.getMusicRoots().map(root => root.path);
    const cueFiles = entries
      .filter((e) => e.isFile() && extname(e.name).toLowerCase() === ".cue")
      .sort((a, b) => a.name.localeCompare(b.name, "en"));

    const audioFiles = entries
      .filter((e) => e.isFile() && AUDIO_EXTENSIONS.has(extname(e.name).toLowerCase()))
      .sort((a, b) => a.name.localeCompare(b.name, "en"));

    const existingTracks = new Map(
      deps.getTracksByFolder(folderPath).map((track) => [track.path, track]),
    );

    // Пути аудиофайлов, на которые ссылаются CUE-листы: их не обрабатываем как самостоятельные треки
    const referencedAudioPaths = new Set<string>();
    const cueTracks: FolderTrack[] = [];

    // Сначала обрабатываем CUE-листы
    for (const entry of cueFiles) {
      if (stopRequestedRescanId === activeRescanId && rescanStatus.active) {
        throw new RescanStoppedError();
      }

      const cuePath = join(folderPath, entry.name);

      const parsedCue = await parseCueSheet(cuePath, entry.name, roots);
      parsedCue.referencedAudioPaths.forEach((p) => referencedAudioPaths.add(p));
      cueTracks.push(...parsedCue.tracks);

      const cueStats = await stat(cuePath);
      const indexedAt = new Date().toISOString();

      for (const track of parsedCue.tracks) {
        upsertTrack.run({
          path: track.path,
          parentPath: folderPath,
          fileName: track.name,
          title: track.title,
          artist: track.artist,
          album: track.album,
          genre: track.genre,
          year: track.year,
          durationLabel: track.durationLabel,
          streamPath: track.streamPath ?? null,
          artworkPath: track.artworkPath ?? null,
          startOffsetSeconds: track.startOffsetSeconds ?? null,
          endOffsetSeconds: track.endOffsetSeconds ?? null,
          fileSize: cueStats.size,
          mtimeMs: cueStats.mtimeMs,
          indexedAt,
        });
      }
    }

    // Затем обрабатываем самостоятельные аудиофайлы
    for (const entry of audioFiles) {
      if (stopRequestedRescanId === activeRescanId && rescanStatus.active) {
        throw new RescanStoppedError();
      }

      const trackPath = join(folderPath, entry.name);

      // Пропускаем файлы, которые уже включены в CUE-лист
      if (referencedAudioPaths.has(resolve(trackPath))) continue;

      const trackStats = await stat(trackPath);
      const moved = deps.rememberFile ? await deps.rememberFile(trackPath, await stat(trackPath, { bigint: true })) : false;
      const currentState = selectTrackState.get(trackPath) as
        | { file_size: number; mtime_ms: number }
        | undefined;

      // Пропускаем файл, если его размер и время изменения совпадают с ранее проиндексированными
      if (
        !full && !moved && currentState !== undefined &&
        currentState.file_size === trackStats.size &&
        currentState.mtime_ms === trackStats.mtimeMs &&
        existingTracks.has(trackPath)
      ) {
        continue;
      }

      const track = await readTrackMetadata(trackPath, entry.name, roots);

      upsertTrack.run({
        path: track.path,
        parentPath: folderPath,
        fileName: track.name,
        title: track.title,
        artist: track.artist,
        album: track.album,
        genre: track.genre,
        year: track.year,
        durationLabel: track.durationLabel,
        streamPath: null,
        artworkPath: null,
        startOffsetSeconds: null,
        endOffsetSeconds: null,
        fileSize: trackStats.size,
        mtimeMs: trackStats.mtimeMs,
        indexedAt: new Date().toISOString(),
      });
    }

    // Удаляем из индекса треки, файлы которых больше не существуют
    const currentPaths = new Set<string>(cueTracks.map((t) => t.path));
    for (const entry of audioFiles) {
      const trackPath = join(folderPath, entry.name);
      if (!referencedAudioPaths.has(resolve(trackPath))) {
        currentPaths.add(trackPath);
      }
    }
    for (const existingTrack of existingTracks.values()) {
      if (!currentPaths.has(existingTrack.path)) {
        deleteTrackByPath.run(existingTrack.path);
      }
    }

    markFolderScanned.run(folderPath, new Date().toISOString());
    return deps.getTracksByFolder(folderPath);
  }

  function readEntries(path: string) {
    return readMediaDirectory(path, deps.getMusicRoots().map(root => root.path));
  }

  // --- Публичный API ---

  /**
   * Возвращает треки из папки.
   * Если папка ещё не проиндексирована — синхронизирует её и возвращает результат.
   */
  async function ensureFolderIndexed(folderPath: string): Promise<FolderTrack[]> {
    if (!hasFolderBeenScanned(folderPath)) {
      return syncFolder(folderPath, await readEntries(folderPath));
    }
    return deps.getTracksByFolder(folderPath);
  }

  /**
   * Рекурсивно возвращает все треки из папки и её подпапок.
   * Индексирует папки, которые ещё не были просканированы.
   */
  async function ensureFolderTreeIndexed(folderPath: string, unavailable: string[] = []): Promise<FolderTrack[]> {
    const directTracks = await ensureFolderIndexed(folderPath);
    const entries = await readMediaDirectory(folderPath, deps.getMusicRoots().map(root => root.path));
    const directories = entries
      .filter((e) => e.isDirectory())
      .sort((a, b) => a.name.localeCompare(b.name, "en"));

    const descendantTracks: FolderTrack[] = [];
    for (const directory of directories) {
      const childPath = join(folderPath, directory.name);
      try {
        for (const track of await ensureFolderTreeIndexed(childPath, unavailable)) descendantTracks.push(track);
      } catch (error) {
        if (!(error instanceof FolderUnavailableError)) throw error;
        unavailable.push(childPath);
      }
    }
    return [...directTracks, ...descendantTracks];
  }

  /** Возвращает текущий статус ресканирования (снимок состояния). */
  function getRescanStatus(): LibraryRescanStatus {
    return { ...rescanStatus, rootPaths: [...rescanStatus.rootPaths] };
  }

  /**
   * Запрашивает остановку активного ресканирования.
   * Сканер завершит текущий файл и остановится при следующей проверке.
   */
  function stopRescan(): void {
    if (!rescanStatus.active) return;
    stopRequestedRescanId = activeRescanId;
  }

  /**
   * Запускает асинхронное ресканирование указанных корневых папок.
   * Если ресканирование уже идёт — игнорирует вызов.
   *
   * @param roots — список путей для сканирования
   * @param startMessage — сообщение в лог при начале
   * @param completeMessage — сообщение при успехе
   * @param errorMessage — сообщение при ошибке
   */
  function startRescan(
    roots: string[],
    startMessage: string,
    completeMessage: string,
    errorMessage: string,
    incremental = false,
  ): void {
    if (closing || rescanStatus.active) {
      console.info("Library rescan already in progress");
      return;
    }

    const normalizedRoots = roots.map((root) => resolve(root));
    activeRescanId += 1;
    stopRequestedRescanId = null;
    const rescanId = activeRescanId;

    rescanStatus = {
      active: true,
      phase: "scanning",
      rootPaths: normalizedRoots,
      foldersTotal: null,
      foldersScanned: 0,
      tracksProcessed: 0,
      currentPath: normalizedRoots[0] ?? null,
      startedAt: new Date().toISOString(),
      finishedAt: null,
      error: null,
    };

    // Запускаем сканирование в фоне (не блокируем событийный цикл)
    scanTask = (async () => {
      try {
        console.info(startMessage);

        const visited = new Set<string>();
        const unavailable = new Set<string>();
        async function visit(path: string): Promise<void> {
          if (stopRequestedRescanId === rescanId) throw new RescanStoppedError();
          if (visited.has(path)) return;
          let entries: Awaited<ReturnType<typeof readEntries>> = [];
          try {
            entries = await readEntries(path);
            const tracks = await syncFolder(path, entries, !incremental);
            visited.add(path);
            rescanStatus.foldersScanned++;
            rescanStatus.tracksProcessed += tracks.length;
            rescanStatus.currentPath = path;
          } catch (error) {
            if (!(error instanceof FolderUnavailableError) &&
                !(error instanceof Error && "syscall" in error)) throw error;
            unavailable.add(path);
            console.warn("Skipping unavailable music folder", path, error);
          }
          for (const entry of entries) {
            if (entry.isDirectory()) await visit(join(path, entry.name));
          }
        }
        for (const root of normalizedRoots) await visit(root);
        if (stopRequestedRescanId === rescanId) throw new RescanStoppedError();

        for (const root of normalizedRoots) {
          const folders = selectScannedFoldersByRoot.all(root, root.endsWith(sep) ? root : root + sep);
          for (const row of folders) {
            const path = String(row.path);
            if (visited.has(path)) continue;
            // A missing child is confirmed only by the listing of a readable ancestor.
            let ancestor = path;
            while (ancestor !== root && !unavailable.has(ancestor) && !visited.has(ancestor)) {
              ancestor = dirname(ancestor);
            }
            if (visited.has(ancestor) && !unavailable.has(ancestor)) {
              deleteFolderTracks.run(path);
              deleteScannedFolder.run(path);
            }
          }
        }

        rescanStatus = {
          ...rescanStatus,
          active: false,
          phase: unavailable.size ? "partial" : "completed",
          error: unavailable.size ? "Some music folders are unavailable" : null,
          currentPath: null,
          finishedAt: new Date().toISOString(),
        };
        console.info(completeMessage);
      } catch (error) {
        if (error instanceof RescanStoppedError) {
          rescanStatus = {
            ...rescanStatus,
            active: false,
            phase: "stopped",
            currentPath: null,
            finishedAt: new Date().toISOString(),
            error: null,
          };
          console.info("Library rescan stopped");
          return;
        }

        rescanStatus = {
          ...rescanStatus,
          active: false,
          phase: "failed",
          finishedAt: new Date().toISOString(),
          error: "Library scan failed; see server log",
        };
        console.error(errorMessage, error);
      }
    })();
  }

  /** Запускает полное ресканирование всех корней. */
  function rescanAllRoots(): void {
    startRescan(
      deps.getMusicRoots().map((root) => root.path),
      "Starting library index scan",
      "Library index scan completed",
      "Library index scan failed",
    );
  }

  /** Запускает ресканирование одного корня. */
  function rescanRoot(rootPath: string): void {
    const normalizedPath = resolve(rootPath);
    startRescan(
      [normalizedPath],
      `Starting library rescan for ${normalizedPath}`,
      `Library rescan completed for ${normalizedPath}`,
      `Library rescan failed for ${normalizedPath}`,
    );
  }

  /** Сверяет сохранённый индекс с файловой системой без его предварительной очистки. */
  function startBackgroundScan(roots: string[]): void {
    startRescan(
      roots,
      "Starting incremental library index scan",
      "Incremental library index scan completed",
      "Incremental library index scan failed",
      true,
    );
  }

  return {
    async stop() {
      closing = true;
      stopRescan();
      await scanTask;
    },
    clearRootIndex,
    ensureFolderIndexed,
    ensureFolderTreeIndexed,
    getRescanStatus,
    stopRescan,
    rescanAllRoots,
    rescanRoot,
    startBackgroundScan,
  };
}
