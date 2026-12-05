/**
 * Стор текстов песен.
 * Загружает и кэширует тексты для текущего трека, поддерживает принудительное обновление.
 */

import { ref } from 'vue';
import { defineStore } from 'pinia';
import type { LyricsResponse } from '@shumi/shared';
import { api } from 'boot/axios';
import { useServerSettingsStore } from 'src/stores/serverSettings';

function createDisabledResponse(path: string): LyricsResponse {
  return {
    path,
    status: 'disabled',
    provider: null,
    kind: null,
    plainLyrics: null,
    syncedLyrics: null,
    lines: [],
    language: null,
    matchConfidence: null,
    fetchedAt: null,
    canRefresh: false,
    error: null,
  };
}

export const useLyricsStore = defineStore('lyrics', () => {
  const serverSettings = useServerSettingsStore();
  const activePath = ref<string | null>(null);
  const activeLyrics = ref<LyricsResponse | null>(null);
  const loading = ref(false);
  const cache = new Map<string, LyricsResponse>();
  let requestToken = 0;

  function clear(): void {
    activePath.value = null;
    activeLyrics.value = null;
  }

  async function loadLyrics(trackPath: string, options?: { force?: boolean }): Promise<LyricsResponse> {
    const isTrackChanged = activePath.value !== trackPath;
    activePath.value = trackPath;
    const currentToken = ++requestToken;

    if (isTrackChanged) {
      activeLyrics.value = null;
    }

    await serverSettings.load();

    if (!serverSettings.lyricsLookupEnabled) {
      const disabledResponse = createDisabledResponse(trackPath);
      if (currentToken === requestToken) {
        activeLyrics.value = disabledResponse;
      }
      return disabledResponse;
    }

    if (options?.force !== true) {
      const cached = cache.get(trackPath);

      if (cached !== undefined) {
        if (currentToken === requestToken) {
          activeLyrics.value = cached;
        }
        return cached;
      }
    }

    loading.value = true;

    try {
      const response = options?.force === true
        ? await api.post<LyricsResponse>('/lyrics/refresh', { path: trackPath })
        : await api.get<LyricsResponse>('/lyrics', { params: { path: trackPath } });

      cache.set(trackPath, response.data);

      if (currentToken === requestToken) {
        activeLyrics.value = response.data;
      }

      return response.data;
    } finally {
      if (currentToken === requestToken) {
        loading.value = false;
      }
    }
  }

  async function refreshLyrics(trackPath: string): Promise<LyricsResponse> {
    cache.delete(trackPath);
    return loadLyrics(trackPath, { force: true });
  }

  return {
    activePath,
    activeLyrics,
    loading,
    clear,
    loadLyrics,
    refreshLyrics,
  };
});
