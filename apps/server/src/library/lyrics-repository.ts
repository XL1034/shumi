/**
 * Репозиторий кэша текстов песен.
 * Хранит результаты запросов к внешним сервисам (lrclib и др.)
 * с поддержкой TTL для успешных и отрицательных результатов.
 */

import { DatabaseSync } from "node:sqlite";
import type { LyricsCacheEntry, LyricsCacheRow } from "./contracts.js";
import { DEFAULT_LYRICS_CACHE_TTL_MS, DEFAULT_LYRICS_NEGATIVE_TTL_MS } from "./defaults.js";

/** Возвращает объект с функциями работы с кэшем текстов. */
export function createLyricsRepository(db: DatabaseSync) {
  const selectLyricsCache = db.prepare(`
    SELECT
      path, status, provider, provider_track_id, kind, plain_lyrics, synced_lyrics,
      language, match_confidence, fetched_at, expires_at, error
    FROM lyrics_cache WHERE path = ? LIMIT 1
  `);

  const upsertLyricsCache = db.prepare(`
    INSERT INTO lyrics_cache (
      path, status, provider, provider_track_id, kind, plain_lyrics, synced_lyrics,
      language, match_confidence, fetched_at, expires_at, error
    ) VALUES (
      @path, @status, @provider, @providerTrackId, @kind, @plainLyrics, @syncedLyrics,
      @language, @matchConfidence, @fetchedAt, @expiresAt, @error
    )
    ON CONFLICT(path) DO UPDATE SET
      status = excluded.status,
      provider = excluded.provider,
      provider_track_id = excluded.provider_track_id,
      kind = excluded.kind,
      plain_lyrics = excluded.plain_lyrics,
      synced_lyrics = excluded.synced_lyrics,
      language = excluded.language,
      match_confidence = excluded.match_confidence,
      fetched_at = excluded.fetched_at,
      expires_at = excluded.expires_at,
      error = excluded.error
  `);

  /**
   * Возвращает закэшированную запись для трека или null, если записи нет.
   * Не проверяет срок годности — это делает вызывающий код.
   */
  function getLyricsCache(trackPath: string): LyricsCacheEntry | null {
    const row = selectLyricsCache.get(trackPath) as LyricsCacheRow | undefined;
    if (row === undefined) return null;

    return {
      path: row.path,
      status: row.status,
      provider: row.provider,
      providerTrackId: row.provider_track_id,
      kind: row.kind,
      plainLyrics: row.plain_lyrics,
      syncedLyrics: row.synced_lyrics,
      language: row.language,
      matchConfidence: row.match_confidence,
      fetchedAt: row.fetched_at,
      expiresAt: row.expires_at,
      error: row.error,
    };
  }

  /**
   * Сохраняет или обновляет запись в кэше.
   * Если expires_at не задан, вычисляется автоматически:
   * - 30 дней для успешных результатов
   * - 12 часов для отрицательных (не найдено / ошибка)
   */
  function saveLyricsCache(entry: LyricsCacheEntry): LyricsCacheEntry {
    const fetchedAt = entry.fetchedAt ?? new Date().toISOString();
    const ttl = entry.status === "ready" ? DEFAULT_LYRICS_CACHE_TTL_MS : DEFAULT_LYRICS_NEGATIVE_TTL_MS;
    const expiresAt = entry.expiresAt ?? new Date(Date.now() + ttl).toISOString();

    upsertLyricsCache.run({
      path: entry.path,
      status: entry.status,
      provider: entry.provider,
      providerTrackId: entry.providerTrackId,
      kind: entry.kind,
      plainLyrics: entry.plainLyrics,
      syncedLyrics: entry.syncedLyrics,
      language: entry.language,
      matchConfidence: entry.matchConfidence,
      fetchedAt,
      expiresAt,
      error: entry.error,
    });

    return getLyricsCache(entry.path) as LyricsCacheEntry;
  }

  return { getLyricsCache, saveLyricsCache };
}
