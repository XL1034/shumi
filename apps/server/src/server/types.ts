/**
 * Типы HTTP-слоя: тела запросов, форматы ответов и вспомогательные структуры.
 * Не содержат бизнес-логики — только форматы обмена данными между клиентом и сервером.
 */

import type { FolderTrack, PlaybackSessionStateSnapshot } from "@shumi/shared";

export interface StartServerOptions {
  host?: string;
  port?: number;
}

export interface StartedServer {
  close(): Promise<void>;
  host: string;
  port: number;
}

export interface AuthUser {
  id: number;
  username: string;
  isAdmin: boolean;
}

export interface AuthStatusResponse {
  configured: boolean;
  authenticated: boolean;
  user: AuthUser | null;
}

export interface LoginRequest {
  username: string;
  password: string;
}

export interface BootstrapAuthRequest {
  bootstrapToken: string;
  username: string;
  password: string;
}

export interface ChangePasswordRequest {
  currentPassword: string;
  newPassword: string;
}

export interface CreateUserRequest {
  username: string;
  password: string;
  isAdmin?: boolean;
}

export interface UpdateUserRequest {
  id: number;
  username: string;
  isAdmin: boolean;
}

export interface UpdateUserPasswordRequest {
  id: number;
  newPassword: string;
}

export interface UserSettingsResponse {
  playbackTitleTemplate: string;
  showNowPlayingInQueue: boolean;
  showEncodingIssueIndicators: boolean;
  persistFolderTreeState: boolean;
  browserSelectedFolderPath: string | null;
  browserExpandedPaths: string[];
  folderCoverSelections: Record<string, string>;
  activeThemeId: string;
  showRemainingTime: boolean;
  showListeningCelebration: boolean;
  leftPanelWidth: number;
  queuePanelWidth: number;
  searchHistory: string[];
  lastRoute: string | null;
}

export interface UpdateUserSettingsRequest {
  playbackTitleTemplate?: string;
  showNowPlayingInQueue?: boolean;
  showEncodingIssueIndicators?: boolean;
  persistFolderTreeState?: boolean;
  browserSelectedFolderPath?: string | null;
  browserExpandedPaths?: string[];
  folderCoverSelections?: Record<string, string>;
  activeThemeId?: string;
  showRemainingTime?: boolean;
  showListeningCelebration?: boolean;
  leftPanelWidth?: number;
  queuePanelWidth?: number;
  searchHistory?: string[];
  lastRoute?: string | null;
}

export interface AdminAuthSessionResponse {
  sessions: Array<{
    sessionId: string;
    userId: number;
    username: string;
    isAdmin: boolean;
    sessionVersion: number;
    expiresAt: number;
    updatedAt: string;
  }>;
}

export interface AdminPlaybackStatusResponse {
  listeners: Array<{
    userId: number;
    username: string;
    isAdmin: boolean;
    updatedAt: string;
    isPlaying: boolean;
    contextLabel: string;
    currentTrack: FolderTrack | null;
  }>;
}

export interface LegacyAuthConfig {
  passwordHash: string;
  salt: string;
}

export interface PendingPlaybackSessionUpload {
  state: PlaybackSessionStateSnapshot;
  totalChunks: number;
  chunks: Array<FolderTrack[] | null>;
  updatedAt: number;
}

export interface PlaybackSessionChunkBody {
  sessionId: string;
  chunkIndex: number;
  totalChunks: number;
  state: PendingPlaybackSessionUpload["state"];
  queueChunk: FolderTrack[];
}
