import { DatabaseSync } from "node:sqlite";
import type { ArtistTopTracksCacheEntry } from "./contracts.js";

interface ArtistTopTracksCacheRow {
  artist_key: string;
  artist_name: string;
  artist_mbid: string | null;
  status: ArtistTopTracksCacheEntry["status"];
  tracks_json: string;
  fetched_at: string;
  expires_at: string;
  error: string | null;
}

export function createArtistTopTracksRepository(db: DatabaseSync) {
  const selectEntry = db.prepare(`
    SELECT artist_key, artist_name, artist_mbid, status, tracks_json, fetched_at, expires_at, error
    FROM artist_top_tracks_cache WHERE artist_key = ? LIMIT 1
  `);
  const upsertEntry = db.prepare(`
    INSERT INTO artist_top_tracks_cache (
      artist_key, artist_name, artist_mbid, status, tracks_json, fetched_at, expires_at, error
    ) VALUES (@artistKey, @artistName, @artistMbid, @status, @tracksJson, @fetchedAt, @expiresAt, @error)
    ON CONFLICT(artist_key) DO UPDATE SET
      artist_name = excluded.artist_name,
      artist_mbid = excluded.artist_mbid,
      status = excluded.status,
      tracks_json = excluded.tracks_json,
      fetched_at = excluded.fetched_at,
      expires_at = excluded.expires_at,
      error = excluded.error
  `);

  function mapRow(row: ArtistTopTracksCacheRow): ArtistTopTracksCacheEntry {
    let tracks: ArtistTopTracksCacheEntry["tracks"] = [];
    try {
      tracks = JSON.parse(row.tracks_json) as ArtistTopTracksCacheEntry["tracks"];
    } catch {
      tracks = [];
    }
    return {
      artistKey: row.artist_key,
      artistName: row.artist_name,
      artistMbid: row.artist_mbid,
      status: row.status,
      tracks,
      fetchedAt: row.fetched_at,
      expiresAt: row.expires_at,
      error: row.error,
    };
  }

  function getArtistTopTracksCache(artistKey: string): ArtistTopTracksCacheEntry | null {
    const row = selectEntry.get(artistKey) as ArtistTopTracksCacheRow | undefined;
    return row === undefined ? null : mapRow(row);
  }

  function saveArtistTopTracksCache(entry: ArtistTopTracksCacheEntry): ArtistTopTracksCacheEntry {
    upsertEntry.run({
      artistKey: entry.artistKey,
      artistName: entry.artistName,
      artistMbid: entry.artistMbid,
      status: entry.status,
      tracksJson: JSON.stringify(entry.tracks),
      fetchedAt: entry.fetchedAt,
      expiresAt: entry.expiresAt,
      error: entry.error,
    });
    return entry;
  }

  return { getArtistTopTracksCache, saveArtistTopTracksCache };
}
