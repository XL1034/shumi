<template>
  <ContextTrackPageShell
    :menu="collectionMenu"
    :eyebrow="t('collections.item')"
    :title="activeCollection?.name || t('collections.title')"
  >
    <template #actions>
      <q-btn
        unelevated
        color="primary"
        icon="play_arrow"
        :label="t('player.play')"
        no-caps
        class="context-header__play"
        @click="playCollection"
      />
      <q-btn
        v-if="activeCollection"
        outline
        color="primary"
        icon="ios_share"
        :label="t('share.collectionMenuItem')"
        no-caps
        class="context-header__share"
        @click="activeCollection && (mediaDialogs.shareCollection = activeCollection)"
      />
      <MediaMenuButton v-if="activeCollection" :menu="collectionMenu" />
    </template>

    <template #meta>
      {{ t('collections.updated', { value: formattedUpdatedAt }) }}
    </template>

    <template #hero>
      <ContextHero compact :menu="collectionMenu">
        <div class="context-hero__meta">
          {{ t('layout.tracksCount', { count: activeCollection?.trackCount || 0 }) }}
        </div>
      </ContextHero>
    </template>

    <TrackListView
      :tracks="activeCollection?.tracks || []"
      :current-track-path="player.currentTrack?.path ?? null"
      :fallback-artist="t('collections.item')"
      :reveal-track-label="t('layout.revealTrack')"
      :remove-label="canRemoveTrack ? t('collections.removeTrack') : undefined"
      :drop-insertion-index="dropInsertionIndex"
      :requested-track-path="requestedTrackPath"
      :reorderable="canReorderTracks"
      :collection-id="activeCollection?.id ?? null"
      @play-track="playTrack"
      @play-next="playNext"
      @add-queue="addTrackToQueue"
      @edit-tags="trackTags.open"
      @reveal-track="handleRevealTrack"
      @remove-track="removeTrack"
      @reorder-track="handleRequestedReorder"
      @requested-track-path-applied="requestedTrackPath = null"
      @dragover="handleCollectionDragOver"
      @dragleave="handleCollectionDragLeave"
      @drop="handleCollectionDrop"
    />

    <div class="sr-only" aria-live="polite">{{ reorderAnnouncement }}</div>

  </ContextTrackPageShell>
</template>

<script setup lang="ts">
import { useMediaDialogsStore } from 'src/stores/mediaDialogs';
import { useMediaMenus } from 'src/composables/useMediaMenus';
import MediaMenuButton from 'src/components/context/MediaMenuButton.vue';
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute } from 'vue-router';
import type { CollectionDetails, CollectionResponse, FolderTrack } from '@shumi/shared';
import { api } from 'boot/axios';
import { useQuasar } from 'quasar';
import ContextHero from 'src/components/context/ContextHero.vue';
import ContextTrackPageShell from 'src/components/context/ContextTrackPageShell.vue';
import TrackListView from 'src/components/TrackListView.vue';
import { useTrackContextActions } from 'src/composables/useTrackContextActions';
import { useCollectionsStore } from 'src/stores/collections';
import { usePlayerStore } from 'src/stores/player';
import { useTrackTagsStore } from 'src/stores/trackTags';

const route = useRoute();
const player = usePlayerStore();
const collections = useCollectionsStore();
const trackTags = useTrackTagsStore();
const $q = useQuasar();
const { t, locale } = useI18n();
const activeCollection = ref<CollectionDetails | null>(null);
const dropInsertionIndex = ref<number | null>(null);
const requestedTrackPath = ref<string | null>(null);
const reorderAnnouncement = ref('');
const reorderPending = ref(false);

const activeCollectionId = computed(() => {
  const value = Number.parseInt(String(route.query.collectionId ?? ''), 10);
  return Number.isInteger(value) && value > 0
    && (collections.revision === 0 || collections.ids.includes(value))
    ? value : collections.ids[0] ?? null;
});

const formattedUpdatedAt = computed(() => {
  const value = activeCollection.value?.updatedAt;

  if (typeof value !== 'string' || value.length === 0) {
    return t('common.unknownDuration');
  }

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return new Intl.DateTimeFormat(locale.value, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
});

const canRemoveTrack = computed(() => (
  activeCollection.value?.systemKey === null || activeCollection.value?.systemKey === 'favorites'
));
const canReorderTracks = computed(() => (
  (activeCollection.value?.systemKey === null || activeCollection.value?.systemKey === 'favorites')
  && (activeCollection.value?.tracks.length ?? 0) > 1
));
const { playAllTracks, playTrackAt, playNext, enqueueTrack, revealTrackPath } = useTrackContextActions(
  computed(() => collectionTracks()),
  computed(() => collectionContextLabel()),
);

const mediaMenus = useMediaMenus();
const mediaDialogs = useMediaDialogsStore();
const collectionMenu = computed(() => ({ identity: activeCollection.value,
  items: () => activeCollection.value ? mediaMenus.collectionItems(activeCollection.value) : [] }));

function collectionTracks(): FolderTrack[] {
  return activeCollection.value?.tracks ?? [];
}

function collectionContextLabel(): string {
  return activeCollection.value?.name ?? t('collections.item');
}

async function loadCollections(): Promise<void> {
  await collections.load();
}

async function loadCollection(collectionId: number | null): Promise<void> {
  if (collectionId === null) {
    activeCollection.value = null;
    return;
  }

  const response = await api.get<CollectionResponse>(`/collections/${collectionId}`);
  activeCollection.value = response.data.collection;
}

function playCollection(): void {
  void playAllTracks();
}

function playTrack(_track: FolderTrack, index: number): void {
  void playTrackAt(index);
}

function addTrackToQueue(track: FolderTrack): void {
  enqueueTrack(track);
}

function hasTrackDropPayload(dataTransfer: DataTransfer | null): boolean {
  if (dataTransfer === null) {
    return false;
  }

  return dataTransfer.types.includes('application/x-shumi-collection-index')
    || dataTransfer.types.includes('application/x-shumi-track');
}

function resolveCollectionDropInsertionIndex(event: DragEvent): number {
  const tracks = collectionTracks();

  if (tracks.length === 0) {
    return 0;
  }

  const target = event.target;

  if (!(target instanceof HTMLElement)) {
    return tracks.length;
  }

  const trackRow = target.closest<HTMLElement>('[data-track-index]');

  if (trackRow === null) {
    return tracks.length;
  }

  const index = Number.parseInt(trackRow.dataset.trackIndex ?? '', 10);

  if (!Number.isInteger(index)) {
    return tracks.length;
  }

  const { top, height } = trackRow.getBoundingClientRect();
  return event.clientY < top + (height / 2) ? index : index + 1;
}

function clearCollectionDropState(): void {
  dropInsertionIndex.value = null;
}

function handleCollectionDragOver(event: DragEvent): void {
  if (!hasTrackDropPayload(event.dataTransfer)) {
    clearCollectionDropState();
    return;
  }

  dropInsertionIndex.value = resolveCollectionDropInsertionIndex(event);
}

function handleCollectionDragLeave(event: DragEvent): void {
  const currentTarget = event.currentTarget;

  if (!(currentTarget instanceof HTMLElement)) {
    clearCollectionDropState();
    return;
  }

  const rect = currentTarget.getBoundingClientRect();
  const stillInside = event.clientX >= rect.left
    && event.clientX <= rect.right
    && event.clientY >= rect.top
    && event.clientY <= rect.bottom;

  if (!stillInside) {
    clearCollectionDropState();
  }
}

async function handleCollectionDrop(event: DragEvent): Promise<void> {
  const collectionId = activeCollection.value?.id;
  const collectionIndex = event.dataTransfer?.getData('application/x-shumi-collection-index');
  const sourceCollectionId = event.dataTransfer?.getData('application/x-shumi-collection-id');
  const trackPayload = event.dataTransfer?.getData('application/x-shumi-track');
  const insertionIndex = dropInsertionIndex.value ?? resolveCollectionDropInsertionIndex(event);
  clearCollectionDropState();

  if (collectionId === undefined) {
    return;
  }

  try {
    if (collectionIndex && sourceCollectionId === String(collectionId)) {
      const sourceIndex = Number.parseInt(collectionIndex, 10);
      const sourceTrack = collectionTracks()[sourceIndex];

      if (Number.isInteger(sourceIndex) && sourceTrack !== undefined) {
        await reorderTrack(sourceTrack.path, insertionIndex);
        return;
      }
    }

    if (trackPayload) {
      const track = JSON.parse(trackPayload) as FolderTrack;
      activeCollection.value = await collections.addTracks(collectionId, [track], insertionIndex);
    }
  } catch (error) {
    console.error(error);
  }
}

async function reorderTrack(trackPath: string, insertionIndex: number): Promise<void> {
  const collectionId = activeCollection.value?.id;

  if (collectionId === undefined || !canReorderTracks.value || reorderPending.value) {
    return;
  }

  reorderPending.value = true;
  reorderAnnouncement.value = '';

  try {
    activeCollection.value = await collections.reorderTrack(collectionId, trackPath, insertionIndex);
    requestedTrackPath.value = trackPath;
    const movedTrack = activeCollection.value.tracks.find((track) => track.path === trackPath);
    reorderAnnouncement.value = t('collections.trackMoved', {
      title: movedTrack?.title ?? trackPath,
    });
  } catch (error) {
    console.error(error);
    reorderAnnouncement.value = t('collections.trackMoveFailed');
    $q.notify({ type: 'negative', message: reorderAnnouncement.value });
  } finally {
    reorderPending.value = false;
  }
}

function handleRequestedReorder(track: FolderTrack, insertionIndex: number): void {
  void reorderTrack(track.path, insertionIndex);
}

async function handleRevealTrack(track: FolderTrack): Promise<void> {
  await revealTrackPath(track);
}

async function removeTrack(track: FolderTrack): Promise<void> {
  const collectionId = activeCollection.value?.id;

  if (collectionId === undefined || activeCollection.value?.systemKey !== null) {
    return;
  }

  activeCollection.value = await collections.removeTrack(collectionId, track.path);
}

function replaceUpdatedTrack(updatedTrack: FolderTrack): void {
  if (activeCollection.value === null) {
    return;
  }

  activeCollection.value = {
    ...activeCollection.value,
    tracks: activeCollection.value.tracks.map((track) => (
      track.path === updatedTrack.path ? { ...track, ...updatedTrack } : track
    )),
  };
}

watch(
  activeCollectionId,
  (collectionId) => {
    void loadCollection(collectionId);
  },
  { immediate: true },
);

watch(
  () => collections.revision,
  () => {
    void loadCollection(activeCollectionId.value);
  },
);

watch(
  () => trackTags.revision,
  () => {
    if (trackTags.updatedTrack !== null) {
      replaceUpdatedTrack(trackTags.updatedTrack);
    }
  },
);

onMounted(async () => {
  await loadCollections();
  await loadCollection(activeCollectionId.value);
  window.addEventListener('dragend', clearCollectionDropState);
});

onUnmounted(() => {
  window.removeEventListener('dragend', clearCollectionDropState);
});
</script>
