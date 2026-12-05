/** Типы состояния воспроизведения: сессия, режимы повтора, chunk-загрузка очереди. */

import type { FolderTrack } from "./library.js";

export type RepeatMode = "off" | "all" | "one";

export interface PlaybackSessionState {
  queue: FolderTrack[];
  currentIndex: number;
  currentTime: number;
  duration: number;
  contextLabel: string;
  isPlaying: boolean;
  isShuffleEnabled: boolean;
  isQueueDirty: boolean;
  repeatMode: RepeatMode;
  volume: number;
  isMuted: boolean;
}

export interface PlaybackSessionStateSnapshot {
  currentIndex: number;
  currentTime: number;
  duration: number;
  contextLabel: string;
  isPlaying: boolean;
  isShuffleEnabled: boolean;
  isQueueDirty: boolean;
  repeatMode: RepeatMode;
  volume: number;
  isMuted: boolean;
}

export interface PlaybackSessionChunkRequest {
  sessionId: string;
  chunkIndex: number;
  totalChunks: number;
  state: PlaybackSessionStateSnapshot;
  queueChunk: FolderTrack[];
}
