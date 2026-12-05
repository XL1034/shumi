/**
 * Значения по умолчанию и константы библиотеки.
 * Путь к БД, начальный статус ресканирования, состояние воспроизведения по умолчанию.
 */

import { homedir } from "node:os";
import { join } from "node:path";
import type { LibraryRescanStatus, PlaybackSessionState } from "@shumi/shared";

export const FAVORITES_COLLECTION_KEY = "favorites";
export const FAVORITES_COLLECTION_NAME = "Избранное";
export const DEFAULT_PLAYBACK_TITLE_TEMPLATE = "{track} - {artist}";
export const DEFAULT_SHOW_NOW_PLAYING_IN_QUEUE = true;
export const DEFAULT_SHOW_ENCODING_ISSUE_INDICATORS = true;
export const DEFAULT_PERSIST_FOLDER_TREE_STATE = true;
export const DEFAULT_ACTIVE_THEME_ID = "amber";
export const DEFAULT_SHOW_REMAINING_TIME = false;
export const DEFAULT_SHOW_LISTENING_CELEBRATION = false;
export const DEFAULT_LEFT_PANEL_WIDTH = 248;
export const DEFAULT_QUEUE_PANEL_WIDTH = 264;
export const DEFAULT_LYRICS_CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const DEFAULT_LYRICS_NEGATIVE_TTL_MS = 12 * 60 * 60 * 1000;

export class RescanStoppedError extends Error {
  constructor() {
    super("Library rescan stopped");
    this.name = "RescanStoppedError";
  }
}

export function createIdleRescanStatus(): LibraryRescanStatus {
  return {
    active: false,
    phase: "idle",
    rootPaths: [],
    foldersTotal: null,
    foldersScanned: 0,
    tracksProcessed: 0,
    currentPath: null,
    startedAt: null,
    finishedAt: null,
    error: null,
  };
}

export function getDataDirectory(): string {
  return process.env.SHUMI_DATA_DIR?.trim() || join(homedir(), ".local", "share", "shumi");
}

export function defaultRootLabel(rootPath: string): string {
  return rootPath.split("/").filter((segment) => segment.length > 0).at(-1) ?? rootPath;
}

export function createDefaultPlaybackSession(): PlaybackSessionState {
  return {
    queue: [],
    currentIndex: -1,
    currentTime: 0,
    duration: 0,
    contextLabel: "",
    isPlaying: false,
    isShuffleEnabled: false,
    isQueueDirty: false,
    repeatMode: "off",
    volume: 1,
    isMuted: false,
  };
}

export function normalizePlaybackSession(state: Partial<PlaybackSessionState>): PlaybackSessionState {
  return {
    ...createDefaultPlaybackSession(),
    ...state,
    queue: Array.isArray(state.queue) ? state.queue : [],
    isPlaying: false,
  };
}
