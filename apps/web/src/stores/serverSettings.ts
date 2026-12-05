/**
 * Стор серверных настроек (общих для всех пользователей).
 * Загружает настройки с сервера и позволяет их изменять администратору.
 */

import { ref } from 'vue';
import { defineStore } from 'pinia';
import type { ServerSettingsResponse } from '@shumi/shared';
import { api } from 'boot/axios';

export const useServerSettingsStore = defineStore('serverSettings', () => {
  const lyricsLookupEnabled = ref(false);
  const folderTopTracksEnabled = ref(false);
  const allowIframeEmbedding = ref(false);
  const appDisplayName = ref('Music Player');
  const initialized = ref(false);
  const loading = ref(false);
  let activeLoadPromise: Promise<void> | null = null;

  function applySettings(settings: ServerSettingsResponse): void {
    appDisplayName.value = settings.appDisplayName;
    lyricsLookupEnabled.value = settings.lyricsLookupEnabled === true;
    folderTopTracksEnabled.value = settings.folderTopTracksEnabled === true;
    allowIframeEmbedding.value = settings.allowIframeEmbedding === true;
    initialized.value = true;
  }

  async function load(force = false): Promise<void> {
    if (!force && initialized.value) {
      return;
    }

    if (activeLoadPromise !== null) {
      await activeLoadPromise;
      return;
    }

    activeLoadPromise = (async () => {
      loading.value = true;

      try {
        const response = await api.get<ServerSettingsResponse>('/settings/server');
        applySettings(response.data);
      } finally {
        loading.value = false;
      }
    })();

    try {
      await activeLoadPromise;
    } finally {
      activeLoadPromise = null;
    }
  }

  async function setLyricsLookupEnabled(nextValue: boolean): Promise<void> {
    const previousValue = lyricsLookupEnabled.value;
    lyricsLookupEnabled.value = nextValue;

    try {
      const response = await api.put<ServerSettingsResponse>('/settings/server', {
        lyricsLookupEnabled: nextValue,
      });
      applySettings(response.data);
    } catch (error) {
      lyricsLookupEnabled.value = previousValue;
      throw error;
    }
  }

  async function setAllowIframeEmbedding(nextValue: boolean): Promise<void> {
    const previousValue = allowIframeEmbedding.value;
    allowIframeEmbedding.value = nextValue;

    try {
      const response = await api.put<ServerSettingsResponse>('/settings/server', {
        allowIframeEmbedding: nextValue,
      });
      applySettings(response.data);
    } catch (error) {
      allowIframeEmbedding.value = previousValue;
      throw error;
    }
  }

  async function setFolderTopTracksEnabled(nextValue: boolean): Promise<void> {
    const previousValue = folderTopTracksEnabled.value;
    folderTopTracksEnabled.value = nextValue;
    try {
      const response = await api.put<ServerSettingsResponse>('/settings/server', {
        folderTopTracksEnabled: nextValue,
      });
      applySettings(response.data);
    } catch (error) {
      folderTopTracksEnabled.value = previousValue;
      throw error;
    }
  }

  return {
    lyricsLookupEnabled,
    folderTopTracksEnabled,
    allowIframeEmbedding,
    appDisplayName,
    initialized,
    loading,
    load,
    setLyricsLookupEnabled,
    setFolderTopTracksEnabled,
    setAllowIframeEmbedding,
  };
});
