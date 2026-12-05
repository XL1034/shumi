import { ref, shallowRef } from 'vue';
import { defineStore } from 'pinia';
import type { CollectionDetails, FolderTrack } from '@shumi/shared';

export const useMediaDialogsStore = defineStore('mediaDialogs', () => {
  const tracks = shallowRef<FolderTrack[]>([]);
  const collectionOpen = ref(false);
  const shareTrack = shallowRef<FolderTrack | null>(null);
  const shareCollection = shallowRef<CollectionDetails | null>(null);
  const shareFolder = shallowRef<{ path: string; name: string } | null>(null);
  const prompt = shallowRef<{
    title: string;
    value: string;
    save: (value: string) => Promise<unknown>;
  } | null>(null);
  const confirmation = shallowRef<{
    title: string;
    message: string;
    run: () => Promise<unknown>;
  } | null>(null);
  const revealQueueRequest = ref(0);

  function addToCollection(nextTracks: FolderTrack[]): void {
    tracks.value = [...nextTracks];
    collectionOpen.value = true;
  }

  return {
    tracks,
    collectionOpen,
    shareTrack,
    shareCollection,
    shareFolder,
    prompt,
    confirmation,
    revealQueueRequest,
    addToCollection,
  };
});
