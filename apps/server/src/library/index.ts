/**
 * Точка входа сервиса индекса библиотеки.
 * Инициализирует базу данных и собирает все репозитории в единый сервис,
 * реализующий интерфейс LibraryIndexService.
 */

import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { LibraryIndexService } from "./contracts.js";
import { initializeDatabase } from "./db.js";
import { backupBeforeMobileMigration, recordMobileSchemaVersion } from "./mobile-migration.js";
import { getDataDirectory } from "./defaults.js";
import { createCollectionRepository } from "./collection-repository.js";
import { createLyricsRepository } from "./lyrics-repository.js";
import { createRecentRepository } from "./recent-repository.js";
import { createScanner } from "./scanner.js";
import { createSettingsRepository } from "./settings-repository.js";
import { createShareRepository } from "./share-repository.js";
import { createTrackRepository } from "./track-repository.js";
import { createUserRepository } from "./user-repository.js";
import { createArtistTopTracksRepository } from "./artist-top-tracks-repository.js";
import { createMobileSyncRepository } from "../mobile/sync.js";
import { createMobileRepository } from "../mobile/repository.js";
import { createMobileAccess } from "../mobile/access.js";
import { createFileIdentities } from "../mobile/file-identities.js";

export type {
  AdminAuthSession,
  ArtistTopTracksCacheEntry,
  AdminPlaybackStatus,
  AuthSessionRecord,
  LibraryIndexService,
  LyricsCacheEntry,
  PublicCollectionShareRecord,
  PublicFolderShareRecord,
  PublicTrackShareRecord,
  UserAccount,
  UserSettings,
  UserSummary,
} from "./contracts.js";

/**
 * Создаёт и возвращает сервис индекса библиотеки.
 * Инициализирует директорию данных, базу данных SQLite и все репозитории.
 */
export async function createLibraryIndexService(): Promise<LibraryIndexService> {
  const dataDirectory = getDataDirectory();
  await mkdir(dataDirectory, { recursive: true });

  const db = new DatabaseSync(join(dataDirectory, "library.sqlite"));
  try {
    const backup = await backupBeforeMobileMigration(db, dataDirectory);
    if (backup) console.info(`Database recovery snapshot: ${backup}`);
    initializeDatabase(db);
  } catch (error) { db.close(); throw error; }

  const trackRepo = createTrackRepository(db);
  const userRepo = createUserRepository(db);
  const collectionRepo = createCollectionRepository(db);
  const settingsRepo = createSettingsRepository(db);
  const lyricsRepo = createLyricsRepository(db);
  const recentRepo = createRecentRepository(db);
  const shareRepo = createShareRepository(db);
  const artistTopTracksRepo = createArtistTopTracksRepository(db);

  let mobile: ReturnType<typeof createMobileRepository>;
  let mobileSync: ReturnType<typeof createMobileSyncRepository>;
  let mobileAccess: ReturnType<typeof createMobileAccess>;
  let rememberFile: ReturnType<typeof createFileIdentities>;
  db.exec("SAVEPOINT mobile_schema");
  try {
    mobile = createMobileRepository(db);
    mobileSync = createMobileSyncRepository(db, collectionRepo, recentRepo, trackRepo, mobile);
    mobileAccess = createMobileAccess(db, mobile.serverInstanceId);
    rememberFile = createFileIdentities(db, mobile);
    recordMobileSchemaVersion(db);
    db.exec("RELEASE mobile_schema");
  } catch (error) {
    db.exec("ROLLBACK TO mobile_schema; RELEASE mobile_schema");
    db.close();
    throw error;
  }
  const scanner = createScanner(db, {
    getTracksByFolder: trackRepo.getTracksByFolder,
    getMusicRoots: settingsRepo.getMusicRoots,
    rememberFile,
  });
  return {
    async close() { await scanner.stop(); db.close(); },
    mobile, mobileSync, mobileAccess,
    // --- Треки ---
    getTracksByFolder: trackRepo.getTracksByFolder,
    getIndexedTracksByFolder: trackRepo.getIndexedTracksByFolder,
    getTrackByPath: trackRepo.getTrackByPath,
    searchTracks: trackRepo.searchTracks,
    updateTrackTags: trackRepo.updateTrackTags,

    // --- Сканирование ---
    ensureFolderIndexed: scanner.ensureFolderIndexed,
    ensureFolderTreeIndexed: scanner.ensureFolderTreeIndexed,
    getRescanStatus: scanner.getRescanStatus,
    stopRescan: scanner.stopRescan,
    rescanAllRoots: scanner.rescanAllRoots,
    rescanRoot: scanner.rescanRoot,
    startBackgroundScan: scanner.startBackgroundScan,

    // --- Корни библиотеки ---
    getMusicRoots: settingsRepo.getMusicRoots,
    initializeMusicRoots: settingsRepo.initializeMusicRoots,
    addMusicRoot: settingsRepo.addMusicRoot,
    updateMusicRoot: settingsRepo.updateMusicRoot,

    // Удаление корня: сначала убираем запись, затем очищаем индекс треков
    removeMusicRoot(rootPath: string): void {
      settingsRepo.removeMusicRootRecord(rootPath);
      scanner.clearRootIndex(rootPath);
    },

    // --- App state ---
    getAppStateValue: settingsRepo.getAppStateValue,
    setAppStateValue: settingsRepo.setAppStateValue,

    // --- Сессии воспроизведения ---
    getPlaybackSession: settingsRepo.getPlaybackSession,
    savePlaybackSession: settingsRepo.savePlaybackSession,

    // --- История ---
    addHistoryEntry: recentRepo.addHistoryEntry,
    getRecentTracks: recentRepo.getRecentTracks,
    getTopPlayedTracks: recentRepo.getTopPlayedTracks,
    getTrackPersonalTopScore: recentRepo.getTrackPersonalTopScore,
    getPersonalTopStanding: recentRepo.getPersonalTopStanding,
    getArtistTopTracksCache: artistTopTracksRepo.getArtistTopTracksCache,
    saveArtistTopTracksCache: artistTopTracksRepo.saveArtistTopTracksCache,

    // --- Коллекции ---
    getCollections: collectionRepo.getCollections,
    getCollection: collectionRepo.getCollection,
    createCollection: collectionRepo.createCollection,
    addTracksToCollection: collectionRepo.addTracksToCollection,
    updateCollection: collectionRepo.updateCollection,
    removeCollection: collectionRepo.removeCollection,
    removeTrackFromCollection: collectionRepo.removeTrackFromCollection,
    reorderCollectionTrack: collectionRepo.reorderCollectionTrack,
    getFavoriteTrackPaths: collectionRepo.getFavoriteTrackPaths,
    addFavorite: collectionRepo.addFavorite,
    removeFavorite: collectionRepo.removeFavorite,

    // --- Пользователи и сессии ---
    getUserCount: userRepo.getUserCount,
    getUserById: userRepo.getUserById,
    getUserByUsername: userRepo.getUserByUsername,
    listUsers: userRepo.listUsers,
    bootstrapAdmin(username, passwordHash, salt) {
      db.exec("BEGIN IMMEDIATE");
      try {
        const user = userRepo.getUserCount() === 0
          ? userRepo.createUser(username, passwordHash, salt, true)
          : null;
        if (user) userRepo.assignUnownedDataToUser(user.id);
        db.exec("COMMIT");
        return user;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
    createUser: userRepo.createUser,
    updateUser: userRepo.updateUser,
    updateUserPassword: userRepo.updateUserPassword,
    assignUnownedDataToUser: userRepo.assignUnownedDataToUser,
    getAuthSession: userRepo.getAuthSession,
    saveAuthSession: userRepo.saveAuthSession,
    deleteAuthSession: userRepo.deleteAuthSession,
    deleteAuthSessionsByUserId: userRepo.deleteAuthSessionsByUserId,
    deleteExpiredAuthSessions: userRepo.deleteExpiredAuthSessions,
    listActiveAuthSessions: userRepo.listActiveAuthSessions,
    listAdminPlaybackStatuses: userRepo.listAdminPlaybackStatuses,

    // --- Настройки ---
    getUserSettings: settingsRepo.getUserSettings,
    setUserSettings: settingsRepo.setUserSettings,

    // --- Лирика ---
    getLyricsCache: lyricsRepo.getLyricsCache,
    saveLyricsCache: lyricsRepo.saveLyricsCache,

    // --- Публичные временные ссылки ---
    createTrackShare: shareRepo.createTrackShare,
    getTrackShare: shareRepo.getTrackShare,
    recordTrackShareAccess: shareRepo.recordTrackShareAccess,
    createCollectionShare: shareRepo.createCollectionShare,
    getCollectionShare: shareRepo.getCollectionShare,
    recordCollectionShareAccess: shareRepo.recordCollectionShareAccess,
    createFolderShare: shareRepo.createFolderShare,
    getFolderShare: shareRepo.getFolderShare,
    recordFolderShareAccess: shareRepo.recordFolderShareAccess,
  };
}
