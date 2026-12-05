/**
 * Стор плеера: очередь треков и управление воспроизведением.
 * Объединяет в себе состояние очереди (queue, currentIndex) и воспроизведения
 * (isPlaying, volume, repeatMode) — они тесно связаны и не разделимы без circular imports.
 */

import { computed, ref } from 'vue';
import { defineStore } from 'pinia';
import type { FolderTrack, PlaybackSessionState, RepeatMode } from '@shumi/shared';
import type { BufferedTimeRange } from 'src/utils/audioBuffer';

export const usePlayerStore = defineStore('player', () => {
  const queue = ref<FolderTrack[]>([]);
  const queueBeforeShuffle = ref<FolderTrack[] | null>(null);
  const currentIndex = ref(-1);
  const isPlaying = ref(false);
  const currentTime = ref(0);
  const duration = ref(0);
  const contextLabel = ref<string>('');
  const playbackRequestId = ref(0);
  const isShuffleEnabled = ref(false);
  const isQueueDirty = ref(false);
  const repeatMode = ref<RepeatMode>('off');
  const volume = ref(1);
  const isMuted = ref(false);
  const bufferedRanges = ref<BufferedTimeRange[]>([]);

  const currentTrack = computed<FolderTrack | null>(() => {
    if (currentIndex.value < 0 || currentIndex.value >= queue.value.length) {
      return null;
    }

    return queue.value[currentIndex.value] ?? null;
  });

  const upNext = computed(() => (currentIndex.value >= 0 ? queue.value.slice(currentIndex.value + 1) : []));

  const audioSrc = computed(() => {
    if (currentTrack.value === null) {
      return null;
    }

    return `/api/stream/file?path=${encodeURIComponent(currentTrack.value.streamPath ?? currentTrack.value.path)}`;
  });

  function normalizeInsertIndex(index: number): number {
    return Math.max(0, Math.min(index, queue.value.length));
  }

  function findTrackIndex(tracks: FolderTrack[], targetTrack: FolderTrack | null): number {
    if (targetTrack === null) {
      return -1;
    }

    const sameReferenceIndex = tracks.findIndex((track) => track === targetTrack);

    if (sameReferenceIndex >= 0) {
      return sameReferenceIndex;
    }

    return tracks.findIndex((track) => track.path === targetTrack.path);
  }

  /** Тасует очередь начиная с startIndex, не трогая уже сыгранные треки. */
  function shuffleQueueRange(startIndex: number): void {
    if (startIndex < 0 || startIndex >= queue.value.length - 1) {
      return;
    }

    const preservedQueue = queue.value.slice(0, startIndex);
    const remainingQueue = [...queue.value.slice(startIndex)];
    const originalRemainingQueue = [...remainingQueue];

    // Алгоритм Фишера-Йетса: равномерное случайное перемешивание за O(n)
    for (let index = remainingQueue.length - 1; index > 0; index -= 1) {
      const randomIndex = Math.floor(Math.random() * (index + 1));
      [remainingQueue[index], remainingQueue[randomIndex]] = [remainingQueue[randomIndex]!, remainingQueue[index]!];
    }

    // Если порядок не изменился (редкий случай с 1/n! вероятностью) — сдвигаем вручную
    const orderUnchanged = remainingQueue.every((track, index) => track === originalRemainingQueue[index]);

    if (orderUnchanged && remainingQueue.length > 1) {
      remainingQueue.push(remainingQueue.shift()!);
    }

    queue.value = [...preservedQueue, ...remainingQueue];
  }

  function reshuffleUpcomingQueue(): void {
    if (!isShuffleEnabled.value) {
      return;
    }

    const startIndex = currentIndex.value >= 0 ? currentIndex.value + 1 : 0;
    shuffleQueueRange(startIndex);
  }

  function replaceQueue(nextQueue: FolderTrack[], startIndex = 0, nextContextLabel = ''): void {
    queue.value = nextQueue;
    queueBeforeShuffle.value = isShuffleEnabled.value ? [...nextQueue] : null;
    currentIndex.value = nextQueue.length > 0 ? Math.min(startIndex, nextQueue.length - 1) : -1;
    contextLabel.value = nextContextLabel;
    isQueueDirty.value = false;
    currentTime.value = 0;
    duration.value = 0;
    bufferedRanges.value = [];
    isPlaying.value = nextQueue.length > 0;
    reshuffleUpcomingQueue();
    playbackRequestId.value += 1;
  }

  function playTrack(track: FolderTrack, nextContextLabel = ''): void {
    replaceQueue([track], 0, nextContextLabel);
  }

  function enqueueTracks(nextTracks: FolderTrack[], nextContextLabel = contextLabel.value): void {
    if (nextTracks.length === 0) {
      return;
    }

    const shouldStartPlayback = queue.value.length === 0;

    if (isShuffleEnabled.value && queueBeforeShuffle.value !== null) {
      queueBeforeShuffle.value = [...queueBeforeShuffle.value, ...nextTracks];
    }

    queue.value = [...queue.value, ...nextTracks];
    contextLabel.value = nextContextLabel;
    isQueueDirty.value = true;
    reshuffleUpcomingQueue();

    if (shouldStartPlayback) {
      currentIndex.value = 0;
      currentTime.value = 0;
      duration.value = 0;
      bufferedRanges.value = [];
      isPlaying.value = true;
      playbackRequestId.value += 1;
    }
  }

  function insertQueueTracks(nextTracks: FolderTrack[], insertIndex: number, nextContextLabel = contextLabel.value): void {
    if (nextTracks.length === 0) {
      return;
    }

    const normalizedInsertIndex = normalizeInsertIndex(insertIndex);
    const shouldStartPlayback = queue.value.length === 0;
    const targetTrack = normalizedInsertIndex < queue.value.length ? queue.value[normalizedInsertIndex] ?? null : null;

    if (isShuffleEnabled.value && queueBeforeShuffle.value !== null) {
      const nextBaseQueue = [...queueBeforeShuffle.value];
      const baseTargetIndex = targetTrack === null ? -1 : findTrackIndex(nextBaseQueue, targetTrack);
      const baseInsertIndex = baseTargetIndex >= 0 ? baseTargetIndex : nextBaseQueue.length;

      nextBaseQueue.splice(baseInsertIndex, 0, ...nextTracks);
      queueBeforeShuffle.value = nextBaseQueue;
    }

    const nextQueue = [...queue.value];
    nextQueue.splice(normalizedInsertIndex, 0, ...nextTracks);
    queue.value = nextQueue;
    contextLabel.value = nextContextLabel;
    isQueueDirty.value = true;

    if (shouldStartPlayback) {
      currentIndex.value = 0;
      currentTime.value = 0;
      duration.value = 0;
      bufferedRanges.value = [];
      isPlaying.value = true;
      playbackRequestId.value += 1;
      return;
    }

    if (normalizedInsertIndex <= currentIndex.value) {
      currentIndex.value += nextTracks.length;
    }
  }

  function playNextTracks(nextTracks: FolderTrack[]): void {
    if (nextTracks.length === 0) {
      return;
    }

    if (queue.value.length === 0 || currentIndex.value < 0) {
      replaceQueue(nextTracks, 0, contextLabel.value);
      isQueueDirty.value = true;
      return;
    }

    const insertIndex = normalizeInsertIndex(currentIndex.value + 1);
    const currentTrackEntry = currentTrack.value;

    if (isShuffleEnabled.value && queueBeforeShuffle.value !== null) {
      const baseIndex = findTrackIndex(queueBeforeShuffle.value, currentTrackEntry);
      const nextBaseIndex = baseIndex >= 0 ? baseIndex + 1 : queueBeforeShuffle.value.length;

      queueBeforeShuffle.value = [
        ...queueBeforeShuffle.value.slice(0, nextBaseIndex),
        ...nextTracks,
        ...queueBeforeShuffle.value.slice(nextBaseIndex),
      ];
    }

    queue.value = [
      ...queue.value.slice(0, insertIndex),
      ...nextTracks,
      ...queue.value.slice(insertIndex),
    ];
    isQueueDirty.value = true;
  }

  function playFromQueue(index: number): void {
    if (index < 0 || index >= queue.value.length) {
      return;
    }

    currentIndex.value = index;
    currentTime.value = 0;
    duration.value = 0;
    bufferedRanges.value = [];
    isPlaying.value = true;
    playbackRequestId.value += 1;
  }

  function play(): void {
    if (currentTrack.value !== null) {
      isPlaying.value = true;
    }
  }

  function pause(): void {
    isPlaying.value = false;
  }

  function togglePlayback(): void {
    if (isPlaying.value) {
      pause();
      return;
    }

    play();
  }

  function next(): void {
    if (repeatMode.value === 'one' && currentTrack.value !== null) {
      currentTime.value = 0;
      duration.value = 0;
      bufferedRanges.value = [];
      isPlaying.value = true;
      playbackRequestId.value += 1;
      return;
    }

    if (currentIndex.value + 1 >= queue.value.length) {
      if (repeatMode.value === 'all' && queue.value.length > 0) {
        currentIndex.value = 0;
        currentTime.value = 0;
        duration.value = 0;
        bufferedRanges.value = [];
        isPlaying.value = true;
        playbackRequestId.value += 1;
        return;
      }

      isPlaying.value = false;
      return;
    }

    playFromQueue(currentIndex.value + 1);
  }

  function previous(): void {
    if (currentTime.value > 3) {
      currentTime.value = 0;
      playbackRequestId.value += 1;
      return;
    }

    if (currentIndex.value <= 0) {
      if (repeatMode.value === 'all' && queue.value.length > 0) {
        playFromQueue(queue.value.length - 1);
      }

      return;
    }

    playFromQueue(currentIndex.value - 1);
  }

  function setProgress(nextCurrentTime: number, nextDuration: number): void {
    currentTime.value = nextCurrentTime;
    duration.value = nextDuration;
  }

  function setBufferedRanges(nextRanges: BufferedTimeRange[]): void {
    bufferedRanges.value = nextRanges;
  }

  function seek(nextCurrentTime: number): void {
    currentTime.value = nextCurrentTime;
  }

  function setPlayingState(nextState: boolean): void {
    isPlaying.value = nextState;
  }

  function setVolumeState(nextVolume: number, nextMuted: boolean): void {
    volume.value = Math.max(0, Math.min(1, nextVolume));
    isMuted.value = nextMuted;
  }

  function toggleShuffle(): void {
    isShuffleEnabled.value = !isShuffleEnabled.value;

    if (isShuffleEnabled.value) {
      queueBeforeShuffle.value = [...queue.value];
      reshuffleUpcomingQueue();
      return;
    }

    const currentTrackEntry = currentTrack.value;
    const restoredQueue = queueBeforeShuffle.value;

    if (restoredQueue !== null) {
      queue.value = restoredQueue;
      currentIndex.value = findTrackIndex(restoredQueue, currentTrackEntry);
    }

    queueBeforeShuffle.value = null;
  }

  function cycleRepeatMode(): void {
    repeatMode.value = repeatMode.value === 'off' ? 'all' : repeatMode.value === 'all' ? 'one' : 'off';
  }

  function clearQueue(): void {
    queue.value = [];
    queueBeforeShuffle.value = null;
    currentIndex.value = -1;
    currentTime.value = 0;
    duration.value = 0;
    bufferedRanges.value = [];
    contextLabel.value = '';
    isQueueDirty.value = false;
    isPlaying.value = false;
    playbackRequestId.value += 1;
  }

  function removeFromQueue(index: number): void {
    if (index < 0 || index >= queue.value.length) {
      return;
    }

    const trackToRemove = queue.value[index] ?? null;

    if (isShuffleEnabled.value && queueBeforeShuffle.value !== null && trackToRemove !== null) {
      const removeIndex = findTrackIndex(queueBeforeShuffle.value, trackToRemove);

      if (removeIndex >= 0) {
        queueBeforeShuffle.value = queueBeforeShuffle.value.filter((_, queueIndex) => queueIndex !== removeIndex);
      }
    }

    queue.value = queue.value.filter((_, queueIndex) => queueIndex !== index);

    if (queue.value.length === 0) {
      currentIndex.value = -1;
      currentTime.value = 0;
      duration.value = 0;
      bufferedRanges.value = [];
      contextLabel.value = '';
      isQueueDirty.value = false;
      isPlaying.value = false;
      playbackRequestId.value += 1;
      return;
    }

    isQueueDirty.value = true;

    if (index < currentIndex.value) {
      currentIndex.value -= 1;
      return;
    }

    if (index === currentIndex.value) {
      if (currentIndex.value >= queue.value.length) {
        currentIndex.value = queue.value.length - 1;
      }

      currentTime.value = 0;
      duration.value = 0;
      bufferedRanges.value = [];
      isPlaying.value = currentIndex.value >= 0;
      playbackRequestId.value += 1;
    }
  }

  function moveQueueItemToIndex(fromIndex: number, insertIndex: number): void {
    if (
      fromIndex < 0 ||
      fromIndex >= queue.value.length ||
      insertIndex < 0 ||
      insertIndex > queue.value.length
    ) {
      return;
    }

    const normalizedInsertIndex = normalizeInsertIndex(insertIndex);
    const adjustedInsertIndex = normalizedInsertIndex > fromIndex ? normalizedInsertIndex - 1 : normalizedInsertIndex;

    if (adjustedInsertIndex === fromIndex) {
      return;
    }

    const nextQueue = [...queue.value];
    const targetTrack = normalizedInsertIndex < queue.value.length ? queue.value[normalizedInsertIndex] ?? null : null;
    const [movedTrack] = nextQueue.splice(fromIndex, 1);

    if (movedTrack === undefined) {
      return;
    }

    nextQueue.splice(adjustedInsertIndex, 0, movedTrack);
    queue.value = nextQueue;
    isQueueDirty.value = true;

    if (isShuffleEnabled.value && queueBeforeShuffle.value !== null) {
      const nextBaseQueue = [...queueBeforeShuffle.value];
      const baseFromIndex = findTrackIndex(nextBaseQueue, movedTrack);

      if (baseFromIndex >= 0) {
        const [baseMovedTrack] = nextBaseQueue.splice(baseFromIndex, 1);

        if (baseMovedTrack !== undefined) {
          const baseTargetIndex = findTrackIndex(nextBaseQueue, targetTrack);
          const baseInsertIndex = baseTargetIndex >= 0 ? baseTargetIndex : nextBaseQueue.length;
          nextBaseQueue.splice(baseInsertIndex, 0, baseMovedTrack);
          queueBeforeShuffle.value = nextBaseQueue;
        }
      }
    }

    if (currentIndex.value === fromIndex) {
      currentIndex.value = adjustedInsertIndex;
      return;
    }

    if (fromIndex < currentIndex.value && adjustedInsertIndex >= currentIndex.value) {
      currentIndex.value -= 1;
      return;
    }

    if (fromIndex > currentIndex.value && adjustedInsertIndex <= currentIndex.value) {
      currentIndex.value += 1;
    }
  }

  function moveQueueItem(fromIndex: number, toIndex: number): void {
    const insertIndex = fromIndex < toIndex ? toIndex + 1 : toIndex;
    moveQueueItemToIndex(fromIndex, insertIndex);
  }

  function moveQueueItemNext(index: number): void {
    if (
      index < 0 ||
      index >= queue.value.length ||
      currentIndex.value < 0 ||
      currentIndex.value >= queue.value.length ||
      index === currentIndex.value
    ) {
      return;
    }

    const targetIndex = currentIndex.value + 1;

    if (index === targetIndex) {
      return;
    }

    const adjustedTargetIndex = index < targetIndex ? targetIndex - 1 : targetIndex;
    moveQueueItem(index, adjustedTargetIndex);
  }

  function updateTrack(updatedTrack: FolderTrack): void {
    let changed = false;
    queue.value = queue.value.map((track) => {
      if (track.path !== updatedTrack.path) {
        return track;
      }

      changed = true;
      return {
        ...track,
        ...updatedTrack,
      };
    });

    if (queueBeforeShuffle.value !== null) {
      queueBeforeShuffle.value = queueBeforeShuffle.value.map((track) => (
        track.path === updatedTrack.path ? { ...track, ...updatedTrack } : track
      ));
    }

    if (changed) {
      isQueueDirty.value = true;
    }
  }

  function getSessionState(): PlaybackSessionState {
    return {
      queue: queue.value,
      currentIndex: currentIndex.value,
      currentTime: currentTime.value,
      duration: duration.value,
      contextLabel: contextLabel.value,
      isPlaying: false,
      isShuffleEnabled: isShuffleEnabled.value,
      isQueueDirty: isQueueDirty.value,
      repeatMode: repeatMode.value,
      volume: volume.value,
      isMuted: isMuted.value,
    };
  }

  function restoreSession(state: PlaybackSessionState): void {
    queue.value = state.queue;
    queueBeforeShuffle.value = state.isShuffleEnabled ? [...state.queue] : null;
    currentIndex.value = state.currentIndex;
    currentTime.value = state.currentTime;
    duration.value = state.duration;
    bufferedRanges.value = [];
    contextLabel.value = state.contextLabel;
    isPlaying.value = false;
    isShuffleEnabled.value = state.isShuffleEnabled ?? false;
    isQueueDirty.value = state.isQueueDirty ?? false;
    repeatMode.value = state.repeatMode ?? 'off';
    volume.value = state.volume;
    isMuted.value = state.isMuted;

    if (state.queue.length > 0 && state.currentIndex >= 0 && state.currentIndex < state.queue.length) {
      playbackRequestId.value += 1;
    }
  }

  return {
    audioSrc,
    bufferedRanges,
    contextLabel,
    currentIndex,
    currentTime,
    currentTrack,
    clearQueue,
    duration,
    isPlaying,
    isShuffleEnabled,
    isQueueDirty,
    isMuted,
    playbackRequestId,
    queue,
    upNext,
    volume,
    getSessionState,
    next,
    pause,
    play,
    playNextTracks,
    playFromQueue,
    playTrack,
    previous,
    repeatMode,
    removeFromQueue,
    moveQueueItem,
    moveQueueItemToIndex,
    moveQueueItemNext,
    updateTrack,
    replaceQueue,
    enqueueTracks,
    insertQueueTracks,
    seek,
    setPlayingState,
    setBufferedRanges,
    setProgress,
    setVolumeState,
    cycleRepeatMode,
    toggleShuffle,
    togglePlayback,
    restoreSession,
  };
});
