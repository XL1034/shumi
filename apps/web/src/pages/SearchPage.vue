<template>
  <ContextTrackPageShell :menu="listMenu" :title="t('search.resultsTitle')">
    <template #actions>
      <q-btn
        unelevated
        color="primary"
        icon="play_arrow"
        :label="t('player.play')"
        no-caps
        class="context-header__play"
        @click="playResults"
      />
      <MediaMenuButton :menu="listMenu" />
    </template>

    <template #hero>
      <ContextHero compact :menu="listMenu">
        <div class="context-hero__meta">
          {{ t('search.resultsMeta', { query: query || t('common.everything') }) }} · {{ t('layout.tracksCount', { count: results.length }) }}
        </div>
      </ContextHero>
    </template>

    <TrackListView
      :tracks="results"
      :current-track-path="player.currentTrack?.path ?? null"
      :fallback-artist="t('search.title')"
      :reveal-track-label="t('layout.revealTrack')"
      @play-track="playTrack"
      @play-next="playNext"
      @add-queue="addTrackToQueue"
      @edit-tags="trackTags.open"
      @reveal-track="handleRevealTrack"
    />
  </ContextTrackPageShell>
</template>

<script setup lang="ts">
import { useMediaMenus } from 'src/composables/useMediaMenus';
import MediaMenuButton from 'src/components/context/MediaMenuButton.vue';
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute } from 'vue-router';
import type { FolderTrack, SearchTracksResponse } from '@shumi/shared';
import { api } from 'boot/axios';
import ContextHero from 'src/components/context/ContextHero.vue';
import ContextTrackPageShell from 'src/components/context/ContextTrackPageShell.vue';
import TrackListView from 'src/components/TrackListView.vue';
import { useTrackContextActions } from 'src/composables/useTrackContextActions';
import { usePlayerStore } from 'src/stores/player';
import { useTrackTagsStore } from 'src/stores/trackTags';

const route = useRoute();
const player = usePlayerStore();
const trackTags = useTrackTagsStore();
const { t } = useI18n();
const query = ref(typeof route.query.q === 'string' ? route.query.q : '');
const results = ref<FolderTrack[]>([]);
const { playAllTracks, playTrackAt, playNext, enqueueTrack, revealTrackPath } = useTrackContextActions(
  results,
  () => searchContextLabel(),
);

function searchContextLabel(): string {
  return `${t('search.title')}: ${query.value}`;
}

async function search(): Promise<void> {
  const response = await api.get<SearchTracksResponse>('/search', {
    params: { query: query.value, limit: 200 },
  });
  results.value = response.data.tracks;
}

function playResults(): void {
  void playAllTracks();
}

const mediaMenus = useMediaMenus();
const listMenu = computed(() => ({ identity: results.value,
  items: () => mediaMenus.listItems(() => results.value, searchContextLabel(), !results.value.length) }));

function playTrack(_track: FolderTrack, index: number): void {
  void playTrackAt(index);
}

function addTrackToQueue(track: FolderTrack): void {
  enqueueTrack(track);
}

async function handleRevealTrack(track: FolderTrack): Promise<void> {
  await revealTrackPath(track);
}

function replaceUpdatedTrack(updatedTrack: FolderTrack): void {
  results.value = results.value.map((track) => (
    track.path === updatedTrack.path ? { ...track, ...updatedTrack } : track
  ));
}

watch(
  () => route.query.q,
  (value) => {
    query.value = typeof value === 'string' ? value : '';
    void search();
  },
  { immediate: true },
);

watch(
  () => trackTags.revision,
  () => {
    if (trackTags.updatedTrack !== null) {
      replaceUpdatedTrack(trackTags.updatedTrack);
    }
  },
);
</script>
