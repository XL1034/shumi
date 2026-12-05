/**
 * Репозиторий коллекций и избранного.
 * Управляет пользовательскими плейлистами и системной коллекцией «Избранное».
 */

import { DatabaseSync } from "node:sqlite";
import type { CollectionDetails, CollectionSummary, FolderTrack } from "@shumi/shared";
import type { CollectionRow, CollectionTrackRow } from "./contracts.js";
import { FAVORITES_COLLECTION_KEY, FAVORITES_COLLECTION_NAME } from "./defaults.js";
import { applyMetadataEncodingOverlay } from "./track-metadata.js";

/** Возвращает объект с функциями управления коллекциями. */
export function createCollectionRepository(db: DatabaseSync) {
  const selectCollections = db.prepare(`
    SELECT
      c.id, c.name, c.system_key, c.updated_at,
      COUNT(ct.position) AS track_count
    FROM collections c
    LEFT JOIN collection_tracks ct ON ct.collection_id = c.id
    WHERE c.user_id = ?
    GROUP BY c.id
    ORDER BY
      CASE WHEN c.system_key = 'favorites' THEN 0 ELSE 1 END,
      c.updated_at DESC,
      c.name COLLATE NOCASE
  `);

  const selectCollection = db.prepare(`
    SELECT id, name, system_key, updated_at
    FROM collections WHERE user_id = ? AND id = ?
  `);

  const selectCollectionBySystemKey = db.prepare(`
    SELECT id, name, updated_at
    FROM collections WHERE user_id = ? AND system_key = ?
  `);

  const selectCollectionTracks = db.prepare(`
    SELECT collection_id, position, path, file_name, title, artist, album, genre, year,
           duration_label, stream_path, artwork_path, start_offset_seconds, end_offset_seconds
    FROM collection_tracks WHERE collection_id = ? ORDER BY position
  `);

  const insertCollection = db.prepare(`
    INSERT INTO collections (user_id, name, system_key, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?)
  `);

  const insertCollectionTrack = db.prepare(`
    INSERT INTO collection_tracks (
      collection_id, position, path, file_name, title, artist, album, genre, year,
      duration_label, stream_path, artwork_path, start_offset_seconds, end_offset_seconds
    ) VALUES (
      @collectionId, @position, @path, @fileName, @title, @artist, @album, @genre, @year,
      @durationLabel, @streamPath, @artworkPath, @startOffsetSeconds, @endOffsetSeconds
    )
  `);

  const deleteCollectionTracks = db.prepare(`
    DELETE FROM collection_tracks WHERE collection_id = ?
  `);

  const selectCollectionMaxPosition = db.prepare(`
    SELECT COALESCE(MAX(position), -1) AS max_position
    FROM collection_tracks WHERE collection_id = ?
  `);

  const updateCollectionTimestamp = db.prepare(`
    UPDATE collections SET updated_at = ? WHERE user_id = ? AND id = ?
  `);

  const updateCollectionName = db.prepare(`
    UPDATE collections SET name = ?, updated_at = ? WHERE user_id = ? AND id = ?
  `);

  const deleteCollection = db.prepare(`
    DELETE FROM collections WHERE user_id = ? AND id = ?
  `);

  const deleteCollectionTrackByPath = db.prepare(`
    DELETE FROM collection_tracks WHERE collection_id = ? AND path = ?
  `);

  const selectFavoriteTrackPaths = db.prepare(`
    SELECT path FROM collection_tracks WHERE collection_id = ? ORDER BY position
  `);

  // --- Вспомогательные функции ---

  function mapCollectionSummary(row: CollectionRow): CollectionSummary {
    return {
      id: row.id,
      name: row.name,
      trackCount: row.track_count,
      updatedAt: row.updated_at,
      systemKey: row.system_key,
    };
  }

  function mapCollectionTrackRow(row: CollectionTrackRow): FolderTrack {
    return applyMetadataEncodingOverlay({
      name: row.file_name,
      path: row.path,
      title: row.title,
      artist: row.artist,
      album: row.album,
      genre: row.genre,
      year: row.year,
      durationLabel: row.duration_label,
      streamPath: row.stream_path,
      artworkPath: row.artwork_path,
      startOffsetSeconds: row.start_offset_seconds,
      endOffsetSeconds: row.end_offset_seconds,
    });
  }

  /** Удаляет дубликаты треков по пути, сохраняя первое вхождение. */
  function dedupeTracks(tracks: FolderTrack[]): FolderTrack[] {
    const seenPaths = new Set<string>();
    const result: FolderTrack[] = [];
    for (const track of tracks) {
      if (!seenPaths.has(track.path)) {
        seenPaths.add(track.path);
        result.push(track);
      }
    }
    return result;
  }

  /** Вставляет объект трека в таблицу collection_tracks на указанную позицию. */
  function insertTrack(collectionId: number, position: number, track: FolderTrack): void {
    insertCollectionTrack.run({
      collectionId,
      position,
      path: track.path,
      fileName: track.name,
      title: track.rawTitle ?? track.title,
      artist: track.rawArtist ?? track.artist,
      album: track.rawAlbum ?? track.album,
      genre: track.rawGenre ?? track.genre,
      year: track.year,
      durationLabel: track.durationLabel,
      streamPath: track.streamPath ?? null,
      artworkPath: track.artworkPath ?? null,
      startOffsetSeconds: track.startOffsetSeconds ?? null,
      endOffsetSeconds: track.endOffsetSeconds ?? null,
    });
  }

  /**
   * Полностью заменяет треки коллекции на новый список.
   * Перед вставкой удаляет дубликаты по пути.
   */
  function replaceCollectionTracks(userId: number, collectionId: number, tracks: FolderTrack[]): void {
    deleteCollectionTracks.run(collectionId);
    dedupeTracks(tracks).forEach((track, index) => insertTrack(collectionId, index, track));
    updateCollectionTimestamp.run(new Date().toISOString(), userId, collectionId);
  }

  /**
   * Добавляет треки в конец коллекции без замены существующих.
   */
  function appendTracksToCollection(userId: number, collectionId: number, tracks: FolderTrack[]): void {
    const basePosition =
      ((selectCollectionMaxPosition.get(collectionId) as { max_position: number } | undefined)?.max_position ?? -1) + 1;
    tracks.forEach((track, index) => insertTrack(collectionId, basePosition + index, track));
    updateCollectionTimestamp.run(new Date().toISOString(), userId, collectionId);
  }

  /**
   * Вставляет треки в указанную позицию списка.
   * Позиция зажимается в диапазоне [0, existingTracks.length].
   */
  function insertTracksIntoCollection(
    userId: number,
    collectionId: number,
    existingTracks: FolderTrack[],
    tracksToInsert: FolderTrack[],
    insertionIndex: number,
  ): void {
    const clampedIndex = Math.max(0, Math.min(insertionIndex, existingTracks.length));
    replaceCollectionTracks(userId, collectionId, [
      ...existingTracks.slice(0, clampedIndex),
      ...tracksToInsert,
      ...existingTracks.slice(clampedIndex),
    ]);
  }

  // --- Публичный API ---

  /** Возвращает список всех коллекций пользователя (без треков). */
  function getCollections(userId: number): CollectionSummary[] {
    return selectCollections.all(userId).map((row) => mapCollectionSummary(row as unknown as CollectionRow));
  }

  /**
   * Возвращает коллекцию с треками или null, если коллекция не найдена.
   */
  function getCollection(userId: number, collectionId: number): CollectionDetails | null {
    const collectionRow = selectCollection.get(userId, collectionId) as
      | { id: number; name: string; system_key: string | null; updated_at: string }
      | undefined;

    if (collectionRow === undefined) return null;

    const tracks = selectCollectionTracks
      .all(collectionId)
      .map((row) => mapCollectionTrackRow(row as unknown as CollectionTrackRow));

    return {
      id: collectionRow.id,
      name: collectionRow.name,
      trackCount: tracks.length,
      updatedAt: collectionRow.updated_at,
      systemKey: collectionRow.system_key,
      tracks,
    };
  }

  /**
   * Создаёт новую пользовательскую коллекцию с начальным набором треков.
   */
  function createCollection(userId: number, name: string, tracks: FolderTrack[]): CollectionDetails {
    const timestamp = new Date().toISOString();
    const result = insertCollection.run(userId, name.trim(), null, timestamp, timestamp);
    const collectionId = Number(result.lastInsertRowid);
    if (tracks.length > 0) {
      replaceCollectionTracks(userId, collectionId, tracks);
    }
    return getCollection(userId, collectionId) as CollectionDetails;
  }

  /**
   * Добавляет треки в коллекцию.
   * Если insertionIndex не задан, треки добавляются в начало (перед существующими).
   */
  function addTracksToCollection(
    userId: number,
    collectionId: number,
    tracks: FolderTrack[],
    insertionIndex?: number,
  ): CollectionDetails | null {
    const collection = getCollection(userId, collectionId);
    if (collection === null) return null;

    if (insertionIndex === undefined) {
      replaceCollectionTracks(userId, collectionId, [...tracks, ...collection.tracks]);
    } else {
      insertTracksIntoCollection(userId, collectionId, collection.tracks, tracks, insertionIndex);
    }

    return getCollection(userId, collectionId);
  }

  /**
   * Переименовывает коллекцию. Системные коллекции переименовать нельзя.
   */
  function updateCollection(userId: number, collectionId: number, name: string): CollectionDetails | null {
    const collection = getCollection(userId, collectionId);
    if (collection === null || collection.systemKey !== null) return null;
    updateCollectionName.run(name.trim(), new Date().toISOString(), userId, collectionId);
    return getCollection(userId, collectionId);
  }

  /**
   * Удаляет коллекцию. Системные коллекции удалить нельзя.
   * @returns true если коллекция была удалена
   */
  function removeCollection(userId: number, collectionId: number): boolean {
    const collection = getCollection(userId, collectionId);
    if (collection === null || collection.systemKey !== null) return false;
    deleteCollection.run(userId, collectionId);
    return true;
  }

  /**
   * Удаляет трек из коллекции. Запрещено для системных коллекций, кроме «Избранного».
   */
  function removeTrackFromCollection(userId: number, collectionId: number, trackPath: string): CollectionDetails | null {
    const collection = getCollection(userId, collectionId);
    if (collection === null) return null;
    if (collection.systemKey !== null && collection.systemKey !== FAVORITES_COLLECTION_KEY) return null;

    deleteCollectionTrackByPath.run(collectionId, trackPath);
    updateCollectionTimestamp.run(new Date().toISOString(), userId, collectionId);
    return getCollection(userId, collectionId);
  }

  /**
   * Перемещает трек в разрыв исходного списка с индексом insertionIndex.
   * Разрешено для пользовательских коллекций и системного «Избранного».
   */
  function reorderCollectionTrack(
    userId: number,
    collectionId: number,
    trackPath: string,
    insertionIndex: number,
  ): CollectionDetails | null {
    const collection = getCollection(userId, collectionId);
    if (collection === null) return null;
    if (collection.systemKey !== null && collection.systemKey !== FAVORITES_COLLECTION_KEY) return null;

    const sourceIndex = collection.tracks.findIndex((track) => track.path === trackPath);
    if (sourceIndex < 0) return null;

    const clampedInsertionIndex = Math.max(0, Math.min(insertionIndex, collection.tracks.length));
    const targetIndex = clampedInsertionIndex > sourceIndex
      ? clampedInsertionIndex - 1
      : clampedInsertionIndex;

    if (targetIndex === sourceIndex) return collection;

    const nextTracks = [...collection.tracks];
    const [movedTrack] = nextTracks.splice(sourceIndex, 1);
    if (movedTrack === undefined) return null;
    nextTracks.splice(targetIndex, 0, movedTrack);

    db.exec("BEGIN");
    try {
      replaceCollectionTracks(userId, collectionId, nextTracks);
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }

    return getCollection(userId, collectionId);
  }

  // --- Избранное ---

  /**
   * Возвращает или создаёт системную коллекцию «Избранное» для пользователя.
   * @returns ID коллекции «Избранное»
   */
  function ensureFavoritesCollection(userId: number): number {
    const existing = selectCollectionBySystemKey.get(userId, FAVORITES_COLLECTION_KEY) as
      | { id: number; name: string; updated_at: string }
      | undefined;

    if (existing !== undefined) return existing.id;

    const timestamp = new Date().toISOString();
    const result = insertCollection.run(userId, FAVORITES_COLLECTION_NAME, FAVORITES_COLLECTION_KEY, timestamp, timestamp);
    return Number(result.lastInsertRowid);
  }

  /** Возвращает пути всех треков в «Избранном» пользователя. */
  function getFavoriteTrackPaths(userId: number): string[] {
    const favoritesId = ensureFavoritesCollection(userId);
    return selectFavoriteTrackPaths.all(favoritesId).map((row) => (row as { path: string }).path);
  }

  /**
   * Добавляет трек в «Избранное». Игнорирует дубликаты.
   */
  function addFavorite(userId: number, track: FolderTrack): void {
    const favoritesId = ensureFavoritesCollection(userId);
    const existingPaths = new Set(getFavoriteTrackPaths(userId));
    if (!existingPaths.has(track.path)) {
      addTracksToCollection(userId, favoritesId, [track], 0);
    }
  }

  /**
   * Удаляет трек из «Избранного».
   */
  function removeFavorite(userId: number, trackPath: string): void {
    const favoritesId = ensureFavoritesCollection(userId);
    deleteCollectionTrackByPath.run(favoritesId, trackPath);
    updateCollectionTimestamp.run(new Date().toISOString(), userId, favoritesId);
  }

  return {
    getCollections,
    getCollection,
    createCollection,
    addTracksToCollection,
    updateCollection,
    removeCollection,
    removeTrackFromCollection,
    reorderCollectionTrack,
    getFavoriteTrackPaths,
    addFavorite,
    removeFavorite,
  };
}
