/**
 * Стор пользовательских настроек.
 * Кэширует настройки в localStorage для синхронного чтения при старте,
 * синхронизирует изменения с сервером через API.
 */

import { computed, ref } from 'vue';
import { defineStore } from 'pinia';
import { api } from 'boot/axios';

const PLAYBACK_TITLE_TEMPLATE_KEY = 'shumi.settings.playbackTitleTemplate';
const SHOW_NOW_PLAYING_IN_QUEUE_KEY = 'shumi.settings.showNowPlayingInQueue';
const SHOW_ENCODING_ISSUE_INDICATORS_KEY = 'shumi.settings.showEncodingIssueIndicators';
const PERSIST_TREE_STATE_KEY = 'shumi.settings.persistFolderTreeState';
const BROWSER_STATE_KEY = 'shumi.browser.folders';
const THEME_STORAGE_KEY = 'shumi.theme.active';
const PLAYBACK_TIME_DISPLAY_KEY = 'shumi.player.showRemainingTime';
const LEFT_PANEL_STORAGE_KEY = 'shumi.layout.leftPanelWidth';
const QUEUE_PANEL_STORAGE_KEY = 'shumi.layout.queuePanelWidth';
const SEARCH_HISTORY_KEY = 'shumi.search.history';
const ROUTER_LAST_ROUTE_KEY = 'shumi.router.last-route';
const LEGACY_LAST_ROUTE_KEY = 'shumi.lastRoute';

const DEFAULT_PLAYBACK_TITLE_TEMPLATE = '{track} - {artist}';
const DEFAULT_SHOW_NOW_PLAYING_IN_QUEUE = true;
const DEFAULT_SHOW_ENCODING_ISSUE_INDICATORS = true;
const DEFAULT_PERSIST_TREE_STATE = true;
const DEFAULT_ACTIVE_THEME_ID = 'amber';
const DEFAULT_SHOW_REMAINING_TIME = false;
const DEFAULT_SHOW_LISTENING_CELEBRATION = false;
const DEFAULT_LEFT_PANEL_WIDTH = 248;
const DEFAULT_QUEUE_PANEL_WIDTH = 264;

interface BrowserFoldersState {
  selectedFolderPath: string | null;
  expandedPaths: string[];
}

interface UserSettingsResponse {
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

type UserSettingsUpdate = Partial<UserSettingsResponse>;

function parseStringArray(rawValue: string | null): string[] {
  if (rawValue === null) {
    return [];
  }

  try {
    const parsed = JSON.parse(rawValue) as unknown;
    return Array.isArray(parsed)
      ? parsed.filter((value): value is string => typeof value === 'string' && value.trim().length > 0)
      : [];
  } catch {
    return [];
  }
}

function parseBrowserFoldersState(rawValue: string | null): Partial<UserSettingsResponse> {
  if (rawValue === null) {
    return {};
  }

  try {
    const parsed = JSON.parse(rawValue) as Partial<BrowserFoldersState>;
    const selectedFolderPath =
      typeof parsed.selectedFolderPath === 'string' && parsed.selectedFolderPath.trim().length > 0
        ? parsed.selectedFolderPath.trim()
        : null;
    const expandedPaths = Array.isArray(parsed.expandedPaths)
      ? parsed.expandedPaths.filter((value): value is string => typeof value === 'string' && value.trim().length > 0)
      : [];

    return {
      browserSelectedFolderPath: selectedFolderPath,
      browserExpandedPaths: expandedPaths,
    };
  } catch {
    return {};
  }
}

function normalizeRoute(value: string | null | undefined): string | null {
  if (typeof value !== 'string') {
    return null;
  }

  const normalized = value.trim();
  return normalized.length > 0 ? normalized : null;
}

function normalizeStringArray(values: string[] | null | undefined): string[] {
  return Array.isArray(values)
    ? values
      .filter((value): value is string => typeof value === 'string' && value.trim().length > 0)
      .map((value) => value.trim())
    : [];
}

function normalizeStringRecord(value: Record<string, string> | null | undefined): Record<string, string> {
  return value === null || value === undefined
    ? {}
    : Object.fromEntries(Object.entries(value).filter(([key, entry]) => key.length > 0 && typeof entry === 'string'));
}

function normalizeSettings(settings: Partial<UserSettingsResponse>): UserSettingsResponse {
  return {
    playbackTitleTemplate: settings.playbackTitleTemplate?.trim() || DEFAULT_PLAYBACK_TITLE_TEMPLATE,
    showNowPlayingInQueue: settings.showNowPlayingInQueue ?? DEFAULT_SHOW_NOW_PLAYING_IN_QUEUE,
    showEncodingIssueIndicators: settings.showEncodingIssueIndicators ?? DEFAULT_SHOW_ENCODING_ISSUE_INDICATORS,
    persistFolderTreeState: settings.persistFolderTreeState ?? DEFAULT_PERSIST_TREE_STATE,
    browserSelectedFolderPath: normalizeRoute(settings.browserSelectedFolderPath),
    browserExpandedPaths: normalizeStringArray(settings.browserExpandedPaths),
    folderCoverSelections: normalizeStringRecord(settings.folderCoverSelections),
    activeThemeId: settings.activeThemeId?.trim() || DEFAULT_ACTIVE_THEME_ID,
    showRemainingTime: settings.showRemainingTime ?? DEFAULT_SHOW_REMAINING_TIME,
    showListeningCelebration: settings.showListeningCelebration ?? DEFAULT_SHOW_LISTENING_CELEBRATION,
    leftPanelWidth:
      Number.isFinite(settings.leftPanelWidth) && (settings.leftPanelWidth ?? 0) > 0
        ? Math.round(settings.leftPanelWidth!)
        : DEFAULT_LEFT_PANEL_WIDTH,
    queuePanelWidth:
      Number.isFinite(settings.queuePanelWidth) && (settings.queuePanelWidth ?? 0) > 0
        ? Math.round(settings.queuePanelWidth!)
        : DEFAULT_QUEUE_PANEL_WIDTH,
    searchHistory: normalizeStringArray(settings.searchHistory).slice(0, 8),
    lastRoute: normalizeRoute(settings.lastRoute),
  };
}

function readLegacySettings(): Partial<UserSettingsResponse> {
  if (typeof window === 'undefined') {
    return {};
  }

  const savedTemplate = window.localStorage.getItem(PLAYBACK_TITLE_TEMPLATE_KEY)?.trim() ?? '';
  const savedShowNowPlayingInQueue = window.localStorage.getItem(SHOW_NOW_PLAYING_IN_QUEUE_KEY);
  const savedShowEncodingIssueIndicators = window.localStorage.getItem(SHOW_ENCODING_ISSUE_INDICATORS_KEY);
  const savedPersistTreeState = window.localStorage.getItem(PERSIST_TREE_STATE_KEY);
  const savedThemeId = window.localStorage.getItem(THEME_STORAGE_KEY)?.trim() ?? '';
  const savedShowRemainingTime = window.localStorage.getItem(PLAYBACK_TIME_DISPLAY_KEY);
  const savedLeftPanelWidth = window.localStorage.getItem(LEFT_PANEL_STORAGE_KEY);
  const savedQueuePanelWidth = window.localStorage.getItem(QUEUE_PANEL_STORAGE_KEY);
  const savedLastRoute =
    window.localStorage.getItem(ROUTER_LAST_ROUTE_KEY)?.trim()
    || window.localStorage.getItem(LEGACY_LAST_ROUTE_KEY)?.trim()
    || '';

  const parsedLeftPanelWidth = savedLeftPanelWidth === null ? Number.NaN : Number.parseFloat(savedLeftPanelWidth);
  const parsedQueuePanelWidth = savedQueuePanelWidth === null ? Number.NaN : Number.parseFloat(savedQueuePanelWidth);

  return {
    ...(savedTemplate.length > 0 ? { playbackTitleTemplate: savedTemplate } : {}),
    ...(savedShowNowPlayingInQueue !== null ? { showNowPlayingInQueue: savedShowNowPlayingInQueue === 'true' } : {}),
    ...(savedShowEncodingIssueIndicators !== null
      ? { showEncodingIssueIndicators: savedShowEncodingIssueIndicators === 'true' }
      : {}),
    ...(savedPersistTreeState !== null ? { persistFolderTreeState: savedPersistTreeState === 'true' } : {}),
    ...parseBrowserFoldersState(window.localStorage.getItem(BROWSER_STATE_KEY)),
    ...(savedThemeId.length > 0 ? { activeThemeId: savedThemeId } : {}),
    ...(savedShowRemainingTime !== null ? { showRemainingTime: savedShowRemainingTime === 'true' } : {}),
    ...(Number.isFinite(parsedLeftPanelWidth) ? { leftPanelWidth: parsedLeftPanelWidth } : {}),
    ...(Number.isFinite(parsedQueuePanelWidth) ? { queuePanelWidth: parsedQueuePanelWidth } : {}),
    searchHistory: parseStringArray(window.localStorage.getItem(SEARCH_HISTORY_KEY)).slice(0, 8),
    ...(savedLastRoute.length > 0 && savedLastRoute !== '/' ? { lastRoute: savedLastRoute } : {}),
  };
}

function clearLegacySettings(): void {
  if (typeof window === 'undefined') {
    return;
  }

  window.localStorage.removeItem(PLAYBACK_TITLE_TEMPLATE_KEY);
  window.localStorage.removeItem(SHOW_NOW_PLAYING_IN_QUEUE_KEY);
  window.localStorage.removeItem(SHOW_ENCODING_ISSUE_INDICATORS_KEY);
  window.localStorage.removeItem(PERSIST_TREE_STATE_KEY);
  window.localStorage.removeItem(BROWSER_STATE_KEY);
  window.localStorage.removeItem(THEME_STORAGE_KEY);
  window.localStorage.removeItem(PLAYBACK_TIME_DISPLAY_KEY);
  window.localStorage.removeItem(LEFT_PANEL_STORAGE_KEY);
  window.localStorage.removeItem(QUEUE_PANEL_STORAGE_KEY);
  window.localStorage.removeItem(SEARCH_HISTORY_KEY);
  window.localStorage.removeItem(ROUTER_LAST_ROUTE_KEY);
  window.localStorage.removeItem(LEGACY_LAST_ROUTE_KEY);
}

function settingsEqual(left: UserSettingsResponse, right: UserSettingsResponse): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

export const useAppSettingsStore = defineStore('appSettings', () => {
  const playbackTitleTemplate = ref(DEFAULT_PLAYBACK_TITLE_TEMPLATE);
  const showNowPlayingInQueue = ref(DEFAULT_SHOW_NOW_PLAYING_IN_QUEUE);
  const showEncodingIssueIndicators = ref(DEFAULT_SHOW_ENCODING_ISSUE_INDICATORS);
  const persistFolderTreeState = ref(DEFAULT_PERSIST_TREE_STATE);
  const browserSelectedFolderPath = ref<string | null>(null);
  const browserExpandedPaths = ref<string[]>([]);
  const folderCoverSelections = ref<Record<string, string>>({});
  const activeThemeId = ref(DEFAULT_ACTIVE_THEME_ID);
  const showRemainingTime = ref(DEFAULT_SHOW_REMAINING_TIME);
  const showListeningCelebration = ref(DEFAULT_SHOW_LISTENING_CELEBRATION);
  const leftPanelWidth = ref(DEFAULT_LEFT_PANEL_WIDTH);
  const queuePanelWidth = ref(DEFAULT_QUEUE_PANEL_WIDTH);
  const searchHistory = ref<string[]>([]);
  const lastRoute = ref<string | null>(null);
  const initialized = ref(false);
  let initializePromise: Promise<void> | null = null;
  let pendingSaveSettings: UserSettingsResponse | null = null;
  let activeSavePromise: Promise<void> | null = null;

  function snapshot(): UserSettingsResponse {
    return normalizeSettings({
      playbackTitleTemplate: playbackTitleTemplate.value,
      showNowPlayingInQueue: showNowPlayingInQueue.value,
      showEncodingIssueIndicators: showEncodingIssueIndicators.value,
      persistFolderTreeState: persistFolderTreeState.value,
      browserSelectedFolderPath: browserSelectedFolderPath.value,
      browserExpandedPaths: browserExpandedPaths.value,
      folderCoverSelections: folderCoverSelections.value,
      activeThemeId: activeThemeId.value,
      showRemainingTime: showRemainingTime.value,
      showListeningCelebration: showListeningCelebration.value,
      leftPanelWidth: leftPanelWidth.value,
      queuePanelWidth: queuePanelWidth.value,
      searchHistory: searchHistory.value,
      lastRoute: lastRoute.value,
    });
  }

  function applySettings(settings: Partial<UserSettingsResponse>): void {
    const normalized = normalizeSettings(settings);
    playbackTitleTemplate.value = normalized.playbackTitleTemplate;
    showNowPlayingInQueue.value = normalized.showNowPlayingInQueue;
    showEncodingIssueIndicators.value = normalized.showEncodingIssueIndicators;
    persistFolderTreeState.value = normalized.persistFolderTreeState;
    browserSelectedFolderPath.value = normalized.browserSelectedFolderPath;
    browserExpandedPaths.value = normalized.browserExpandedPaths;
    folderCoverSelections.value = normalized.folderCoverSelections;
    activeThemeId.value = normalized.activeThemeId;
    showRemainingTime.value = normalized.showRemainingTime;
    showListeningCelebration.value = normalized.showListeningCelebration;
    leftPanelWidth.value = normalized.leftPanelWidth;
    queuePanelWidth.value = normalized.queuePanelWidth;
    searchHistory.value = normalized.searchHistory;
    lastRoute.value = normalized.lastRoute;
  }

  async function initialize(): Promise<void> {
    if (typeof window === 'undefined') {
      return;
    }

    if (initialized.value) {
      return;
    }

    if (initializePromise !== null) {
      await initializePromise;
      return;
    }

    initializePromise = (async () => {
      const legacySettings = normalizeSettings(readLegacySettings());

      try {
        const response = await api.get<UserSettingsResponse>('/settings/user');
        const remoteSettings = normalizeSettings(response.data);
        const shouldMigrateLegacy = !settingsEqual(legacySettings, normalizeSettings({}));
        const nextSettings = shouldMigrateLegacy
          ? normalizeSettings({ ...remoteSettings, ...legacySettings })
          : remoteSettings;

        if (shouldMigrateLegacy && !settingsEqual(nextSettings, remoteSettings)) {
          const migrated = await api.put<UserSettingsResponse>('/settings/user', nextSettings);
          applySettings(migrated.data);
        } else {
          applySettings(remoteSettings);
        }

        clearLegacySettings();
      } catch {
        applySettings(legacySettings);
      }

      initialized.value = true;
    })();

    try {
      await initializePromise;
    } finally {
      initializePromise = null;
    }
  }

  async function flushPendingSaveSettings(): Promise<void> {
    if (activeSavePromise !== null) {
      await activeSavePromise;
      return;
    }

    activeSavePromise = (async () => {
      while (pendingSaveSettings !== null) {
        const settingsToSave = pendingSaveSettings;
        pendingSaveSettings = null;

        const response = await api.put<UserSettingsResponse>('/settings/user', settingsToSave);

        if (pendingSaveSettings === null) {
          applySettings(response.data);
        }

        clearLegacySettings();
      }
    })();

    try {
      await activeSavePromise;
    } finally {
      activeSavePromise = null;
    }
  }

  async function saveSettings(update: UserSettingsUpdate): Promise<void> {
    const nextSettings = normalizeSettings({
      ...snapshot(),
      ...update,
    });

    applySettings(nextSettings);
    pendingSaveSettings = nextSettings;
    await flushPendingSaveSettings();
  }

  async function setPlaybackTitleTemplate(nextTemplate: string): Promise<void> {
    await saveSettings({ playbackTitleTemplate: nextTemplate });
  }

  async function setShowNowPlayingInQueue(nextValue: boolean): Promise<void> {
    await saveSettings({ showNowPlayingInQueue: nextValue });
  }

  async function setShowEncodingIssueIndicators(nextValue: boolean): Promise<void> {
    await saveSettings({ showEncodingIssueIndicators: nextValue });
  }

  async function setPersistFolderTreeState(nextValue: boolean): Promise<void> {
    await saveSettings({ persistFolderTreeState: nextValue });
  }

  async function setBrowserFoldersState(nextState: Partial<BrowserFoldersState>): Promise<void> {
    await saveSettings({
      browserSelectedFolderPath:
        nextState.selectedFolderPath === undefined ? browserSelectedFolderPath.value : nextState.selectedFolderPath,
      browserExpandedPaths:
        nextState.expandedPaths === undefined ? browserExpandedPaths.value : nextState.expandedPaths,
    });
  }

  async function setFolderCoverSelection(folderPath: string, childFolderPath: string): Promise<void> {
    await saveSettings({
      folderCoverSelections: { ...folderCoverSelections.value, [folderPath]: childFolderPath },
    });
  }

  async function setActiveThemeId(nextThemeId: string): Promise<void> {
    await saveSettings({ activeThemeId: nextThemeId });
  }

  async function setShowRemainingTime(nextValue: boolean): Promise<void> {
    await saveSettings({ showRemainingTime: nextValue });
  }

  async function setShowListeningCelebration(nextValue: boolean): Promise<void> {
    await saveSettings({ showListeningCelebration: nextValue });
  }

  async function setLeftPanelWidth(nextValue: number): Promise<void> {
    await saveSettings({ leftPanelWidth: nextValue });
  }

  async function setQueuePanelWidth(nextValue: number): Promise<void> {
    await saveSettings({ queuePanelWidth: nextValue });
  }

  async function setSearchHistory(nextValue: string[]): Promise<void> {
    await saveSettings({ searchHistory: nextValue });
  }

  async function pushSearchHistory(query: string): Promise<void> {
    const normalized = query.trim();

    if (normalized.length === 0) {
      return;
    }

    await saveSettings({
      searchHistory: [normalized, ...searchHistory.value.filter((entry) => entry !== normalized)].slice(0, 8),
    });
  }

  async function setLastRoute(nextValue: string | null): Promise<void> {
    await saveSettings({ lastRoute: nextValue });
  }

  const playbackTitleTemplateSuffix = computed(() => '| Shumi');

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
    playbackTitleTemplateSuffix,
    initialized,
    initialize,
    saveSettings,
    setPlaybackTitleTemplate,
    setShowNowPlayingInQueue,
    setShowEncodingIssueIndicators,
    setPersistFolderTreeState,
    setBrowserFoldersState,
    setFolderCoverSelection,
    setActiveThemeId,
    setShowRemainingTime,
    setShowListeningCelebration,
    setLeftPanelWidth,
    setQueuePanelWidth,
    setSearchHistory,
    pushSearchHistory,
    setLastRoute,
  };
});
