/**
 * Серверные настройки (не пользовательские).
 * Хранятся в app_state и читаются/пишутся через getServerSettings / setServerSettings.
 */

import type { LibraryIndexService } from "../library/index.js";
import type { ServerSettingsResponse, UpdateServerSettingsRequest } from "@shumi/shared";

const LYRICS_LOOKUP_ENABLED_KEY = "lyrics_lookup_enabled";
const FOLDER_TOP_TRACKS_ENABLED_KEY = "folder_top_tracks_enabled";
const ALLOW_IFRAME_EMBEDDING_KEY = "allow_iframe_embedding";
const APP_DISPLAY_NAME_KEY = "app_display_name";
const DEFAULT_APP_DISPLAY_NAME = "Music Player";

function normalizeAppDisplayName(value: string | undefined | null): string {
  const normalized = value?.trim() ?? "";
  return normalized.length > 0 ? normalized.slice(0, 80) : DEFAULT_APP_DISPLAY_NAME;
}

export function getServerSettings(libraryIndex: LibraryIndexService): ServerSettingsResponse {
  return {
    appDisplayName: normalizeAppDisplayName(libraryIndex.getAppStateValue(APP_DISPLAY_NAME_KEY)),
    lyricsLookupEnabled: libraryIndex.getAppStateValue(LYRICS_LOOKUP_ENABLED_KEY) === "1",
    folderTopTracksEnabled: libraryIndex.getAppStateValue(FOLDER_TOP_TRACKS_ENABLED_KEY) === "1",
    allowIframeEmbedding: libraryIndex.getAppStateValue(ALLOW_IFRAME_EMBEDDING_KEY) === "1",
  };
}

export function setServerSettings(
  libraryIndex: LibraryIndexService,
  update: UpdateServerSettingsRequest,
): ServerSettingsResponse {
  const nextSettings = {
    ...getServerSettings(libraryIndex),
    ...(update.lyricsLookupEnabled !== undefined
      ? { lyricsLookupEnabled: update.lyricsLookupEnabled === true }
      : {}),
    ...(update.folderTopTracksEnabled !== undefined
      ? { folderTopTracksEnabled: update.folderTopTracksEnabled === true }
      : {}),
    ...(update.allowIframeEmbedding !== undefined
      ? { allowIframeEmbedding: update.allowIframeEmbedding === true }
      : {}),
    ...(update.appDisplayName !== undefined
      ? { appDisplayName: normalizeAppDisplayName(update.appDisplayName) }
      : {}),
  };

  libraryIndex.setAppStateValue(
    LYRICS_LOOKUP_ENABLED_KEY,
    nextSettings.lyricsLookupEnabled ? "1" : "0",
  );
  libraryIndex.setAppStateValue(
    FOLDER_TOP_TRACKS_ENABLED_KEY,
    nextSettings.folderTopTracksEnabled ? "1" : "0",
  );
  libraryIndex.setAppStateValue(
    ALLOW_IFRAME_EMBEDDING_KEY,
    nextSettings.allowIframeEmbedding ? "1" : "0",
  );
  libraryIndex.setAppStateValue(APP_DISPLAY_NAME_KEY, nextSettings.appDisplayName);

  return nextSettings;
}
