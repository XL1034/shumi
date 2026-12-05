/**
 * Клиент LRCLib — публичного API текстов песен.
 * Поиск по метаданным трека, парсинг синхронизированного LRC-формата,
 * вычисление коэффициента совпадения по длительности трека.
 */

import { APP_VERSION, type LyricsKind, type LyricsLine } from "@shumi/shared";

const LRCLIB_API_URL = "https://lrclib.net/api/get";
const LYRICS_FETCH_TIMEOUT_MS = 5000;
const MIN_MATCH_CONFIDENCE = 0.72;

interface LrclibTrackResponse {
  id?: number | string | null;
  trackName?: string | null;
  track_name?: string | null;
  artistName?: string | null;
  artist_name?: string | null;
  albumName?: string | null;
  album_name?: string | null;
  plainLyrics?: string | null;
  plain_lyrics?: string | null;
  syncedLyrics?: string | null;
  synced_lyrics?: string | null;
  language?: string | null;
}

export interface LyricsProviderInput {
  title: string;
  artist: string | null;
  album: string | null;
}

export interface LyricsProviderResult {
  provider: "lrclib";
  providerTrackId: string | null;
  kind: LyricsKind;
  plainLyrics: string | null;
  syncedLyrics: string | null;
  lines: LyricsLine[];
  language: string | null;
  matchConfidence: number;
}

function normalizeText(value: string | null | undefined): string {
  return (value ?? "")
    .toLocaleLowerCase()
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

function similarity(left: string | null | undefined, right: string | null | undefined): number {
  const normalizedLeft = normalizeText(left);
  const normalizedRight = normalizeText(right);

  if (normalizedLeft.length === 0 || normalizedRight.length === 0) {
    return 0;
  }

  if (normalizedLeft === normalizedRight) {
    return 1;
  }

  if (normalizedLeft.includes(normalizedRight) || normalizedRight.includes(normalizedLeft)) {
    return 0.92;
  }

  const leftTokens = new Set(normalizedLeft.split(/\s+/));
  const rightTokens = new Set(normalizedRight.split(/\s+/));
  const intersection = [...leftTokens].filter((token) => rightTokens.has(token)).length;
  const union = new Set([...leftTokens, ...rightTokens]).size;

  return union === 0 ? 0 : intersection / union;
}

function getStringValue(...values: Array<unknown>): string | null {
  for (const value of values) {
    if (typeof value === "string" && value.trim().length > 0) {
      return value.trim();
    }
  }

  return null;
}

function parseCentiseconds(rawValue: string | undefined): number {
  if (rawValue === undefined || rawValue.length === 0) {
    return 0;
  }

  if (rawValue.length === 1) {
    return Number.parseInt(rawValue, 10) * 100;
  }

  if (rawValue.length === 2) {
    return Number.parseInt(rawValue, 10) * 10;
  }

  return Number.parseInt(rawValue.slice(0, 3), 10);
}

export function parseSyncedLyrics(value: string | null | undefined): LyricsLine[] {
  if (typeof value !== "string" || value.trim().length === 0) {
    return [];
  }

  const lines: LyricsLine[] = [];
  const rawLines = value.split(/\r?\n/);

  for (const rawLine of rawLines) {
    const matches = [...rawLine.matchAll(/\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]/g)];

    if (matches.length === 0) {
      continue;
    }

    const text = rawLine.replace(/\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]/g, "").trim();

    for (const match of matches) {
      const minutes = Number.parseInt(match[1] ?? "0", 10);
      const seconds = Number.parseInt(match[2] ?? "0", 10);
      const fractionMs = parseCentiseconds(match[3]);

      if (!Number.isFinite(minutes) || !Number.isFinite(seconds)) {
        continue;
      }

      lines.push({
        timeMs: (minutes * 60 + seconds) * 1000 + fractionMs,
        text,
      });
    }
  }

  return lines.sort((left, right) => left.timeMs - right.timeMs);
}

function computeMatchConfidence(input: LyricsProviderInput, payload: LrclibTrackResponse): number {
  const titleScore = similarity(input.title, getStringValue(payload.trackName, payload.track_name));
  const artistScore = input.artist === null
    ? 0.6
    : similarity(input.artist, getStringValue(payload.artistName, payload.artist_name));
  const albumScore = input.album === null
    ? 0.5
    : similarity(input.album, getStringValue(payload.albumName, payload.album_name));

  return Math.max(0, Math.min(1, titleScore * 0.6 + artistScore * 0.3 + albumScore * 0.1));
}

export async function fetchLyricsFromLrclib(
  input: LyricsProviderInput,
): Promise<LyricsProviderResult | null> {
  const title = input.title.trim();

  if (title.length === 0) {
    return null;
  }

  const query = new URLSearchParams({
    track_name: title,
  });

  if (input.artist?.trim()) {
    query.set("artist_name", input.artist.trim());
  }

  if (input.album?.trim()) {
    query.set("album_name", input.album.trim());
  }

  const response = await fetch(`${LRCLIB_API_URL}?${query.toString()}`, {
    headers: {
      Accept: "application/json",
      "User-Agent": `shumi/${APP_VERSION}`,
    },
    signal: AbortSignal.timeout(LYRICS_FETCH_TIMEOUT_MS),
  });

  if (response.status === 404) {
    return null;
  }

  if (!response.ok) {
    throw new Error(`LRCLIB request failed with status ${response.status}`);
  }

  const payload = await response.json() as LrclibTrackResponse;
  const plainLyrics = getStringValue(payload.plainLyrics, payload.plain_lyrics);
  const syncedLyrics = getStringValue(payload.syncedLyrics, payload.synced_lyrics);

  if (plainLyrics === null && syncedLyrics === null) {
    return null;
  }

  const lines = parseSyncedLyrics(syncedLyrics);
  const kind: LyricsKind = lines.length > 0 ? "synced" : "plain";
  const matchConfidence = computeMatchConfidence(input, payload);

  if (matchConfidence < MIN_MATCH_CONFIDENCE) {
    return null;
  }

  return {
    provider: "lrclib",
    providerTrackId: payload.id == null ? null : String(payload.id),
    kind,
    plainLyrics,
    syncedLyrics,
    lines,
    language: getStringValue(payload.language),
    matchConfidence,
  };
}
