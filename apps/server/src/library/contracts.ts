import type { createMobileAccess } from "../mobile/access.js";
import type { createMobileSyncRepository } from "../mobile/sync.js";
/**
 * Внутренние типы и контракты слоя данных библиотеки.
 * TrackRow / CollectionRow / ... — строки из SQLite (snake_case).
 * UserAccount / LyricsCacheEntry / ... — доменные объекты (camelCase).
 * LibraryIndexService — публичный интерфейс сервиса, используется всем сервером.
 */

import type {
  CollectionDetails,
  CollectionSummary,
  FolderTrack,
  LibraryRescanStatus,
  LyricsKind,
  MusicRoot,
  PlaybackSessionState,
  RecentTrack,
} from "@shumi/shared";
import type { PersonalTopStanding } from "./recent-repository.js";
import type { createMobileRepository } from "../mobile/repository.js";

/** Строка таблицы tracks — сырые данные из SQLite. */
export interface TrackRow {
  path: string;
  file_name: string;
  title: string;
  artist: string | null;
  album: string | null;
  genre: string | null;
  year: number | null;
  duration_label: string | null;
  stream_path: string | null;
  artwork_path: string | null;
  start_offset_seconds: number | null;
  end_offset_seconds: number | null;
}

/** Строка таблицы collections с агрегированным количеством треков. */
export interface CollectionRow {
  id: number;
  name: string;
  system_key: string | null;
  updated_at: string;
  track_count: number;
}

/** Строка таблицы collection_tracks — трек внутри коллекции с позицией. */
export interface CollectionTrackRow {
  collection_id: number;
  position: number;
  path: string;
  file_name: string;
  title: string;
  artist: string | null;
  album: string | null;
  genre: string | null;
  year: number | null;
  duration_label: string | null;
  stream_path: string | null;
  artwork_path: string | null;
  start_offset_seconds: number | null;
  end_offset_seconds: number | null;
}

/** Строка таблицы play_history — запись в истории прослушивания. */
export interface RecentTrackRow {
  user_id: number | null;
  path: string;
  file_name: string;
  title: string;
  artist: string | null;
  album: string | null;
  genre: string | null;
  year: number | null;
  duration_label: string | null;
  stream_path: string | null;
  artwork_path: string | null;
  start_offset_seconds: number | null;
  end_offset_seconds: number | null;
  played_at: string;
  context_label: string | null;
}

/** Строка таблицы lyrics_cache — кэшированный результат поиска текста. */
export interface LyricsCacheRow {
  path: string;
  status: "ready" | "missing" | "error";
  provider: string | null;
  provider_track_id: string | null;
  kind: LyricsKind | null;
  plain_lyrics: string | null;
  synced_lyrics: string | null;
  language: string | null;
  match_confidence: number | null;
  fetched_at: string | null;
  expires_at: string | null;
  error: string | null;
}

/** Строка таблицы users — сырые данные из БД. */
export interface UserRow {
  id: number;
  username: string;
  password_hash: string;
  salt: string;
  session_version: number;
  is_admin: number;
  created_at: string;
  updated_at: string;
}

/** Доменный объект пользователя (camelCase, используется в бизнес-логике). */
export interface UserAccount {
  id: number;
  username: string;
  passwordHash: string;
  salt: string;
  sessionVersion: number;
  isAdmin: boolean;
  createdAt: string;
  updatedAt: string;
}

/** Сокращённое представление пользователя для API-ответов. */
export interface UserSummary {
  id: number;
  username: string;
  isAdmin: boolean;
  createdAt: string;
}

/** Запись о сессии аутентификации в памяти (без имени пользователя). */
export interface AuthSessionRecord {
  sessionId: string;
  userId: number;
  sessionVersion: number;
  expiresAt: number;
}

/** Расширенная информация о сессии для отображения в панели администратора. */
export interface AdminAuthSession {
  sessionId: string;
  userId: number;
  username: string;
  isAdmin: boolean;
  sessionVersion: number;
  expiresAt: number;
  updatedAt: string;
}

/** Состояние воспроизведения конкретного пользователя для мониторинга администратором. */
export interface AdminPlaybackStatus {
  userId: number;
  username: string;
  isAdmin: boolean;
  updatedAt: string;
  isPlaying: boolean;
  contextLabel: string;
  currentTrack: FolderTrack | null;
}

/** Персональные настройки пользователя, хранимые в БД. */
export interface UserSettings {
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

/** Доменный объект записи в кэше текстов (camelCase). */
export interface LyricsCacheEntry {
  path: string;
  status: "ready" | "missing" | "error";
  provider: string | null;
  providerTrackId: string | null;
  kind: LyricsKind | null;
  plainLyrics: string | null;
  syncedLyrics: string | null;
  language: string | null;
  matchConfidence: number | null;
  fetchedAt: string | null;
  expiresAt: string | null;
  error: string | null;
}

/** Публичная временная ссылка на один трек. */
export interface PublicTrackShareRecord {
  token: string;
  trackPath: string;
  createdByUserId: number | null;
  createdAt: string;
  expiresAt: string;
  revokedAt: string | null;
  accessCount: number;
  lastAccessedAt: string | null;
}

/** Публичная временная ссылка на коллекцию. */
export interface PublicCollectionShareRecord {
  token: string;
  collectionId: number;
  createdByUserId: number | null;
  createdAt: string;
  expiresAt: string;
  revokedAt: string | null;
  accessCount: number;
  lastAccessedAt: string | null;
}

/** Публичная временная ссылка на папочный контекст. */
export interface PublicFolderShareRecord {
  token: string;
  folderPath: string;
  createdByUserId: number | null;
  createdAt: string;
  expiresAt: string;
  revokedAt: string | null;
  accessCount: number;
  lastAccessedAt: string | null;
}

/**
 * Публичный интерфейс сервиса библиотеки.
 * Используется всем слоем HTTP-маршрутов — не зависит от деталей реализации репозиториев.
 */
export interface LibraryIndexService {
  close(): Promise<void>;
  mobileAccess: ReturnType<typeof createMobileAccess>;
  mobile: ReturnType<typeof createMobileRepository>;
  mobileSync: ReturnType<typeof createMobileSyncRepository>;
  getTracksByFolder(folderPath: string): FolderTrack[];
  getIndexedTracksByFolder(folderPath: string): FolderTrack[];
  getTrackByPath(trackPath: string): FolderTrack | null;
  ensureFolderIndexed(folderPath: string): Promise<FolderTrack[]>;
  ensureFolderTreeIndexed(folderPath: string, unavailable?: string[]): Promise<FolderTrack[]>;
  searchTracks(query: string, limit?: number): FolderTrack[];
  updateTrackTags(track: FolderTrack, fileState?: { fileSize: number; mtimeMs: number }): FolderTrack;
  getMusicRoots(): MusicRoot[];
  initializeMusicRoots(defaultRoots: string[]): void;
  getAppStateValue(key: string): string | null;
  setAppStateValue(key: string, value: string): void;
  addMusicRoot(rootPath: string, label?: string): void;
  removeMusicRoot(rootPath: string): void;
  updateMusicRoot(rootPath: string, label: string): void;
  getPlaybackSession(userId: number): PlaybackSessionState;
  savePlaybackSession(userId: number, state: PlaybackSessionState): void;
  addHistoryEntry(userId: number, track: FolderTrack, contextLabel?: string): void;
  getRecentTracks(userId: number, limit?: number): RecentTrack[];
  getTopPlayedTracks(userId: number, folderPath: string, limit: number): FolderTrack[];
  getTrackPersonalTopScore(userId: number, trackPath: string): number;
  getPersonalTopStanding(userId: number, trackPath: string): PersonalTopStanding | null;
  getArtistTopTracksCache(artistKey: string): ArtistTopTracksCacheEntry | null;
  saveArtistTopTracksCache(entry: ArtistTopTracksCacheEntry): ArtistTopTracksCacheEntry;
  getCollections(userId: number): CollectionSummary[];
  getCollection(userId: number, collectionId: number): CollectionDetails | null;
  createCollection(userId: number, name: string, tracks: FolderTrack[]): CollectionDetails;
  addTracksToCollection(userId: number, collectionId: number, tracks: FolderTrack[], insertionIndex?: number): CollectionDetails | null;
  updateCollection(userId: number, collectionId: number, name: string): CollectionDetails | null;
  removeCollection(userId: number, collectionId: number): boolean;
  removeTrackFromCollection(userId: number, collectionId: number, trackPath: string): CollectionDetails | null;
  reorderCollectionTrack(userId: number, collectionId: number, trackPath: string, insertionIndex: number): CollectionDetails | null;
  getFavoriteTrackPaths(userId: number): string[];
  addFavorite(userId: number, track: FolderTrack): void;
  removeFavorite(userId: number, trackPath: string): void;
  getUserCount(): number;
  getUserById(userId: number): UserAccount | null;
  getUserByUsername(username: string): UserAccount | null;
  listUsers(): UserSummary[];
  bootstrapAdmin(username: string, passwordHash: string, salt: string): UserAccount | null;
  createUser(username: string, passwordHash: string, salt: string, isAdmin: boolean): UserAccount;
  updateUser(userId: number, username: string, isAdmin: boolean): UserAccount | null;
  updateUserPassword(userId: number, passwordHash: string, salt: string): UserAccount | null;
  assignUnownedDataToUser(userId: number): void;
  getAuthSession(sessionId: string): AuthSessionRecord | null;
  saveAuthSession(session: AuthSessionRecord): void;
  deleteAuthSession(sessionId: string): void;
  deleteAuthSessionsByUserId(userId: number): void;
  deleteExpiredAuthSessions(now: number): void;
  listActiveAuthSessions(now: number): AdminAuthSession[];
  listAdminPlaybackStatuses(): AdminPlaybackStatus[];
  getUserSettings(userId: number): UserSettings;
  setUserSettings(userId: number, settings: UserSettings): UserSettings;
  getLyricsCache(trackPath: string): LyricsCacheEntry | null;
  saveLyricsCache(entry: LyricsCacheEntry): LyricsCacheEntry;
  createTrackShare(trackPath: string, userId: number, ttlHours: number): PublicTrackShareRecord;
  getTrackShare(token: string): PublicTrackShareRecord | null;
  recordTrackShareAccess(token: string): void;
  createCollectionShare(collectionId: number, userId: number, ttlHours: number): PublicCollectionShareRecord;
  getCollectionShare(token: string): PublicCollectionShareRecord | null;
  recordCollectionShareAccess(token: string): void;
  createFolderShare(folderPath: string, userId: number, ttlHours: number): PublicFolderShareRecord;
  getFolderShare(token: string): PublicFolderShareRecord | null;
  recordFolderShareAccess(token: string): void;
  getRescanStatus(): LibraryRescanStatus;
  stopRescan(): void;
  rescanAllRoots(): void;
  rescanRoot(rootPath: string): void;
  startBackgroundScan(roots: string[]): void;
}

export interface ArtistTopTrackCacheItem {
  title: string;
  artistName: string | null;
  recordingMbid: string | null;
}

export interface ArtistTopTracksCacheEntry {
  artistKey: string;
  artistName: string;
  artistMbid: string | null;
  status: "ready" | "missing" | "error";
  tracks: ArtistTopTrackCacheItem[];
  fetchedAt: string;
  expiresAt: string;
  error: string | null;
}
