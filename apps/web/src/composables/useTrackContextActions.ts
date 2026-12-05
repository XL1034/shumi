/**
 * Composable действий контекстного меню трека.
 * Предоставляет список действий (добавить, воспроизвести, добавить в коллекцию и др.)
 * в зависимости от контекста (папка / коллекция / очередь).
 */

import { toValue, type MaybeRefOrGetter } from 'vue';
import type { FolderTrack } from '@shumi/shared';
import { useTrackContextPlayback } from 'src/composables/useTrackContextPlayback';

export function useTrackContextActions(
  tracks: MaybeRefOrGetter<FolderTrack[]>,
  contextLabel: MaybeRefOrGetter<string>,
) {
  const {
    addToQueue,
    playAll,
    playFromIndex,
    playNext,
    revealTrack,
  } = useTrackContextPlayback();

  function getTracks(): FolderTrack[] {
    return toValue(tracks);
  }

  function getContextLabel(): string {
    return toValue(contextLabel);
  }

  async function playAllTracks(): Promise<void> {
    await playAll(getTracks(), getContextLabel());
  }

  async function playTrackAt(index: number): Promise<void> {
    await playFromIndex(getTracks(), index, getContextLabel());
  }

  function enqueueTrack(track: FolderTrack): void {
    addToQueue(track, getContextLabel());
  }

  async function revealTrackPath(track: FolderTrack): Promise<void> {
    await revealTrack(track.path);
  }

  return {
    playAllTracks,
    playTrackAt,
    playNext,
    enqueueTrack,
    revealTrackPath,
  };
}
