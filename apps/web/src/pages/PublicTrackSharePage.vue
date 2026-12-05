<template>
  <main class="public-share-page">
    <section class="public-share-player" aria-live="polite">
      <div class="public-share-player__art">
        <img
          v-if="share"
          :src="share.artworkUrl"
          alt=""
          :class="{ 'public-share-player__art-image--hidden': artworkFailed }"
          @error="artworkFailed = true"
        >
      </div>

      <div class="public-share-player__body">
        <ShumiLogo size="small" />
        <div class="public-share-player__eyebrow">
          {{ eyebrowLabel }}
        </div>

        <template v-if="share">
          <h1 class="public-share-player__title">
            {{ share.track.title }}
          </h1>
          <p class="public-share-player__meta">
            {{ share.track.artist || t('common.unknownArtist') }}
            <span v-if="share.track.album">- {{ share.track.album }}</span>
          </p>

          <audio
            class="public-share-player__audio"
            controls
            preload="metadata"
            :src="share.streamUrl"
          />

          <p class="public-share-player__expires">
            {{ t('share.publicExpiresAt', { value: expiresAtLabel }) }}
          </p>
        </template>

        <template v-else>
          <h1 class="public-share-player__title">
            {{ pageTitle }}
          </h1>
          <p class="public-share-player__meta">
            {{ pageMessage }}
          </p>
        </template>
      </div>
    </section>
  </main>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute } from 'vue-router';
import axios from 'axios';
import type { PublicTrackShareResponse } from '@shumi/shared';
import ShumiLogo from 'src/components/brand/ShumiLogo.vue';

const route = useRoute();
const { t, locale } = useI18n();
const share = ref<PublicTrackShareResponse | null>(null);
const loading = ref(true);
const status = ref<'ready' | 'expired' | 'missing' | 'error'>('ready');
const artworkFailed = ref(false);

const token = computed(() => (typeof route.params.token === 'string' ? route.params.token : ''));

const eyebrowLabel = computed(() => (
  share.value === null
    ? t('share.publicEyebrowFallback')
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
  if (loading.value) {
    return t('share.publicLoading');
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

onMounted(async () => {
  loading.value = true;

  try {
    const response = await axios.get<PublicTrackShareResponse>(
      `/api/public-shares/tracks/${encodeURIComponent(token.value)}`,
    );
    share.value = response.data;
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
