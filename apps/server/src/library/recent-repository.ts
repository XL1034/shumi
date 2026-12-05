/**
 * Репозиторий истории прослушивания.
 * Хранит записи о воспроизведённых треках с метками времени и контекста.
 */

import { DatabaseSync } from "node:sqlite";
import { sep } from "node:path";
import type { FolderTrack, RecentTrack } from "@shumi/shared";
import type { RecentTrackRow, TrackRow } from "./contracts.js";
import { applyMetadataEncodingOverlay } from "./track-metadata.js";

const PERSONAL_TOP_HALF_LIFE_DAYS = 45;
const MILLISECONDS_PER_DAY = 86_400_000;

interface DailyPlayRow extends TrackRow {
  daily_count: number;
  last_played_at: string;
}

export interface DailyPlayBucket {
  count: number;
  lastPlayedAt: string;
}

export interface PersonalTopStanding {
  plays: number;
  position: number;
  score: number;
}

export function resolvePersonalTopCelebration(
  before: PersonalTopStanding | null,
  after: PersonalTopStanding | null,
): number {
  if (after === null || after.plays < 3) return 0;
  if (before === null) return after.position <= 10 ? 3 : 1;
  if (before.position > 10 && after.position <= 10) return 3;

  const positionsGained = before.position - after.position;
  if (positionsGained >= 3) return 3;
  if (positionsGained >= 1) return 2;

  const relativeGain = (after.score - before.score) / Math.max(before.score, 1);
  return relativeGain >= 0.2 ? 1 : 0;
}

/**
 * Scores listening history with recent days weighted more heavily and repeat
 * plays within one day subject to diminishing returns.
 */
export function calculatePersonalTopScore(
  buckets: DailyPlayBucket[],
  now = Date.now(),
): number {
  return buckets.reduce((score, bucket) => {
    const playedAt = Date.parse(bucket.lastPlayedAt);

    if (!Number.isFinite(playedAt) || bucket.count <= 0) {
      return score;
    }

    const ageDays = Math.max(0, (now - playedAt) / MILLISECONDS_PER_DAY);
    const recencyWeight = 2 ** (-ageDays / PERSONAL_TOP_HALF_LIFE_DAYS);
    return score + (1 + Math.log(bucket.count)) * recencyWeight;
  }, 0);
}

/** Возвращает объект с функциями работы с историей прослушивания. */
export function createRecentRepository(db: DatabaseSync) {
  const insertHistoryEntry = db.prepare(`
    INSERT INTO play_history (
      user_id, path, file_name, title, artist, album, genre, year,
      duration_label, stream_path, artwork_path, start_offset_seconds, end_offset_seconds,
      context_label, played_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const selectRecentTracks = db.prepare(`
    SELECT user_id, path, file_name, title, artist, album, genre, year,
           duration_label, stream_path, artwork_path, start_offset_seconds, end_offset_seconds,
           played_at, context_label
    FROM play_history
    WHERE user_id = ?
    ORDER BY played_at DESC, id DESC
    LIMIT ?
  `);

  const selectTopPlayedTracks = db.prepare(`
    SELECT t.path, t.file_name, t.title, t.artist, t.album, t.genre, t.year,
           t.duration_label, t.stream_path, t.artwork_path,
           t.start_offset_seconds, t.end_offset_seconds,
           COUNT(h.id) AS daily_count, MAX(h.played_at) AS last_played_at
    FROM tracks t
    JOIN play_history h ON h.path = t.path AND h.user_id = ?
    WHERE t.parent_path = ? OR instr(t.parent_path, ?) = 1
    GROUP BY t.path, date(h.played_at)
  `);

  const selectTrackDailyPlays = db.prepare(`
    SELECT COUNT(id) AS daily_count, MAX(played_at) AS last_played_at
    FROM play_history
    WHERE user_id = ? AND path = ?
    GROUP BY date(played_at)
  `);

  const selectAllDailyPlays = db.prepare(`
    SELECT path, COUNT(id) AS daily_count, MAX(played_at) AS last_played_at
    FROM play_history
    WHERE user_id = ?
    GROUP BY path, date(played_at)
  `);

  function mapRecentTrackRow(row: RecentTrackRow): RecentTrack {
    return {
      ...applyMetadataEncodingOverlay({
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
      }),
      playedAt: row.played_at,
      contextLabel: row.context_label,
    };
  }

  /**
   * Записывает трек в историю прослушивания.
   * @param contextLabel — метка контекста (название плейлиста, папки и т.д.)
   */
  function addHistoryEntry(userId: number, track: FolderTrack, contextLabel?: string, playedAt = new Date().toISOString()): void {
    insertHistoryEntry.run(
      userId,
      track.path,
      track.name,
      track.rawTitle ?? track.title,
      track.rawArtist ?? track.artist,
      track.rawAlbum ?? track.album,
      track.rawGenre ?? track.genre,
      track.year,
      track.durationLabel,
      track.streamPath ?? null,
      track.artworkPath ?? null,
      track.startOffsetSeconds ?? null,
      track.endOffsetSeconds ?? null,
      contextLabel?.trim() || null,
      playedAt,
    );
  }

  /**
   * Возвращает последние прослушанные треки пользователя.
   * @param limit — максимальное количество записей (по умолчанию 100)
   */
  function getRecentTracks(userId: number, limit = 100): RecentTrack[] {
    const normalizedLimit = Number.isInteger(limit) && limit > 0 ? limit : 100;
    return selectRecentTracks
      .all(userId, normalizedLimit)
      .map((row) => mapRecentTrackRow(row as unknown as RecentTrackRow));
  }

  function getTopPlayedTracks(userId: number, folderPath: string, limit: number): FolderTrack[] {
    const prefix = folderPath.endsWith(sep) ? folderPath : `${folderPath}${sep}`;
    const rankedTracks = new Map<string, {
      row: DailyPlayRow;
      buckets: DailyPlayBucket[];
      lastPlayedAt: string;
    }>();

    for (const rawRow of selectTopPlayedTracks.all(userId, folderPath, prefix)) {
      const row = rawRow as unknown as DailyPlayRow;
      const existing = rankedTracks.get(row.path);
      const bucket = { count: row.daily_count, lastPlayedAt: row.last_played_at };

      if (existing === undefined) {
        rankedTracks.set(row.path, { row, buckets: [bucket], lastPlayedAt: row.last_played_at });
      } else {
        existing.buckets.push(bucket);
        if (row.last_played_at > existing.lastPlayedAt) {
          existing.lastPlayedAt = row.last_played_at;
        }
      }
    }

    return [...rankedTracks.values()]
      .map((entry) => ({ ...entry, score: calculatePersonalTopScore(entry.buckets) }))
      .sort((left, right) =>
        right.score - left.score
        || right.lastPlayedAt.localeCompare(left.lastPlayedAt)
        || left.row.path.localeCompare(right.row.path),
      )
      .slice(0, limit)
      .map(({ row: track }) => applyMetadataEncodingOverlay({
          name: track.file_name,
          path: track.path,
          title: track.title,
          artist: track.artist,
          album: track.album,
          genre: track.genre,
          year: track.year,
          durationLabel: track.duration_label,
          streamPath: track.stream_path,
          artworkPath: track.artwork_path,
          startOffsetSeconds: track.start_offset_seconds,
          endOffsetSeconds: track.end_offset_seconds,
        }));
  }

  function getTrackPersonalTopScore(userId: number, trackPath: string): number {
    const buckets = selectTrackDailyPlays.all(userId, trackPath).map((rawRow) => {
      const row = rawRow as { daily_count: number; last_played_at: string };
      return { count: row.daily_count, lastPlayedAt: row.last_played_at };
    });
    return calculatePersonalTopScore(buckets);
  }

  function getPersonalTopStanding(userId: number, trackPath: string): PersonalTopStanding | null {
    const tracks = new Map<string, { buckets: DailyPlayBucket[]; lastPlayedAt: string }>();

    for (const rawRow of selectAllDailyPlays.all(userId)) {
      const row = rawRow as { path: string; daily_count: number; last_played_at: string };
      const existing = tracks.get(row.path);
      const bucket = { count: row.daily_count, lastPlayedAt: row.last_played_at };
      if (existing === undefined) {
        tracks.set(row.path, { buckets: [bucket], lastPlayedAt: row.last_played_at });
      } else {
        existing.buckets.push(bucket);
        if (row.last_played_at > existing.lastPlayedAt) existing.lastPlayedAt = row.last_played_at;
      }
    }

    const ranked = [...tracks.entries()]
      .map(([path, value]) => ({ path, ...value, score: calculatePersonalTopScore(value.buckets) }))
      .sort((left, right) =>
        right.score - left.score
        || right.lastPlayedAt.localeCompare(left.lastPlayedAt)
        || left.path.localeCompare(right.path),
      );
    const index = ranked.findIndex((entry) => entry.path === trackPath);
    return index < 0 ? null : { position: index + 1, score: ranked[index]!.score, plays: ranked[index]!.buckets.reduce((sum, day) => sum + day.count, 0) };
  }

  return {
    addHistoryEntry,
    getRecentTracks,
    getTopPlayedTracks,
    getTrackPersonalTopScore,
    getPersonalTopStanding,
  };
}
