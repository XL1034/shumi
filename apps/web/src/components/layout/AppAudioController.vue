<template>
  <audio
    ref="audioElement"
    preload="metadata"
    @timeupdate="handleTimeUpdate"
    @loadedmetadata="handleLoadedMetadata"
    @durationchange="handleBufferedProgress"
    @progress="handleBufferedProgress"
    @seeking="resetListeningSample"
    @emptied="player.setBufferedRanges([])"
    @ended="player.next"
    @play="handlePlay"
    @pause="handlePause"
  />
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type { FolderTrack } from '@shumi/shared';
import { api } from 'boot/axios';
import { useAppSettingsStore } from 'src/stores/appSettings';
import { usePlayerStore } from 'src/stores/player';
import { artworkUrl } from 'src/utils/media';
import { readBufferedTimeRanges } from 'src/utils/audioBuffer';
import { registerVisualisationAudio, startVisualisation } from 'src/utils/playerVisualisation';

const emit = defineEmits<{
  'recent-history-updated': [personalScore: number, celebrationStrength: number];
}>();

const appSettings = useAppSettingsStore();
const player = usePlayerStore();
const audioElement = ref<HTMLAudioElement | null>(null);
const savePlaybackHandle = ref<number | null>(null);
const queueSessionSignature = computed(() => player.queue.map((track: FolderTrack) => track.path).join('\n'));
const mediaSessionActions: MediaSessionAction[] = ['play', 'pause', 'previoustrack', 'nexttrack'];
const MAX_QUALIFYING_LISTEN_SECONDS = 4 * 60;
let listenedSeconds = 0;
let historyRecorded = false;
let lastMediaTime: number | null = null;
let lastSampledAt: number | null = null;

function formatPlaybackTime(value: number): string {
  if (!Number.isFinite(value) || value <= 0) {
    return '0:00';
  }

  const totalSeconds = Math.floor(value);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

const documentTitle = computed(() => {
  const track = player.currentTrack;

  if (track === null) {
    return 'Shumi';
  }

  const nextTitle = appSettings.playbackTitleTemplate
    .replaceAll('{track}', track.title || 'Unknown track')
    .replaceAll('{artist}', track.artist || 'Unknown artist')
    .replaceAll('{album}', track.album || '')
    .replaceAll('{genre}', track.genre || '')
    .replaceAll('{year}', track.year?.toString() || '')
    .replaceAll('{time}', formatPlaybackTime(player.currentTime))
    .replaceAll('{remaining}', formatPlaybackTime(Math.max(player.duration - player.currentTime, 0)))
    .trim();

  return nextTitle.length > 0 ? `${nextTitle} ${appSettings.playbackTitleTemplateSuffix}` : 'Shumi';
});

function schedulePlaybackSave(delay = 300): void {
  if (savePlaybackHandle.value !== null) {
    window.clearTimeout(savePlaybackHandle.value);
  }

  savePlaybackHandle.value = window.setTimeout(() => {
    void persistPlaybackSession();
  }, delay);
}

async function loadPlaybackSession(): Promise<void> {
  const response = await api.get('/player/session');
  player.restoreSession(response.data);
  applyAudioVolumeState();
}

async function persistPlaybackSession(): Promise<void> {
  try {
    await api.put('/player/session', player.getSessionState());
  } catch (error) {
    console.error(error);
  }
}

function applyAudioVolumeState(): void {
  const audio = audioElement.value;

  if (audio === null) {
    return;
  }

  audio.volume = player.volume ?? 1;
  audio.muted = player.isMuted ?? false;
}

function getTrackStartOffset(track: FolderTrack | null): number {
  if (track === null) {
    return 0;
  }

  return Math.max(track.startOffsetSeconds ?? 0, 0);
}

function getTrackEndOffset(track: FolderTrack | null, audioDuration: number): number | null {
  if (track?.endOffsetSeconds !== null && track?.endOffsetSeconds !== undefined && Number.isFinite(track.endOffsetSeconds)) {
    return Math.max(track.endOffsetSeconds, getTrackStartOffset(track));
  }

  if (Number.isFinite(audioDuration) && audioDuration > 0) {
    return Math.max(audioDuration, getTrackStartOffset(track));
  }

  return null;
}

function getRelativeProgress(audio: HTMLAudioElement): { currentTime: number; duration: number } {
  const startOffset = getTrackStartOffset(player.currentTrack);
  const endOffset = getTrackEndOffset(player.currentTrack, audio.duration);
  const absoluteCurrentTime = Number.isFinite(audio.currentTime) ? audio.currentTime : 0;
  const currentTime = Math.max(absoluteCurrentTime - startOffset, 0);
  const duration = endOffset !== null ? Math.max(endOffset - startOffset, 0) : 0;

  return { currentTime, duration };
}

function getAbsoluteSeekTime(relativeCurrentTime: number): number {
  return getTrackStartOffset(player.currentTrack) + Math.max(relativeCurrentTime, 0);
}

function handleTimeUpdate(event: Event): void {
  const target = event.target as HTMLAudioElement;
  const progress = getRelativeProgress(target);
  collectListeningProgress(target, progress.currentTime, progress.duration);
  player.setProgress(progress.currentTime, progress.duration);

  const endOffset = getTrackEndOffset(player.currentTrack, target.duration);

  if (endOffset !== null && target.currentTime >= endOffset - 0.05) {
    player.next();
  }
}

function resetListeningSample(): void {
  lastMediaTime = null;
  lastSampledAt = null;
}

function resetListeningProgress(): void {
  listenedSeconds = 0;
  historyRecorded = false;
  resetListeningSample();
}

function handlePlay(): void {
  resetListeningSample();
  player.setPlayingState(true);
  startVisualisation();
}

function handlePause(): void {
  resetListeningSample();
  player.setPlayingState(false);
}

function collectListeningProgress(audio: HTMLAudioElement, currentTime: number, duration: number): void {
  const sampledAt = performance.now();

  if (!audio.paused && lastMediaTime !== null && lastSampledAt !== null) {
    const mediaDelta = currentTime - lastMediaTime;
    const wallDelta = (sampledAt - lastSampledAt) / 1000;
    const largestNaturalDelta = wallDelta * Math.max(audio.playbackRate, 0) + 0.75;

    if (mediaDelta > 0 && mediaDelta <= largestNaturalDelta) {
      listenedSeconds += mediaDelta;
    }
  }

  lastMediaTime = currentTime;
  lastSampledAt = sampledAt;

  const threshold = Math.min(duration * 0.5, MAX_QUALIFYING_LISTEN_SECONDS);
  if (!historyRecorded && threshold > 0 && listenedSeconds >= threshold) {
    void recordQualifiedListen();
  }
}

async function recordQualifiedListen(): Promise<void> {
  const track = player.currentTrack;
  const playbackRequestId = player.playbackRequestId;

  if (track === null || historyRecorded) {
    return;
  }

  historyRecorded = true;
  try {
    const response = await api.post<{ ok: boolean; personalScore: number; celebrationStrength: number }>('/history', {
      track,
      contextLabel: player.contextLabel,
    });
    emit('recent-history-updated', response.data.personalScore, player.playbackRequestId === playbackRequestId ? response.data.celebrationStrength : 0);
  } catch (error) {
    if (player.playbackRequestId === playbackRequestId) {
      historyRecorded = false;
    }
    console.error(error);
  }
}

function handleLoadedMetadata(event: Event): void {
  const target = event.target as HTMLAudioElement;
  const absoluteSeekTime = getAbsoluteSeekTime(player.currentTime);

  if (Math.abs(target.currentTime - absoluteSeekTime) > 0.25) {
    target.currentTime = absoluteSeekTime;
  }

  const progress = getRelativeProgress(target);
  player.setProgress(progress.currentTime, progress.duration);
  updateBufferedRanges(target);
  updateMediaSessionPositionState();
}

function updateBufferedRanges(audio: HTMLAudioElement): void {
  const startOffset = getTrackStartOffset(player.currentTrack);
  const endOffset = getTrackEndOffset(player.currentTrack, audio.duration);
  const duration = endOffset !== null ? endOffset : startOffset;
  player.setBufferedRanges(readBufferedTimeRanges(audio.buffered, duration, startOffset, duration));
}

function handleBufferedProgress(event: Event): void {
  updateBufferedRanges(event.target as HTMLAudioElement);
}

function getMediaSession(): MediaSession | null {
  if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) {
    return null;
  }

  return navigator.mediaSession;
}

function setMediaSessionActionHandler(action: MediaSessionAction, handler: MediaSessionActionHandler | null): void {
  const mediaSession = getMediaSession();

  if (mediaSession === null) {
    return;
  }

  try {
    mediaSession.setActionHandler(action, handler);
  } catch (error) {
    console.warn(`Media Session action is not supported: ${action}`, error);
  }
}

function registerMediaSessionActionHandlers(): void {
  setMediaSessionActionHandler('play', () => player.play());
  setMediaSessionActionHandler('pause', () => player.pause());
  setMediaSessionActionHandler('previoustrack', () => player.previous());
  setMediaSessionActionHandler('nexttrack', () => player.next());
}

function clearMediaSessionActionHandlers(): void {
  mediaSessionActions.forEach((action) => {
    setMediaSessionActionHandler(action, null);
  });
}

function updateMediaSessionMetadata(): void {
  const mediaSession = getMediaSession();

  if (mediaSession === null) {
    return;
  }

  const track = player.currentTrack;

  if (track === null) {
    mediaSession.metadata = null;
    return;
  }

  mediaSession.metadata = new MediaMetadata({
    title: track.title || 'Unknown track',
    artist: track.artist || player.contextLabel || 'Unknown artist',
    album: track.album || '',
    artwork: [
      {
        src: artworkUrl(track.artworkPath ?? track.path),
      },
    ],
  });
}

function updateMediaSessionPlaybackState(): void {
  const mediaSession = getMediaSession();

  if (mediaSession === null) {
    return;
  }

  mediaSession.playbackState = player.currentTrack === null ? 'none' : player.isPlaying ? 'playing' : 'paused';
}

function updateMediaSessionPositionState(): void {
  const mediaSession = getMediaSession();

  if (mediaSession === null || typeof mediaSession.setPositionState !== 'function') {
    return;
  }

  const duration = player.duration;

  if (!Number.isFinite(duration) || duration <= 0) {
    return;
  }

  const audio = audioElement.value;
  const playbackRate = audio?.playbackRate ?? 1;
  const position = Math.max(0, Math.min(player.currentTime, duration));

  try {
    mediaSession.setPositionState({
      duration,
      playbackRate,
      position,
    });
  } catch (error) {
    console.warn('Media Session position state could not be updated', error);
  }
}

watch(
  () => player.playbackRequestId,
  async () => {
    const audio = audioElement.value;
    resetListeningProgress();

    if (audio === null) {
      return;
    }

    if (player.audioSrc === null) {
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
      return;
    }

    audio.src = player.audioSrc;
    await nextTick();

    const absoluteSeekTime = getAbsoluteSeekTime(player.currentTime);

    if (absoluteSeekTime > 0) {
      audio.currentTime = absoluteSeekTime;
    }

    applyAudioVolumeState();

    if (player.isPlaying) {
      try {
        await audio.play();
      } catch (error) {
        console.error(error);
      }
    }
  },
);

watch(
  () => player.isPlaying,
  async (isPlaying) => {
    const audio = audioElement.value;

    if (audio === null || player.currentTrack === null) {
      return;
    }

    if (isPlaying) {
      try {
        await audio.play();
      } catch (error) {
        console.error(error);
      }
      return;
    }

    audio.pause();
  },
);

watch(
  () => player.currentTime,
  (currentTime) => {
    const audio = audioElement.value;

    if (audio === null) {
      return;
    }

    const absoluteSeekTime = getAbsoluteSeekTime(currentTime);

    if (Math.abs(audio.currentTime - absoluteSeekTime) > 1.5) {
      audio.currentTime = absoluteSeekTime;
    }

    updateMediaSessionPositionState();
  },
);

watch(
  () => player.currentTrack,
  () => {
    updateMediaSessionMetadata();
    updateMediaSessionPlaybackState();
    updateMediaSessionPositionState();
  },
  { immediate: true },
);

watch(
  () => player.isPlaying,
  () => {
    updateMediaSessionPlaybackState();
  },
  { immediate: true },
);

watch(
  () => player.duration,
  () => {
    updateMediaSessionPositionState();
  },
);

watch(
  () => ({ volume: player.volume, isMuted: player.isMuted }),
  () => {
    applyAudioVolumeState();
  },
  { immediate: true },
);

watch(
  () => [
    queueSessionSignature.value,
    player.currentIndex,
    player.duration,
    player.contextLabel,
    player.isQueueDirty,
    player.isPlaying,
    player.volume,
    player.isMuted,
  ],
  () => {
    schedulePlaybackSave();
  },
);

watch(
  () => Math.floor(player.currentTime / 15),
  () => {
    if (player.currentTrack === null || !player.isPlaying) {
      return;
    }

    schedulePlaybackSave(1000);
  },
);

watch(
  documentTitle,
  (value) => {
    if (typeof document !== 'undefined') {
      document.title = value;
    }
  },
  { immediate: true },
);

onMounted(async () => {
  registerVisualisationAudio(audioElement.value);
  registerMediaSessionActionHandlers();
  applyAudioVolumeState();
  await loadPlaybackSession();
});

onBeforeUnmount(() => {
  registerVisualisationAudio(null);
  if (savePlaybackHandle.value !== null) {
    window.clearTimeout(savePlaybackHandle.value);
  }

  clearMediaSessionActionHandlers();
});
</script>
