/**
 * Composable действий воспроизведения из контекстного меню.
 * Предоставляет функции play/enqueue/playNext для треков и папок.
 */

import type { FolderTrack } from '@shumi/shared';
import { useRouter } from 'vue-router';
import { useFolderBrowserStore } from 'src/stores/folderBrowser';
import { usePlayerStore } from 'src/stores/player';
import { useQueueReplacementStore } from 'src/stores/queueReplacement';

interface PlayAllOptions {
  alternativeTracks?: FolderTrack[];
}

export function useTrackContextPlayback() {
  const router = useRouter();
  const folderBrowser = useFolderBrowserStore();
  const player = usePlayerStore();
  const queueReplacement = useQueueReplacementStore();

  async function playAll(
    tracks: FolderTrack[],
    contextLabel: string,
    startIndex = 0,
    options: PlayAllOptions = {},
  ): Promise<void> {
    if (tracks.length === 0) {
      return;
    }

    if (player.isQueueDirty && player.queue.length > 0) {
      const choice = await queueReplacement.requestChoice();
      const alternativeTracks = options.alternativeTracks ?? tracks;

      if (choice === 'cancel') {
        return;
      }

      if (choice === 'play-next') {
        player.playNextTracks(alternativeTracks);
        return;
      }

      if (choice === 'add-queue') {
        player.enqueueTracks(alternativeTracks, contextLabel);
        return;
      }
    }

    player.replaceQueue([...tracks], startIndex, contextLabel);
  }

  async function playFromIndex(tracks: FolderTrack[], index: number, contextLabel: string): Promise<void> {
    const track = tracks[index];

    if (track === undefined) {
      return;
    }

    await playAll(tracks, contextLabel, index, { alternativeTracks: [track] });
  }

  function playNext(track: FolderTrack): void {
    player.playNextTracks([track]);
  }

  function addToQueue(track: FolderTrack, contextLabel: string): void {
    player.enqueueTracks([track], contextLabel);
  }

  async function revealTrack(trackPath: string): Promise<void> {
    await router.push('/');
    await folderBrowser.revealTrackInBrowser(trackPath);
  }

  return {
    addToQueue,
    playAll,
    playFromIndex,
    playNext,
    revealTrack,
  };
}
