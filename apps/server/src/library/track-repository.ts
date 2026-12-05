/**
 * Репозиторий треков.
 * Отвечает за чтение и поиск треков в индексе библиотеки.
 * Не занимается записью — операции индексирования живут в scanner.ts.
 */

import { DatabaseSync } from "node:sqlite";
import type { FolderTrack } from "@shumi/shared";
import type { TrackRow } from "./contracts.js";
import { mapTrackRow } from "./track-metadata.js";

/** Возвращает объект с функциями доступа к трекам. */
export function createTrackRepository(db: DatabaseSync) {
  const selectTracksByFolder = db.prepare(`
    SELECT path, file_name, title, artist, album, genre, year, duration_label, stream_path, artwork_path, start_offset_seconds, end_offset_seconds
    FROM tracks
    WHERE parent_path = ?
    ORDER BY file_name COLLATE NOCASE
  `);

  const selectTrackByPath = db.prepare(`
    SELECT path, file_name, title, artist, album, genre, year, duration_label, stream_path, artwork_path, start_offset_seconds, end_offset_seconds
    FROM tracks
    WHERE path = ?
    LIMIT 1
  `);

  // Полнотекстовый поиск с приоритизацией: точное совпадение > начало строки > любое вхождение
  const searchIndexedTracks = db.prepare(`
    SELECT path, file_name, title, artist, album, genre, year, duration_label, stream_path, artwork_path, start_offset_seconds, end_offset_seconds
    FROM tracks
    WHERE
      lower(title) LIKE ? OR
      lower(COALESCE(artist, '')) LIKE ? OR
      lower(COALESCE(album, '')) LIKE ? OR
      lower(file_name) LIKE ? OR
      lower(path) LIKE ?
    ORDER BY
      CASE
        WHEN lower(title) = ? THEN 0
        WHEN lower(COALESCE(artist, '')) = ? THEN 1
        WHEN lower(COALESCE(album, '')) = ? THEN 2
        WHEN instr(lower(title), ?) = 1 THEN 3
        WHEN instr(lower(COALESCE(artist, '')), ?) = 1 THEN 4
        WHEN instr(lower(COALESCE(album, '')), ?) = 1 THEN 5
        WHEN instr(lower(file_name), ?) = 1 THEN 6
        ELSE 7
      END,
      title COLLATE NOCASE,
      artist COLLATE NOCASE,
      file_name COLLATE NOCASE
    LIMIT ?
  `);

  const updateIndexedTrackTags = db.prepare(`
    UPDATE tracks
    SET title = @title,
        artist = @artist,
        album = @album,
        genre = @genre,
        year = @year,
        duration_label = @durationLabel,
        artwork_path = @artworkPath,
        file_size = COALESCE(@fileSize, file_size),
        mtime_ms = COALESCE(@mtimeMs, mtime_ms),
        indexed_at = @indexedAt
    WHERE path = @path
  `);

  const updateCollectionTrackTags = db.prepare(`
    UPDATE collection_tracks
    SET title = @title,
        artist = @artist,
        album = @album,
        genre = @genre,
        year = @year,
        duration_label = @durationLabel,
        artwork_path = @artworkPath
    WHERE path = @path
  `);

  const updateHistoryTrackTags = db.prepare(`
    UPDATE play_history
    SET title = @title,
        artist = @artist,
        album = @album,
        genre = @genre,
        year = @year,
        duration_label = @durationLabel,
        artwork_path = @artworkPath
    WHERE path = @path
  `);

  function updateTrackTagsTransaction(track: FolderTrack, fileState?: { fileSize: number; mtimeMs: number }): void {
    const tagPayload = {
      path: track.path,
      title: track.title,
      artist: track.artist,
      album: track.album,
      genre: track.genre,
      year: track.year,
      durationLabel: track.durationLabel,
      artworkPath: track.artworkPath ?? null,
    };
    const indexedTrackPayload = {
      ...tagPayload,
      fileSize: fileState?.fileSize ?? null,
      mtimeMs: fileState?.mtimeMs ?? null,
      indexedAt: new Date().toISOString(),
    };

    db.exec("BEGIN");

    try {
      updateIndexedTrackTags.run(indexedTrackPayload);
      updateCollectionTrackTags.run(tagPayload);
      updateHistoryTrackTags.run(tagPayload);
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }

  /**
   * Возвращает все треки из указанной папки, отсортированные по имени файла.
   */
  function getTracksByFolder(folderPath: string): FolderTrack[] {
    return selectTracksByFolder.all(folderPath).map((row) => mapTrackRow(row as unknown as TrackRow));
  }

  /** Алиас для getTracksByFolder — используется для явного указания, что папка уже проиндексирована. */
  function getIndexedTracksByFolder(folderPath: string): FolderTrack[] {
    return getTracksByFolder(folderPath);
  }

  /**
   * Возвращает трек по абсолютному пути или null, если трек не найден.
   */
  function getTrackByPath(trackPath: string): FolderTrack | null {
    const row = selectTrackByPath.get(trackPath) as TrackRow | undefined;
    return row === undefined ? null : mapTrackRow(row);
  }

  /**
   * Ищет треки по запросу в полях title, artist, album, file_name, path.
   * Результаты отсортированы от точных совпадений к частичным.
   * @param query — поисковая строка
   * @param limit — максимальное количество результатов (по умолчанию 200)
   */
  function searchTracks(query: string, limit = 200): FolderTrack[] {
    const normalizedQuery = query.trim().toLocaleLowerCase();
    const normalizedLimit = Number.isInteger(limit) && limit > 0 ? limit : 200;

    if (normalizedQuery.length === 0) {
      return [];
    }

    const likeQuery = `%${normalizedQuery}%`;

    return searchIndexedTracks
      .all(
        likeQuery, likeQuery, likeQuery, likeQuery, likeQuery,
        normalizedQuery, normalizedQuery, normalizedQuery,
        normalizedQuery, normalizedQuery, normalizedQuery, normalizedQuery,
        normalizedLimit,
      )
      .map((row) => mapTrackRow(row as unknown as TrackRow));
  }

  function updateTrackTags(track: FolderTrack, fileState?: { fileSize: number; mtimeMs: number }): FolderTrack {
    updateTrackTagsTransaction(track, fileState);
    return getTrackByPath(track.path) ?? track;
  }

  return {
    getTracksByFolder,
    getIndexedTracksByFolder,
    getTrackByPath,
    searchTracks,
    updateTrackTags,
  };
}
