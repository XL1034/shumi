/** Типы текстов песен: статусы, форматы (plain/synced), строки LRC-синхронизации. */

export type LyricsKind = "plain" | "synced";

export type LyricsStatus =
  | "disabled"
  | "loading"
  | "ready"
  | "missing"
  | "error";

export interface LyricsLine {
  timeMs: number;
  text: string;
}

export interface LyricsResponse {
  path: string;
  status: LyricsStatus;
  provider: string | null;
  kind: LyricsKind | null;
  plainLyrics: string | null;
  syncedLyrics: string | null;
  lines: LyricsLine[];
  language: string | null;
  matchConfidence: number | null;
  fetchedAt: string | null;
  canRefresh: boolean;
  error: string | null;
}

export interface RefreshLyricsRequest {
  path: string;
}
