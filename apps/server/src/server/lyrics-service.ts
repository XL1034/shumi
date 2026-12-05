/**
 * Сервис получения текстов песен.
 * Проверяет кэш, при промахе запрашивает LRCLib,
 * сохраняет результат в кэш с TTL (30 дней / 12 часов для негативного).
 */

import type { LyricsResponse } from "@shumi/shared";
import type { LibraryIndexService, LyricsCacheEntry } from "../library/index.js";
import { fetchLyricsFromLrclib, parseSyncedLyrics } from "../lyrics/lrclib.js";
import { getServerSettings } from "./settings.js";

function isLyricsCacheFresh(expiresAt: string | null): boolean {
  if (typeof expiresAt !== "string" || expiresAt.length === 0) {
    return false;
  }

  const expiresAtTime = new Date(expiresAt).getTime();
  return Number.isFinite(expiresAtTime) && expiresAtTime > Date.now();
}

function createLyricsResponse(
  trackPath: string,
  entry: LyricsCacheEntry | null,
  canRefresh: boolean,
): LyricsResponse {
  return {
    path: trackPath,
    status: entry?.status ?? "missing",
    provider: entry?.provider ?? null,
    kind: entry?.kind ?? null,
    plainLyrics: entry?.plainLyrics ?? null,
    syncedLyrics: entry?.syncedLyrics ?? null,
    lines: parseSyncedLyrics(entry?.syncedLyrics),
    language: entry?.language ?? null,
    matchConfidence: entry?.matchConfidence ?? null,
    fetchedAt: entry?.fetchedAt ?? null,
    canRefresh,
    error: entry?.error ?? null,
  };
}

export async function resolveLyrics(
  trackPath: string,
  libraryIndex: LibraryIndexService,
  options?: { forceRefresh?: boolean },
): Promise<LyricsResponse> {
  const settings = getServerSettings(libraryIndex);

  if (!settings.lyricsLookupEnabled) {
    return {
      path: trackPath,
      status: "disabled",
      provider: null,
      kind: null,
      plainLyrics: null,
      syncedLyrics: null,
      lines: [],
      language: null,
      matchConfidence: null,
      fetchedAt: null,
      canRefresh: false,
      error: null,
    };
  }

  const cached = libraryIndex.getLyricsCache(trackPath);

  if (options?.forceRefresh !== true && cached !== null && isLyricsCacheFresh(cached.expiresAt)) {
    return createLyricsResponse(trackPath, cached, true);
  }

  const track = libraryIndex.getTrackByPath(trackPath);

  if (track === null) {
    return {
      path: trackPath,
      status: "error",
      provider: null,
      kind: null,
      plainLyrics: null,
      syncedLyrics: null,
      lines: [],
      language: null,
      matchConfidence: null,
      fetchedAt: null,
      canRefresh: true,
      error: "Track is not indexed",
    };
  }

  try {
    const lyrics = await fetchLyricsFromLrclib({
      title: track.title.trim().length > 0 ? track.title : track.name,
      artist: track.artist,
      album: track.album,
    });

    if (lyrics === null) {
      const entry = libraryIndex.saveLyricsCache({
        path: trackPath,
        status: "missing",
        provider: "lrclib",
        providerTrackId: null,
        kind: null,
        plainLyrics: null,
        syncedLyrics: null,
        language: null,
        matchConfidence: null,
        fetchedAt: new Date().toISOString(),
        expiresAt: null,
        error: null,
      });

      return createLyricsResponse(trackPath, entry, true);
    }

    const entry = libraryIndex.saveLyricsCache({
      path: trackPath,
      status: "ready",
      provider: lyrics.provider,
      providerTrackId: lyrics.providerTrackId,
      kind: lyrics.kind,
      plainLyrics: lyrics.plainLyrics,
      syncedLyrics: lyrics.syncedLyrics,
      language: lyrics.language,
      matchConfidence: lyrics.matchConfidence,
      fetchedAt: new Date().toISOString(),
      expiresAt: null,
      error: null,
    });

    return createLyricsResponse(trackPath, entry, true);
  } catch (error) {
    if (cached?.status === "ready" && options?.forceRefresh !== true) {
      return createLyricsResponse(trackPath, cached, true);
    }

    const entry = libraryIndex.saveLyricsCache({
      path: trackPath,
      status: "error",
      provider: "lrclib",
      providerTrackId: null,
      kind: null,
      plainLyrics: null,
      syncedLyrics: null,
      language: null,
      matchConfidence: null,
      fetchedAt: new Date().toISOString(),
      expiresAt: null,
      error: error instanceof Error ? error.message : String(error),
    });

    return createLyricsResponse(trackPath, entry, true);
  }
}
