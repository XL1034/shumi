/**
 * Репозиторий настроек и состояния приложения.
 * Управляет корнями музыкальной библиотеки, пользовательскими настройками,
 * сессиями воспроизведения и общим состоянием приложения (app_state).
 */

import { resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { MusicRoot, PlaybackSessionState } from "@shumi/shared";
import type { UserSettings } from "./contracts.js";
import {
  createDefaultPlaybackSession,
  DEFAULT_ACTIVE_THEME_ID,
  DEFAULT_SHOW_ENCODING_ISSUE_INDICATORS,
  DEFAULT_LEFT_PANEL_WIDTH,
  DEFAULT_PERSIST_FOLDER_TREE_STATE,
  DEFAULT_PLAYBACK_TITLE_TEMPLATE,
  DEFAULT_QUEUE_PANEL_WIDTH,
  DEFAULT_SHOW_NOW_PLAYING_IN_QUEUE,
  DEFAULT_SHOW_REMAINING_TIME,
  DEFAULT_SHOW_LISTENING_CELEBRATION,
  defaultRootLabel,
  normalizePlaybackSession,
} from "./defaults.js";

/** Возвращает объект с функциями управления настройками. */
export function createSettingsRepository(db: DatabaseSync) {
  // --- Корни музыкальной библиотеки ---

  const selectMusicRoots = db.prepare(`
    SELECT path, label FROM music_roots ORDER BY path COLLATE NOCASE
  `);

  const insertMusicRoot = db.prepare(`
    INSERT INTO music_roots (path, label, added_at)
    VALUES (?, ?, ?)
    ON CONFLICT(path) DO UPDATE SET label = excluded.label
  `);

  const deleteMusicRoot = db.prepare(`
    DELETE FROM music_roots WHERE path = ?
  `);

  const updateMusicRootLabel = db.prepare(`
    UPDATE music_roots SET label = ? WHERE path = ?
  `);

  // --- Общее состояние приложения (ключ → значение) ---

  const selectAppState = db.prepare(`
    SELECT value FROM app_state WHERE key = ?
  `);

  const upsertAppState = db.prepare(`
    INSERT INTO app_state (key, value) VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value
  `);

  // --- Сессии воспроизведения ---

  const selectUserPlaybackSession = db.prepare(`
    SELECT value FROM user_playback_sessions WHERE user_id = ?
  `);

  const upsertUserPlaybackSession = db.prepare(`
    INSERT INTO user_playback_sessions (user_id, value, updated_at)
    VALUES (?, ?, ?)
    ON CONFLICT(user_id) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
  `);

  // --- Пользовательские настройки ---

  const selectUserSettings = db.prepare(`
    SELECT
      playback_title_template, show_now_playing_in_queue, show_encoding_issue_indicators,
      persist_folder_tree_state,
      browser_selected_folder_path, browser_expanded_paths, folder_cover_selections, active_theme_id,
      show_remaining_time, show_listening_celebration,
      left_panel_width, queue_panel_width, search_history, last_route
    FROM user_settings WHERE user_id = ?
  `);

  const upsertUserSettings = db.prepare(`
    INSERT INTO user_settings (
      user_id, playback_title_template, show_now_playing_in_queue, show_encoding_issue_indicators,
      persist_folder_tree_state,
      browser_selected_folder_path, browser_expanded_paths, folder_cover_selections, active_theme_id,
      show_remaining_time, show_listening_celebration,
      left_panel_width, queue_panel_width, search_history, last_route, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(user_id) DO UPDATE SET
      playback_title_template = excluded.playback_title_template,
      show_now_playing_in_queue = excluded.show_now_playing_in_queue,
      show_encoding_issue_indicators = excluded.show_encoding_issue_indicators,
      persist_folder_tree_state = excluded.persist_folder_tree_state,
      browser_selected_folder_path = excluded.browser_selected_folder_path,
      browser_expanded_paths = excluded.browser_expanded_paths,
      folder_cover_selections = excluded.folder_cover_selections,
      active_theme_id = excluded.active_theme_id,
      show_remaining_time = excluded.show_remaining_time,
      show_listening_celebration = excluded.show_listening_celebration,
      left_panel_width = excluded.left_panel_width,
      queue_panel_width = excluded.queue_panel_width,
      search_history = excluded.search_history,
      last_route = excluded.last_route,
      updated_at = excluded.updated_at
  `);

  // --- Публичный API: корни библиотеки ---

  /** Возвращает все настроенные корневые папки музыкальной библиотеки. */
  function getMusicRoots(): MusicRoot[] {
    return selectMusicRoots.all().map((row) => {
      const mapped = row as { path: string; label: string | null };
      return {
        path: mapped.path,
        label: mapped.label?.trim() || defaultRootLabel(mapped.path),
      };
    });
  }

  /**
   * Добавляет корневые папки при первом запуске, если они ещё не настроены.
   * Вызывается один раз: при повторном вызове ничего не делает.
   */
  function initializeMusicRoots(defaultRoots: string[]): void {
    if (selectAppState.get("music_roots_initialized") !== undefined) return;

    const timestamp = new Date().toISOString();
    for (const rootPath of defaultRoots.map((value) => resolve(value))) {
      insertMusicRoot.run(rootPath, defaultRootLabel(rootPath), timestamp);
    }
    upsertAppState.run("music_roots_initialized", "1");
  }

  /**
   * Добавляет корневую папку.
   * @param label — отображаемое имя (по умолчанию — последний сегмент пути)
   */
  function addMusicRoot(rootPath: string, label?: string): void {
    const normalizedPath = resolve(rootPath);
    insertMusicRoot.run(
      normalizedPath,
      label?.trim() || defaultRootLabel(normalizedPath),
      new Date().toISOString(),
    );
  }

  /**
   * Удаляет запись о корневой папке.
   * Для очистки индекса вызвать clearRootIndex из scanner.ts.
   */
  function removeMusicRootRecord(rootPath: string): void {
    deleteMusicRoot.run(resolve(rootPath));
  }

  /** Обновляет отображаемое имя корневой папки. */
  function updateMusicRoot(rootPath: string, label: string): void {
    const normalizedPath = resolve(rootPath);
    updateMusicRootLabel.run(label.trim() || defaultRootLabel(normalizedPath), normalizedPath);
  }

  // --- App state ---

  /** Возвращает строковое значение из таблицы app_state или null. */
  function getAppStateValue(key: string): string | null {
    const row = selectAppState.get(key) as { value: string } | undefined;
    return row?.value ?? null;
  }

  /** Устанавливает строковое значение в таблице app_state. */
  function setAppStateValue(key: string, value: string): void {
    upsertAppState.run(key, value);
  }

  // --- Сессии воспроизведения ---

  /**
   * Возвращает сохранённое состояние очереди воспроизведения пользователя.
   * При повреждённых данных возвращает пустое состояние по умолчанию.
   */
  function getPlaybackSession(userId: number): PlaybackSessionState {
    const row = selectUserPlaybackSession.get(userId) as { value: string } | undefined;
    if (row === undefined) return createDefaultPlaybackSession();

    try {
      return normalizePlaybackSession(JSON.parse(row.value) as Partial<PlaybackSessionState>);
    } catch (error) {
      console.warn("Failed to parse persisted playback session", error);
      return createDefaultPlaybackSession();
    }
  }

  /**
   * Сохраняет текущее состояние очереди воспроизведения пользователя.
   */
  function savePlaybackSession(userId: number, state: PlaybackSessionState): void {
    upsertUserPlaybackSession.run(
      userId,
      JSON.stringify(normalizePlaybackSession(state)),
      new Date().toISOString(),
    );
  }

  // --- Пользовательские настройки ---

  /**
   * Возвращает настройки пользователя, подставляя значения по умолчанию для пустых полей.
   */
  function getUserSettings(userId: number): UserSettings {
    const row = selectUserSettings.get(userId) as
      | {
          playback_title_template: string;
          show_now_playing_in_queue: number | null;
          show_encoding_issue_indicators: number | null;
          persist_folder_tree_state: number | null;
          browser_selected_folder_path: string | null;
          browser_expanded_paths: string | null;
          folder_cover_selections: string | null;
          active_theme_id: string | null;
          show_remaining_time: number | null;
          show_listening_celebration: number | null;
          left_panel_width: number | null;
          queue_panel_width: number | null;
          search_history: string | null;
          last_route: string | null;
        }
      | undefined;

    let browserExpandedPaths: string[] = [];
    let searchHistory: string[] = [];
    let folderCoverSelections: Record<string, string> = {};

    try {
      browserExpandedPaths = JSON.parse(row?.browser_expanded_paths ?? "[]") as string[];
    } catch {
      browserExpandedPaths = [];
    }

    try {
      searchHistory = JSON.parse(row?.search_history ?? "[]") as string[];
    } catch {
      searchHistory = [];
    }

    try {
      folderCoverSelections = JSON.parse(row?.folder_cover_selections ?? "{}") as Record<string, string>;
    } catch {
      folderCoverSelections = {};
    }

    return {
      playbackTitleTemplate: row?.playback_title_template?.trim() || DEFAULT_PLAYBACK_TITLE_TEMPLATE,
      showNowPlayingInQueue: row?.show_now_playing_in_queue !== 0,
      showEncodingIssueIndicators: row?.show_encoding_issue_indicators !== 0,
      persistFolderTreeState: row?.persist_folder_tree_state !== 0,
      browserSelectedFolderPath: row?.browser_selected_folder_path?.trim() || null,
      browserExpandedPaths: browserExpandedPaths.filter(
        (v): v is string => typeof v === "string" && v.length > 0,
      ),
      folderCoverSelections: Object.fromEntries(
        Object.entries(folderCoverSelections).filter(([key, value]) => key.length > 0 && typeof value === "string"),
      ),
      activeThemeId: row?.active_theme_id?.trim() || DEFAULT_ACTIVE_THEME_ID,
      showRemainingTime: row?.show_remaining_time !== 0,
      showListeningCelebration: row?.show_listening_celebration === 1,
      leftPanelWidth:
        Number.isFinite(row?.left_panel_width) && (row?.left_panel_width ?? 0) > 0
          ? row!.left_panel_width!
          : DEFAULT_LEFT_PANEL_WIDTH,
      queuePanelWidth:
        Number.isFinite(row?.queue_panel_width) && (row?.queue_panel_width ?? 0) > 0
          ? row!.queue_panel_width!
          : DEFAULT_QUEUE_PANEL_WIDTH,
      searchHistory: searchHistory.filter((v): v is string => typeof v === "string" && v.length > 0),
      lastRoute: row?.last_route?.trim() || null,
    };
  }

  /**
   * Сохраняет настройки пользователя с нормализацией и валидацией значений.
   */
  function setUserSettings(userId: number, settings: UserSettings): UserSettings {
    const playbackTitleTemplate = settings.playbackTitleTemplate.trim() || DEFAULT_PLAYBACK_TITLE_TEMPLATE;
    const showNowPlayingInQueue = settings.showNowPlayingInQueue ?? DEFAULT_SHOW_NOW_PLAYING_IN_QUEUE;
    const showEncodingIssueIndicators = settings.showEncodingIssueIndicators ?? DEFAULT_SHOW_ENCODING_ISSUE_INDICATORS;
    const persistFolderTreeState = settings.persistFolderTreeState ?? DEFAULT_PERSIST_FOLDER_TREE_STATE;
    const browserSelectedFolderPath = settings.browserSelectedFolderPath?.trim() || null;
    const browserExpandedPaths = settings.browserExpandedPaths
      .filter((v) => typeof v === "string" && v.trim().length > 0)
      .map((v) => v.trim());
    const folderCoverSelections = Object.fromEntries(
      Object.entries(settings.folderCoverSelections ?? {}).filter(
        ([key, value]) => key.trim().length > 0 && typeof value === "string" && value.trim().length > 0,
      ),
    );
    const activeThemeId = settings.activeThemeId.trim() || DEFAULT_ACTIVE_THEME_ID;
    const showRemainingTime = settings.showRemainingTime ?? DEFAULT_SHOW_REMAINING_TIME;
    const showListeningCelebration =
      settings.showListeningCelebration ?? DEFAULT_SHOW_LISTENING_CELEBRATION;
    const leftPanelWidth =
      Number.isFinite(settings.leftPanelWidth) && settings.leftPanelWidth > 0
        ? Math.round(settings.leftPanelWidth)
        : DEFAULT_LEFT_PANEL_WIDTH;
    const queuePanelWidth =
      Number.isFinite(settings.queuePanelWidth) && settings.queuePanelWidth > 0
        ? Math.round(settings.queuePanelWidth)
        : DEFAULT_QUEUE_PANEL_WIDTH;
    // Ограничиваем историю поиска до 8 элементов
    const searchHistory = settings.searchHistory
      .filter((v) => typeof v === "string" && v.trim().length > 0)
      .map((v) => v.trim())
      .slice(0, 8);
    const lastRoute = settings.lastRoute?.trim() || null;

    upsertUserSettings.run(
      userId, playbackTitleTemplate,
      showNowPlayingInQueue ? 1 : 0,
      showEncodingIssueIndicators ? 1 : 0,
      persistFolderTreeState ? 1 : 0,
      browserSelectedFolderPath,
      JSON.stringify(browserExpandedPaths),
      JSON.stringify(folderCoverSelections),
      activeThemeId,
      showRemainingTime ? 1 : 0,
      showListeningCelebration ? 1 : 0,
      leftPanelWidth,
      queuePanelWidth,
      JSON.stringify(searchHistory),
      lastRoute,
      new Date().toISOString(),
    );

    return {
      playbackTitleTemplate,
      showNowPlayingInQueue,
      showEncodingIssueIndicators,
      persistFolderTreeState,
      browserSelectedFolderPath,
      browserExpandedPaths,
      folderCoverSelections,
      activeThemeId,
      showRemainingTime,
      showListeningCelebration,
      leftPanelWidth,
      queuePanelWidth,
      searchHistory,
      lastRoute,
    };
  }

  return {
    getMusicRoots,
    initializeMusicRoots,
    addMusicRoot,
    removeMusicRootRecord,
    updateMusicRoot,
    getAppStateValue,
    setAppStateValue,
    getPlaybackSession,
    savePlaybackSession,
    getUserSettings,
    setUserSettings,
  };
}
