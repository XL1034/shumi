<template>
  <main class="public-share-page public-share-page--collection">
    <section v-if="share" class="public-collection-mobile">
      <header class="public-collection-hero">
        <div class="public-collection-hero__top">
          <div class="public-collection-hero__brand">
            <ShumiLogo size="small" />
            <div class="public-share-player__eyebrow">
              {{ eyebrowLabel }}
            </div>
          </div>
          <div class="public-collection-hero__count">
            {{ pageMessage }}
          </div>
        </div>

        <div class="public-collection-hero__art">
          <img
            v-if="activeTrack"
            :src="activeTrack.artworkUrl"
            alt=""
            :class="{ 'public-share-player__art-image--hidden': artworkErrors.has(activeTrack.index) }"
            @error="handleArtworkError(activeTrack.index)"
          >
          <div class="public-collection-hero__art-shade" />
          <div class="public-collection-hero__art-copy">
            <h1 class="public-collection-hero__title">
              {{ pageTitle }}
            </h1>
            <p class="public-collection-hero__expires">
              {{ t('share.publicExpiresAt', { value: expiresAtLabel }) }}
            </p>
          </div>
        </div>

        <div v-if="activeTrack" class="public-collection-now">
          <div class="public-collection-now__label">
            {{ t('share.publicNowPlaying') }}
          </div>
          <div class="public-collection-now__title">
            {{ activeTrack.track.title }}
          </div>
          <div class="public-collection-now__meta">
            {{ activeTrack.track.artist || t('common.unknownArtist') }}
          </div>
        </div>

        <div class="public-collection-actions">
          <button
            type="button"
            class="public-collection-actions__secondary"
            :aria-label="t('share.previousTrack')"
            @click="playPrevious"
          >
            <q-icon name="skip_previous" />
          </button>
          <button
            type="button"
            class="public-collection-actions__primary"
            @click="togglePlayback"
          >
            <q-icon :name="isPlaying ? 'pause' : 'play_arrow'" />
            <span>{{ isPlaying ? t('share.pause') : t('share.playCollection') }}</span>
          </button>
          <button
            type="button"
            class="public-collection-actions__secondary"
            :aria-label="t('share.nextTrack')"
            @click="playNext"
          >
            <q-icon name="skip_next" />
          </button>
        </div>
      </header>

      <section class="public-collection-list" :aria-label="t('share.trackListTitle')">
        <h2 class="public-collection-list__title">
          {{ t('share.trackListTitle') }}
        </h2>

        <button
          v-for="item in share.collection.tracks"
          :key="item.index"
          type="button"
          class="public-collection-track"
          :class="{ 'public-collection-track--active': item.index === activeTrackIndex }"
          @click="selectTrack(item.index, true)"
        >
          <span class="public-collection-track__art">
            <img
              :src="item.artworkUrl"
              alt=""
              loading="lazy"
              :class="{ 'public-share-player__art-image--hidden': artworkErrors.has(item.index) }"
              @error="handleArtworkError(item.index)"
            >
          </span>
          <span class="public-collection-track__body">
            <span class="public-collection-track__title">{{ item.track.title }}</span>
            <span class="public-collection-track__meta">
              {{ item.track.artist || t('common.unknownArtist') }}
            </span>
          </span>
          <span class="public-collection-track__duration">
            {{ item.track.durationLabel || t('common.unknownDuration') }}
          </span>
        </button>
      </section>

      <div v-if="activeTrack" class="public-collection-sticky">
        <div class="public-collection-sticky__track">
          <div class="public-collection-sticky__title">
            {{ activeTrack.track.title }}
          </div>
          <div class="public-collection-sticky__meta">
            {{ activeTrack.track.artist || t('common.unknownArtist') }}
          </div>
        </div>
        <div class="public-collection-sticky__controls">
          <button
            type="button"
            class="public-collection-sticky__button"
            :aria-label="t('share.previousTrack')"
            @click="playPrevious"
          >
            <q-icon name="skip_previous" />
          </button>
          <button
            type="button"
            class="public-collection-sticky__button public-collection-sticky__button--primary"
            :aria-label="isPlaying ? t('share.pause') : t('share.playCollection')"
            @click="togglePlayback"
          >
            <q-icon :name="isPlaying ? 'pause' : 'play_arrow'" />
          </button>
          <button
            type="button"
            class="public-collection-sticky__button"
            :aria-label="t('share.nextTrack')"
            @click="playNext"
          >
            <q-icon name="skip_next" />
          </button>
        </div>
        <div class="public-collection-sticky__timeline">
          <span>{{ formattedCurrentTime }}</span>
          <BufferedSeekSlider
            :model-value="currentTimeSeconds"
            :duration="durationSeconds"
            :buffered-ranges="bufferedRanges"
            :label="t('share.seek')"
            @update:model-value="seek"
          />
          <span>{{ formattedDuration }}</span>
        </div>
        <audio
          ref="audioElement"
          class="public-collection-sticky__audio-source"
          preload="metadata"
          :src="activeTrack.streamUrl"
          @loadedmetadata="handleLoadedMetadata"
          @durationchange="syncBufferedRanges"
          @progress="syncBufferedRanges"
          @emptied="bufferedRanges = []"
          @timeupdate="syncAudioState"
          @play="syncAudioState"
          @playing="syncAudioState"
          @pause="syncAudioState"
          @ended="playNext"
        />
      </div>
    </section>

    <section v-else class="public-collection-state">
      <div class="public-share-player__eyebrow">
        {{ eyebrowLabel }}
      </div>
      <h1 class="public-share-player__title">
        {{ pageTitle }}
      </h1>
      <p class="public-share-player__meta">
        {{ pageMessage }}
      </p>
    </section>
  </main>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute } from 'vue-router';
import axios from 'axios';
import type { PublicCollectionShareResponse } from '@shumi/shared';
import BufferedSeekSlider from 'src/components/BufferedSeekSlider.vue';
import { readBufferedTimeRanges, type BufferedTimeRange } from 'src/utils/audioBuffer';
import ShumiLogo from 'src/components/brand/ShumiLogo.vue';

const route = useRoute();
const { t, locale } = useI18n();
const share = ref<PublicCollectionShareResponse | null>(null);
const loading = ref(true);
const status = ref<'ready' | 'expired' | 'missing' | 'error'>('ready');
const activeTrackIndex = ref(0);
const artworkErrors = ref(new Set<number>());
const audioElement = ref<HTMLAudioElement | null>(null);
const isPlaying = ref(false);
const currentTimeSeconds = ref(0);
const durationSeconds = ref(0);
const bufferedRanges = ref<BufferedTimeRange[]>([]);

const token = computed(() => (typeof route.params.token === 'string' ? route.params.token : ''));
const shareKind = computed<'collection' | 'folder'>(() => (route.path.startsWith('/s/f/') ? 'folder' : 'collection'));
const publicShareEndpoint = computed(() => (
  shareKind.value === 'folder'
    ? `/api/public-shares/folders/${encodeURIComponent(token.value)}`
    : `/api/public-shares/collections/${encodeURIComponent(token.value)}`
));

const activeTrack = computed(() => {
  const tracks = share.value?.collection.tracks ?? [];
  return tracks.find((track) => track.index === activeTrackIndex.value) ?? tracks[0] ?? null;
});

const eyebrowLabel = computed(() => (
  share.value === null
    ? shareKind.value === 'folder'
      ? t('share.publicFolderEyebrowFallback')
      : t('share.publicCollectionEyebrowFallback')
    : t('share.publicEyebrow', { appName: share.value.appDisplayName })
));

const expiresAtLabel = computed(() => {
  if (share.value === null) {
    return '';
  }

  return new Intl.DateTimeFormat(locale.value, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(share.value.expiresAt));
});

const pageTitle = computed(() => {
  if (share.value !== null) {
    return share.value.collection.name;
  }

  if (loading.value) {
    return shareKind.value === 'folder'
      ? t('share.publicFolderLoading')
      : t('share.publicCollectionLoading');
  }

  if (status.value === 'expired') {
    return t('share.publicExpiredTitle');
  }

  if (status.value === 'missing') {
    return t('share.publicMissingTitle');
  }

  return t('share.publicErrorTitle');
});

const pageMessage = computed(() => {
  if (share.value !== null) {
    return t('share.publicCollectionMeta', { count: share.value.collection.trackCount });
  }

  if (loading.value) {
    return t('share.publicLoadingMeta');
  }

  if (status.value === 'expired') {
    return t('share.publicExpiredMeta');
  }

  if (status.value === 'missing') {
    return t('share.publicMissingMeta');
  }

  return t('share.publicErrorMeta');
});

const formattedCurrentTime = computed(() => formatPlaybackTime(currentTimeSeconds.value));
const formattedDuration = computed(() => (
  durationSeconds.value > 0 ? formatPlaybackTime(durationSeconds.value) : activeTrack.value?.track.durationLabel || '0:00'
));

function handleArtworkError(index: number): void {
  artworkErrors.value = new Set([...artworkErrors.value, index]);
}

async function playCurrentTrack(): Promise<void> {
  await nextTick();
  await audioElement.value?.play();
  syncAudioState();
}

async function selectTrack(index: number, autoplay = false): Promise<void> {
  activeTrackIndex.value = index;
  isPlaying.value = false;
  currentTimeSeconds.value = 0;
  durationSeconds.value = 0;
  bufferedRanges.value = [];

  if (autoplay) {
    await playCurrentTrack();
  }
}

async function togglePlayback(): Promise<void> {
  if (audioElement.value === null) {
    return;
  }

  if (audioElement.value.paused) {
    await audioElement.value.play();
    syncAudioState();
    return;
  }

  audioElement.value.pause();
  syncAudioState();
}

function getCurrentTrackPosition(): number {
  const tracks = share.value?.collection.tracks ?? [];
  const currentPosition = tracks.findIndex((track) => track.index === activeTrackIndex.value);
  return currentPosition >= 0 ? currentPosition : 0;
}

async function playPrevious(): Promise<void> {
  const tracks = share.value?.collection.tracks ?? [];

  if (tracks.length === 0) {
    return;
  }

  const previousTrack = tracks[(getCurrentTrackPosition() - 1 + tracks.length) % tracks.length] ?? tracks[0];

  if (previousTrack === undefined) {
    return;
  }

  await selectTrack(previousTrack.index, true);
}

async function playNext(): Promise<void> {
  const tracks = share.value?.collection.tracks ?? [];

  if (tracks.length === 0) {
    return;
  }

  const nextTrack = tracks[(getCurrentTrackPosition() + 1) % tracks.length] ?? tracks[0];

  if (nextTrack === undefined) {
    return;
  }

  await selectTrack(nextTrack.index, true);
}

function syncAudioState(): void {
  const audio = audioElement.value;

  if (audio === null) {
    return;
  }

  currentTimeSeconds.value = Number.isFinite(audio.currentTime) ? audio.currentTime : 0;
  durationSeconds.value = Number.isFinite(audio.duration) ? audio.duration : 0;
  isPlaying.value = !audio.paused && !audio.ended;
}

function handleLoadedMetadata(): void {
  syncAudioState();
  syncBufferedRanges();
}

function syncBufferedRanges(): void {
  const audio = audioElement.value;

  if (audio === null) {
    bufferedRanges.value = [];
    return;
  }

  bufferedRanges.value = readBufferedTimeRanges(audio.buffered, audio.duration);
}

function seek(nextTime: number): void {
  const audio = audioElement.value;

  if (audio === null || !Number.isFinite(nextTime)) {
    return;
  }

  audio.currentTime = nextTime;
  currentTimeSeconds.value = nextTime;
}

function formatPlaybackTime(value: number): string {
  const safeValue = Number.isFinite(value) && value > 0 ? value : 0;
  const minutes = Math.floor(safeValue / 60);
  const seconds = Math.floor(safeValue % 60);
  return `${minutes}:${seconds.toString().padStart(2, '0')}`;
}

onMounted(async () => {
  loading.value = true;

  try {
    const response = await axios.get<PublicCollectionShareResponse>(publicShareEndpoint.value);
    share.value = response.data;
    activeTrackIndex.value = response.data.collection.tracks[0]?.index ?? 0;
    status.value = 'ready';
  } catch (error) {
    if (axios.isAxiosError(error) && error.response?.status === 410) {
      status.value = 'expired';
    } else if (axios.isAxiosError(error) && error.response?.status === 404) {
      status.value = 'missing';
    } else {
      status.value = 'error';
    }
  } finally {
    loading.value = false;
  }
});
</script>
