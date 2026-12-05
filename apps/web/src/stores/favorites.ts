/**
 * Стор избранных треков.
 * Хранит список путей избранных треков и синхронизирует добавление/удаление с сервером.
 */

import { computed, ref } from 'vue';
import { defineStore } from 'pinia';
import type { AddFavoriteRequest, FavoriteTracksResponse, FolderTrack, RemoveFavoriteRequest } from '@shumi/shared';
import { api } from 'boot/axios';
import { useCollectionsStore } from 'src/stores/collections';

const FAVORITES_SYSTEM_KEY = 'favorites';

export const useFavoritesStore = defineStore('favorites', () => {
  const paths = ref<string[]>([]);

  const pathSet = computed(() => new Set(paths.value));

  async function syncFavoritesCollectionCount(): Promise<void> {
    const collections = useCollectionsStore();
    const updated = collections.setSystemCollectionTrackCount(FAVORITES_SYSTEM_KEY, paths.value.length);

    if (!updated) {
      await collections.load();
    }
  }

  async function load(): Promise<void> {
    const response = await api.get<FavoriteTracksResponse>('/favorites');
    paths.value = response.data.paths;
    await syncFavoritesCollectionCount();
  }

  function isFavorite(trackPath: string | null | undefined): boolean {
    return typeof trackPath === 'string' && pathSet.value.has(trackPath);
  }

  async function add(track: FolderTrack): Promise<void> {
    await api.post('/favorites', {
      track,
    } satisfies AddFavoriteRequest);

    if (!pathSet.value.has(track.path)) {
      paths.value = [track.path, ...paths.value];
      await syncFavoritesCollectionCount();
    }
  }

  async function remove(trackPath: string): Promise<void> {
    await api.delete('/favorites', {
      data: {
        path: trackPath,
      } satisfies RemoveFavoriteRequest,
    });

    paths.value = paths.value.filter((candidate) => candidate !== trackPath);
    await syncFavoritesCollectionCount();
  }

  async function toggle(track: FolderTrack): Promise<void> {
    if (isFavorite(track.path)) {
      await remove(track.path);
      return;
    }

    await add(track);
  }

  return {
    paths,
    load,
    isFavorite,
    add,
    remove,
    toggle,
  };
});
