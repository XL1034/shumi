/**
 * Репозиторий пользователей и сессий аутентификации.
 * Управляет учётными записями, хранением паролей и сессиями входа.
 */

import { DatabaseSync } from "node:sqlite";
import type { PlaybackSessionState } from "@shumi/shared";
import type {
  AdminAuthSession,
  AdminPlaybackStatus,
  AuthSessionRecord,
  UserAccount,
  UserRow,
  UserSummary,
} from "./contracts.js";
import { normalizePlaybackSession } from "./defaults.js";

/** Возвращает объект с функциями управления пользователями и сессиями. */
export function createUserRepository(db: DatabaseSync) {
  // --- Запросы: пользователи ---

  const selectUserCount = db.prepare(`
    SELECT COUNT(*) AS count FROM users
  `);

  const selectUserById = db.prepare(`
    SELECT id, username, password_hash, salt, session_version, is_admin, created_at, updated_at
    FROM users WHERE id = ?
  `);

  const selectUserByUsername = db.prepare(`
    SELECT id, username, password_hash, salt, session_version, is_admin, created_at, updated_at
    FROM users WHERE lower(username) = lower(?)
  `);

  const selectUsers = db.prepare(`
    SELECT id, username, is_admin, created_at
    FROM users ORDER BY lower(username)
  `);

  const insertUser = db.prepare(`
    INSERT INTO users (username, password_hash, salt, session_version, is_admin, created_at, updated_at)
    VALUES (?, ?, ?, 1, ?, ?, ?)
  `);

  const updateUserPasswordStatement = db.prepare(`
    UPDATE users
    SET password_hash = ?, salt = ?, session_version = session_version + 1, updated_at = ?
    WHERE id = ?
  `);

  const updateUserStatement = db.prepare(`
    UPDATE users SET username = ?, is_admin = ?, updated_at = ? WHERE id = ?
  `);

  const assignCollectionsToUser = db.prepare(`
    UPDATE collections SET user_id = ? WHERE user_id IS NULL
  `);

  const assignHistoryToUser = db.prepare(`
    UPDATE play_history SET user_id = ? WHERE user_id IS NULL
  `);

  // --- Запросы: сессии аутентификации ---

  const selectAuthSession = db.prepare(`
    SELECT session_id, user_id, session_version, expires_at
    FROM auth_sessions WHERE session_id = ?
  `);

  const upsertAuthSession = db.prepare(`
    INSERT INTO auth_sessions (session_id, user_id, session_version, expires_at, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(session_id) DO UPDATE SET
      user_id = excluded.user_id,
      session_version = excluded.session_version,
      expires_at = excluded.expires_at,
      updated_at = excluded.updated_at
  `);

  const deleteAuthSessionStatement = db.prepare(`
    DELETE FROM auth_sessions WHERE session_id = ?
  `);

  const deleteAuthSessionsByUserIdStatement = db.prepare(`
    DELETE FROM auth_sessions WHERE user_id = ?
  `);

  const deleteExpiredAuthSessionsStatement = db.prepare(`
    DELETE FROM auth_sessions WHERE expires_at <= ?
  `);

  const selectActiveAuthSessions = db.prepare(`
    SELECT
      s.session_id, s.user_id, s.session_version, s.expires_at, s.updated_at,
      u.username, u.is_admin
    FROM auth_sessions s
    INNER JOIN users u ON u.id = s.user_id
    WHERE s.expires_at > ?
    ORDER BY s.updated_at DESC, lower(u.username)
  `);

  const selectAdminPlaybackStatuses = db.prepare(`
    SELECT
      ups.user_id, ups.value, ups.updated_at,
      u.username, u.is_admin
    FROM user_playback_sessions ups
    INNER JOIN users u ON u.id = ups.user_id
    ORDER BY ups.updated_at DESC, lower(u.username)
  `);

  // Данные о легаси-сессии воспроизведения нужны при назначении данных первому пользователю
  const selectLegacyPlaybackSession = db.prepare(`
    SELECT value FROM app_state WHERE key = 'playback_session'
  `);
  const deleteLegacyPlaybackSession = db.prepare(`
    DELETE FROM app_state WHERE key = 'playback_session'
  `);
  const upsertUserPlaybackSession = db.prepare(`
    INSERT INTO user_playback_sessions (user_id, value, updated_at)
    VALUES (?, ?, ?)
    ON CONFLICT(user_id) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
  `);

  // --- Вспомогательный маппинг ---

  function mapUserAccount(row: UserRow): UserAccount {
    return {
      id: row.id,
      username: row.username,
      passwordHash: row.password_hash,
      salt: row.salt,
      sessionVersion: row.session_version,
      isAdmin: row.is_admin === 1,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  // --- Публичный API ---

  /** Возвращает количество зарегистрированных пользователей. */
  function getUserCount(): number {
    return (selectUserCount.get() as { count: number } | undefined)?.count ?? 0;
  }

  /**
   * Возвращает учётную запись по ID или null, если пользователь не найден.
   */
  function getUserById(userId: number): UserAccount | null {
    const row = selectUserById.get(userId) as UserRow | undefined;
    return row === undefined ? null : mapUserAccount(row);
  }

  /**
   * Возвращает учётную запись по имени пользователя (без учёта регистра) или null.
   */
  function getUserByUsername(username: string): UserAccount | null {
    const normalizedUsername = username.trim();
    if (normalizedUsername.length === 0) return null;
    const row = selectUserByUsername.get(normalizedUsername) as UserRow | undefined;
    return row === undefined ? null : mapUserAccount(row);
  }

  /** Возвращает список всех пользователей, отсортированный по имени. */
  function listUsers(): UserSummary[] {
    return selectUsers.all().map((row) => {
      const mapped = row as { id: number; username: string; is_admin: number; created_at: string };
      return {
        id: mapped.id,
        username: mapped.username,
        isAdmin: mapped.is_admin === 1,
        createdAt: mapped.created_at,
      };
    });
  }

  /**
   * Создаёт нового пользователя и возвращает его учётную запись.
   */
  function createUser(username: string, passwordHash: string, salt: string, isAdmin: boolean): UserAccount {
    const normalizedUsername = username.trim();
    const timestamp = new Date().toISOString();
    const result = insertUser.run(normalizedUsername, passwordHash, salt, isAdmin ? 1 : 0, timestamp, timestamp);
    return getUserById(Number(result.lastInsertRowid)) as UserAccount;
  }

  /**
   * Обновляет хэш пароля и соль пользователя.
   * Инкрементирует session_version, что инвалидирует все активные сессии.
   */
  function updateUserPassword(userId: number, passwordHash: string, salt: string): UserAccount | null {
    updateUserPasswordStatement.run(passwordHash, salt, new Date().toISOString(), userId);
    return getUserById(userId);
  }

  /**
   * Обновляет имя пользователя и флаг администратора.
   */
  function updateUser(userId: number, username: string, isAdmin: boolean): UserAccount | null {
    updateUserStatement.run(username.trim(), isAdmin ? 1 : 0, new Date().toISOString(), userId);
    return getUserById(userId);
  }

  /**
   * Назначает данные без владельца (коллекции, историю, легаси-сессию) первому пользователю.
   * Вызывается однократно при регистрации первого пользователя.
   */
  function assignUnownedDataToUser(userId: number): void {
    assignCollectionsToUser.run(userId);
    assignHistoryToUser.run(userId);

    // Переносим устаревшую глобальную сессию воспроизведения в пользовательскую
    const legacySession = selectLegacyPlaybackSession.get() as { value: string } | undefined;
    if (legacySession !== undefined) {
      upsertUserPlaybackSession.run(userId, legacySession.value, new Date().toISOString());
      deleteLegacyPlaybackSession.run();
    }
  }

  // --- Сессии аутентификации ---

  /**
   * Возвращает запись сессии по ID или null, если сессия не найдена или истекла.
   */
  function getAuthSession(sessionId: string): AuthSessionRecord | null {
    const row = selectAuthSession.get(sessionId) as
      | { session_id: string; user_id: number; session_version: number; expires_at: number }
      | undefined;

    if (row === undefined) return null;

    return {
      sessionId: row.session_id,
      userId: row.user_id,
      sessionVersion: row.session_version,
      expiresAt: row.expires_at,
    };
  }

  /** Сохраняет или обновляет сессию аутентификации. */
  function saveAuthSession(session: AuthSessionRecord): void {
    const timestamp = new Date().toISOString();
    upsertAuthSession.run(
      session.sessionId, session.userId, session.sessionVersion,
      session.expiresAt, timestamp, timestamp,
    );
  }

  /** Удаляет сессию аутентификации по ID (logout). */
  function deleteAuthSession(sessionId: string): void {
    deleteAuthSessionStatement.run(sessionId);
  }

  /** Удаляет все сессии указанного пользователя (смена пароля, удаление аккаунта). */
  function deleteAuthSessionsByUserId(userId: number): void {
    deleteAuthSessionsByUserIdStatement.run(userId);
  }

  /**
   * Удаляет просроченные сессии.
   * @param now — текущее время в миллисекундах (Date.now())
   */
  function deleteExpiredAuthSessions(now: number): void {
    deleteExpiredAuthSessionsStatement.run(now);
  }

  /**
   * Возвращает список активных (не истёкших) сессий для панели администратора.
   * @param now — текущее время в миллисекундах (Date.now())
   */
  function listActiveAuthSessions(now: number): AdminAuthSession[] {
    return selectActiveAuthSessions.all(now).map((row) => {
      const mapped = row as {
        session_id: string; user_id: number; username: string; is_admin: number;
        session_version: number; expires_at: number; updated_at: string;
      };
      return {
        sessionId: mapped.session_id,
        userId: mapped.user_id,
        username: mapped.username,
        isAdmin: mapped.is_admin === 1,
        sessionVersion: mapped.session_version,
        expiresAt: mapped.expires_at,
        updatedAt: mapped.updated_at,
      };
    });
  }

  /**
   * Возвращает статусы воспроизведения всех пользователей для панели администратора.
   * Записи с повреждёнными данными пропускаются.
   */
  function listAdminPlaybackStatuses(): AdminPlaybackStatus[] {
    return selectAdminPlaybackStatuses.all().flatMap((row) => {
      const mapped = row as {
        user_id: number; value: string; updated_at: string;
        username: string; is_admin: number;
      };
      try {
        const normalized = normalizePlaybackSession(JSON.parse(mapped.value) as Partial<PlaybackSessionState>);
        const currentTrack =
          normalized.currentIndex >= 0 && normalized.currentIndex < normalized.queue.length
            ? normalized.queue[normalized.currentIndex] ?? null
            : null;
        return [{
          userId: mapped.user_id,
          username: mapped.username,
          isAdmin: mapped.is_admin === 1,
          updatedAt: mapped.updated_at,
          isPlaying: normalized.isPlaying,
          contextLabel: normalized.contextLabel,
          currentTrack,
        }];
      } catch (error) {
        console.warn("Failed to parse admin playback status", error);
        return [];
      }
    });
  }

  return {
    getUserCount,
    getUserById,
    getUserByUsername,
    listUsers,
    createUser,
    updateUser,
    updateUserPassword,
    assignUnownedDataToUser,
    getAuthSession,
    saveAuthSession,
    deleteAuthSession,
    deleteAuthSessionsByUserId,
    deleteExpiredAuthSessions,
    listActiveAuthSessions,
    listAdminPlaybackStatuses,
  };
}
