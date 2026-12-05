/**
 * Стор коллекций (плейлистов).
 * Загружает, создаёт, редактирует коллекции и управляет избранным пользователя.
 */

import { computed, ref } from 'vue';
import { defineStore } from 'pinia';
import type {
  AddTracksToCollectionRequest,
  CollectionDetails,
  CollectionResponse,
  CollectionSummary,
  CollectionsResponse,
  CreateCollectionRequest,
  FolderTrack,
  RemoveCollectionRequest,
  RemoveTrackFromCollectionRequest,
  ReorderCollectionTrackRequest,
  UpdateCollectionRequest,
} from '@shumi/shared';
import { api } from 'boot/axios';

function toSummary(collection: CollectionDetails): CollectionSummary {
  return {
    id: collection.id,
    name: collection.name,
    trackCount: collection.trackCount,
    updatedAt: collection.updatedAt,
    systemKey: collection.systemKey,
  };
}

export const useCollectionsStore = defineStore('collections', () => {
  const items = ref<CollectionSummary[]>([]);
  const revision = ref(0);

  const ids = computed(() => items.value.map((collection) => collection.id));

  async function load(): Promise<void> {
    const response = await api.get<CollectionsResponse>('/collections');
    items.value = response.data.collections;
    revision.value += 1;
  }

  function upsertSummary(summary: CollectionSummary): void {
    const existingIndex = items.value.findIndex((collection) => collection.id === summary.id);

    if (existingIndex === -1) {
      items.value = [...items.value, summary];
      revision.value += 1;
      return;
    }

    items.value = items.value.map((collection, index) => (index === existingIndex ? summary : collection));
    revision.value += 1;
  }

  async function create(name: string, tracks: FolderTrack[]): Promise<CollectionDetails> {
    const response = await api.post<CollectionResponse>('/collections', {
      name,
      tracks,
    } satisfies CreateCollectionRequest);

    upsertSummary(toSummary(response.data.collection));
    return response.data.collection;
  }

  async function addTracks(
    collectionId: number,
    tracks: FolderTrack[],
    insertionIndex?: number,
  ): Promise<CollectionDetails> {
    const request: AddTracksToCollectionRequest = insertionIndex === undefined
      ? { collectionId, tracks }
      : { collectionId, tracks, insertionIndex };

    const response = await api.post<CollectionResponse>('/collections/tracks', {
      ...request,
    });

    upsertSummary(toSummary(response.data.collection));
    return response.data.collection;
  }

  async function rename(collectionId: number, name: string): Promise<CollectionDetails> {
    const response = await api.patch<CollectionResponse>('/collections', {
      id: collectionId,
      name,
    } satisfies UpdateCollectionRequest);

    upsertSummary(toSummary(response.data.collection));
    return response.data.collection;
  }

  async function remove(collectionId: number): Promise<void> {
    await api.delete('/collections', {
      data: {
        id: collectionId,
      } satisfies RemoveCollectionRequest,
    });

    items.value = items.value.filter((collection) => collection.id !== collectionId);
    revision.value += 1;
  }

  async function removeTrack(collectionId: number, path: string): Promise<CollectionDetails> {
    const response = await api.delete<CollectionResponse>('/collections/tracks', {
      data: {
        collectionId,
        path,
      } satisfies RemoveTrackFromCollectionRequest,
    });

    upsertSummary(toSummary(response.data.collection));
    return response.data.collection;
  }

  async function reorderTrack(
    collectionId: number,
    path: string,
    insertionIndex: number,
  ): Promise<CollectionDetails> {
    const response = await api.patch<CollectionResponse>('/collections/tracks/order', {
      collectionId,
      path,
      insertionIndex,
    } satisfies ReorderCollectionTrackRequest);

    upsertSummary(toSummary(response.data.collection));
    return response.data.collection;
  }

  function setSystemCollectionTrackCount(systemKey: string, trackCount: number): boolean {
    const existingIndex = items.value.findIndex((collection) => collection.systemKey === systemKey);

    if (existingIndex === -1) {
      return false;
    }

    items.value = items.value.map((collection, index) => (
      index === existingIndex
        ? { ...collection, trackCount, updatedAt: new Date().toISOString() }
        : collection
    ));
    revision.value += 1;
    return true;
  }

  return {
    items,
    ids,
    revision,
    load,
    create,
    addTracks,
    rename,
    remove,
    removeTrack,
    reorderTrack,
    setSystemCollectionTrackCount,
  };
});
