import { isAxiosError } from 'axios';
import { ref } from 'vue';
import { defineStore } from 'pinia';
import type { FolderTrack, UpdateTrackTagsRequest, UpdateTrackTagsResponse } from '@shumi/shared';
import { api } from 'boot/axios';
import { useFolderBrowserStore } from 'src/stores/folderBrowser';
import { usePlayerStore } from 'src/stores/player';

export type TrackTagsForm = Pick<UpdateTrackTagsRequest, 'title' | 'artist' | 'album' | 'genre' | 'year'>;

function formFromTrack(track: FolderTrack): TrackTagsForm {
  return {
    title: track.title,
    artist: track.artist,
    album: track.album,
    genre: track.genre,
    year: track.year,
  };
}

export const useTrackTagsStore = defineStore('trackTags', () => {
  const dialogOpen = ref(false);
  const selectedTrack = ref<FolderTrack | null>(null);
  const form = ref<TrackTagsForm>({
    title: '',
    artist: null,
    album: null,
    genre: null,
    year: null,
  });
  const accessState = ref<'checking' | 'writable' | 'readOnly' | 'unavailable'>('checking');
  let checkId = 0;
  const saving = ref(false);
  const updatedTrack = ref<FolderTrack | null>(null);
  const revision = ref(0);

  function canEditTrack(track: FolderTrack): boolean {
    if (track.path.includes('#') || (track.streamPath !== null && track.streamPath !== undefined)) {
      return false;
    }

    const normalizedPath = track.path.toLowerCase();
    return normalizedPath.endsWith('.mp3') || normalizedPath.endsWith('.flac');
  }

  async function open(track: FolderTrack): Promise<void> {
    const id = ++checkId;
    accessState.value = 'checking';
    selectedTrack.value = track;
    form.value = formFromTrack(track);
    dialogOpen.value = true;
    try {
      const { data } = await api.get<{ writable: boolean }>('/tracks/tags', { params: { path: track.path } });
      if (id === checkId) accessState.value = data.writable ? 'writable' : 'readOnly';
    } catch {
      if (id === checkId) accessState.value = 'unavailable';
    }
  }

  function close(): void {
    if (saving.value) {
      return;
    }

    ++checkId;
    dialogOpen.value = false;
    selectedTrack.value = null;
  }

  function applyUpdatedTrack(track: FolderTrack): void {
    const player = usePlayerStore();
    const folderBrowser = useFolderBrowserStore();

    player.updateTrack(track);
    folderBrowser.updateCachedTrack(track);
    updatedTrack.value = track;
    revision.value += 1;
  }

  async function save(): Promise<FolderTrack> {
    if (selectedTrack.value === null) {
      throw new Error('No track selected');
    }

    saving.value = true;

    try {
      const response = await api.patch<UpdateTrackTagsResponse>('/tracks/tags', {
        path: selectedTrack.value.path,
        title: form.value.title,
        artist: form.value.artist,
        album: form.value.album,
        genre: form.value.genre,
        year: form.value.year,
      } satisfies UpdateTrackTagsRequest);

      applyUpdatedTrack(response.data.track);
      dialogOpen.value = false;
      selectedTrack.value = null;
      return response.data.track;
    } catch (error) {
      if (isAxiosError(error)) {
        if (error.response?.data?.error === 'Track is read-only') accessState.value = 'readOnly';
        else if ([403, 404].includes(error.response?.status ?? 0)) accessState.value = 'unavailable';
      }
      throw error;
    } finally {
      saving.value = false;
    }
  }

  return {
    dialogOpen,
    selectedTrack,
    form,
    saving,
    updatedTrack,
    revision,
    accessState,
    canEditTrack,
    open,
    close,
    save,
  };
});
