<template>
  <ContextTrackPageShell :menu="listMenu" :eyebrow="activeSliceLabel" :title="t('recent.title')">
    <template #actions>
      <q-btn
        unelevated
        color="primary"
        icon="play_arrow"
        :label="t('player.play')"
        no-caps
        class="context-header__play"
        @click="playRecent"
      />
      <MediaMenuButton :menu="listMenu" />
    </template>

    <TrackListView
      :tracks="filteredTracks"
      :current-track-path="player.currentTrack?.path ?? null"
      :fallback-artist="t('recent.title')"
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
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute } from 'vue-router';
import type { FolderTrack, RecentTracksResponse } from '@shumi/shared';
import { api } from 'boot/axios';
import ContextTrackPageShell from 'src/components/context/ContextTrackPageShell.vue';
import TrackListView from 'src/components/TrackListView.vue';
import { useTrackContextActions } from 'src/composables/useTrackContextActions';
import { usePlayerStore } from 'src/stores/player';
import { useTrackTagsStore } from 'src/stores/trackTags';
import {
  dedupeRecentTracks,
  filterRecentTracksBySlice,
  isRecentSliceId,
  RECENT_HISTORY_UPDATED_EVENT,
  type RecentSliceId,
} from 'src/utils/recent';

const route = useRoute();
const player = usePlayerStore();
const trackTags = useTrackTagsStore();
const { t } = useI18n();
const tracks = ref<RecentTracksResponse['tracks']>([]);

const activeSlice = computed<RecentSliceId>(() => {
  const slice = typeof route.query.slice === 'string' ? route.query.slice : 'all';
  return isRecentSliceId(slice) ? slice : 'all';
});

const activeSliceLabel = computed(() => {
  if (activeSlice.value === 'today') {
    return t('recent.sliceToday');
  }

  if (activeSlice.value === 'yesterday') {
    return t('recent.sliceYesterday');
  }

  if (activeSlice.value === 'last7') {
    return t('recent.sliceLast7');
  }

  if (activeSlice.value === 'last30') {
    return t('recent.sliceLast30');
  }

  return t('recent.contextTitle');
});

const filteredTracks = computed<FolderTrack[]>(() => filterRecentTracksBySlice(tracks.value, activeSlice.value));
const { playAllTracks, playTrackAt, playNext, enqueueTrack, revealTrackPath } = useTrackContextActions(
  filteredTracks,
  activeSliceLabel,
);

async function loadRecent(): Promise<void> {
  const response = await api.get<RecentTracksResponse>('/recent', {
    params: { limit: 200 },
  });
  tracks.value = dedupeRecentTracks(response.data.tracks);
}

function playRecent(): void {
  void playAllTracks();
}

const mediaMenus = useMediaMenus();
const listMenu = computed(() => ({ identity: filteredTracks.value,
  items: () => mediaMenus.listItems(() => filteredTracks.value, activeSliceLabel.value, !filteredTracks.value.length) }));

function playTrack(_track: FolderTrack, index: number): void {
  void playTrackAt(index);
}

function addTrackToQueue(track: FolderTrack): void {
  enqueueTrack(track);
}

async function handleRevealTrack(track: FolderTrack): Promise<void> {
  await revealTrackPath(track);
}

function handleRecentHistoryUpdated(): void {
  void loadRecent();
}

function replaceUpdatedTrack(updatedTrack: FolderTrack): void {
  tracks.value = tracks.value.map((track) => (
    track.path === updatedTrack.path ? { ...track, ...updatedTrack } : track
  ));
}

watch(
  () => trackTags.revision,
  () => {
    if (trackTags.updatedTrack !== null) {
      replaceUpdatedTrack(trackTags.updatedTrack);
    }
  },
);

onMounted(async () => {
  window.addEventListener(RECENT_HISTORY_UPDATED_EVENT, handleRecentHistoryUpdated);
  await loadRecent();
});

onBeforeUnmount(() => {
  window.removeEventListener(RECENT_HISTORY_UPDATED_EVENT, handleRecentHistoryUpdated);
});
</script>
