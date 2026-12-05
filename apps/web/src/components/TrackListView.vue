<template>
  <div
    ref="trackListElement"
    v-context-menu="{ identity: tracks, items: selectedMenuItems }"
    class="track-list"
    data-panel-focus-default="center"
    tabindex="0"
    @focus="keyboardPanel.setActivePanel('center')"
    @keydown.up.exact.prevent="moveTrackSelection(-1)"
    @keydown.down.exact.prevent="moveTrackSelection(1)"
    @keydown.alt.up.prevent="moveSelectedTrack(-1)"
    @keydown.alt.down.prevent="moveSelectedTrack(1)"
    @keydown.home.prevent="selectTrackBoundary('start')"
    @keydown.end.prevent="selectTrackBoundary('end')"
    @keydown.enter.exact.prevent="handlePrimaryEnter"
    @keydown.enter.shift.prevent="handleShiftEnter"
    @keydown.q.prevent="handleQueueShortcut"
    @dragover.prevent="emit('dragover', $event)"
    @dragleave="emit('dragleave', $event)"
    @drop.prevent="emit('drop', $event)"
  >
    <q-virtual-scroll
      ref="virtualScrollElement"
      class="track-list__virtual-scroll"
      type="list"
      :items="tracks"
      :scroll-target="scrollTargetElement"
      :virtual-scroll-item-size="TRACK_ROW_HEIGHT"
    >
      <template #default="{ item: track, index }">
        <TrackRow
          :key="track.path"
          :index="index"
          :rank="ranked ? index + 1 : undefined"
          :track="track"
          :menu="trackMenu(track, index)"
          :fallback-artist="fallbackArtist"
          :artwork-url="artworkUrl(track.artworkPath ?? track.path)"
          :artwork-failed="artworkErrors.has(track.path)"
          :is-active="currentTrackPath === track.path"
          :is-playing="player.isPlaying"
          :is-selected="selectedIndex === index"
          :is-favorite="isFavorite(track.path)"
          :unknown-duration-label="t('common.unknownDuration')"
          :show-drop-before="dropInsertionIndex === index"
          :show-drop-after="dropInsertionIndex === index + 1"
          :reorderable="reorderable"
          @select="selectTrack(index)"
          @play="emit('play-track', track, index)"
          @toggle-favorite="toggleFavorite(track)"
          @dragstart="handleDragStart($event, track, index)"
          @artwork-error="handleArtworkError(track.path)"
        />
      </template>
    </q-virtual-scroll>
  </div>
</template>

<script setup lang="ts">
import { useCollectionsStore } from 'src/stores/collections';
import { vContextMenu } from 'src/directives/contextMenu';
import { useMediaMenus } from 'src/composables/useMediaMenus';
import type { MenuAction, MenuBinding } from 'src/stores/contextMenu';
import { nextTick, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import type { FolderTrack } from '@shumi/shared';
import { useIndexedSelection } from 'src/composables/useIndexedSelection';
import { artworkUrl } from 'src/utils/media';
import { useFavoritesStore } from 'src/stores/favorites';
import { useKeyboardPanelStore } from 'src/stores/keyboardPanel';
import { usePlayerStore } from 'src/stores/player';
import TrackRow from 'src/components/tracks/TrackRow.vue';

interface VirtualScrollHandle {
  scrollTo: (index: number, edge?: 'start' | 'center' | 'end') => void;
}

const TRACK_ROW_HEIGHT = 88;

const props = withDefaults(
  defineProps<{
    tracks: FolderTrack[];
    currentTrackPath?: string | null;
    requestedTrackPath?: string | null;
    fallbackArtist?: string;
    revealTrackLabel?: string | undefined;
    removeLabel?: string | undefined;
    dropInsertionIndex?: number | null;
    ranked?: boolean;
    reorderable?: boolean;
    collectionId?: number | null;
  }>(),
  {
    currentTrackPath: null,
    requestedTrackPath: null,
    fallbackArtist: 'Unknown artist',
    dropInsertionIndex: null,
    ranked: false,
    reorderable: false,
    collectionId: null,
  },
);

const emit = defineEmits<{
  'play-track': [track: FolderTrack, index: number];
  'play-next': [track: FolderTrack];
  'add-queue': [track: FolderTrack];
  'edit-tags': [track: FolderTrack];
  'reveal-track': [track: FolderTrack];
  'remove-track': [track: FolderTrack];
  'requested-track-path-applied': [trackPath: string];
  'reorder-track': [track: FolderTrack, insertionIndex: number];
  dragover: [event: DragEvent];
  dragleave: [event: DragEvent];
  drop: [event: DragEvent];
}>();

const { t } = useI18n();
const favorites = useFavoritesStore();
const collections = useCollectionsStore();
const keyboardPanel = useKeyboardPanelStore();
const player = usePlayerStore();
const trackListElement = ref<HTMLDivElement | null>(null);
const scrollTargetElement = ref<HTMLElement | undefined>(undefined);
const virtualScrollElement = ref<VirtualScrollHandle | null>(null);
const { selectedIndex, moveSelection, selectBoundary, selectIndex } = useIndexedSelection();
const artworkErrors = ref(new Set<string>());

function handleArtworkError(trackPath: string): void {
  if (trackPath.length > 0) {
    artworkErrors.value = new Set([...artworkErrors.value, trackPath]);
  }
}

function handleDragStart(event: DragEvent, track: FolderTrack, index: number): void {
  event.dataTransfer?.setData('application/x-shumi-track', JSON.stringify(track));
  event.dataTransfer?.setData('text/plain', track.path);
  if (props.reorderable && props.collectionId !== null) {
    event.dataTransfer?.setData('application/x-shumi-collection-index', String(index));
    event.dataTransfer?.setData('application/x-shumi-collection-id', String(props.collectionId));
    event.dataTransfer!.effectAllowed = 'move';
    return;
  }

  event.dataTransfer!.effectAllowed = 'copy';
}

function requestTrackMove(track: FolderTrack, index: number, step: -1 | 1): void {
  const targetIndex = index + step;

  if (!props.reorderable || targetIndex < 0 || targetIndex >= props.tracks.length) {
    return;
  }

  const insertionIndex = step < 0 ? targetIndex : targetIndex + 1;
  emit('reorder-track', track, insertionIndex);
}

function moveSelectedTrack(step: -1 | 1): void {
  const track = props.tracks[selectedIndex.value];

  if (track !== undefined) {
    requestTrackMove(track, selectedIndex.value, step);
  }
}

function isFavorite(trackPath: string): boolean {
  return favorites.isFavorite(trackPath);
}

async function toggleFavorite(track: FolderTrack): Promise<void> {
  await favorites.toggle(track);
}

function focusTrackList(): void {
  if (trackListElement.value === null) {
    return;
  }

  try {
    trackListElement.value.focus({ preventScroll: true });
  } catch {
    trackListElement.value.focus();
  }
}

const mediaMenus = useMediaMenus();

function trackMenu(track: FolderTrack, index: number): MenuBinding {
  return {
    identity: track,
    select: () => selectTrack(index),
    items: () => {
      const extra: MenuAction[] = [];
      if (props.reorderable) {
        extra.push(
          {
            key: 'up', label: t('collections.moveTrackUp'), icon: 'arrow_upward',
            separator: true, disabled: index === 0,
            run: () => requestTrackMove(track, index, -1),
          },
          {
            key: 'down', label: t('collections.moveTrackDown'), icon: 'arrow_downward',
            disabled: index === props.tracks.length - 1,
            run: () => requestTrackMove(track, index, 1),
          },
        );
      }
      if (props.removeLabel) {
        // Favorites already has a dedicated toggle in the common menu.
        const collection = collections.items.find((item) => item.id === props.collectionId);
        if (collection?.systemKey !== 'favorites') {
          extra.push({
            key: 'remove-collection', label: props.removeLabel, icon: 'playlist_remove',
            separator: true, danger: true,
            run: () => emit('remove-track', track),
          });
        }
      }
      return mediaMenus.trackItems(track, {
        play: () => emit('play-track', track, index),
        next: () => emit('play-next', track),
        enqueue: () => emit('add-queue', track),
        extra,
      });
    },
  };
}

function selectedMenuItems(event?: MouseEvent | KeyboardEvent): MenuAction[] {
  if (!(event instanceof KeyboardEvent)) return [];
  const track = props.tracks[selectedIndex.value];
  return track ? trackMenu(track, selectedIndex.value).items() : [];
}

function selectTrack(index: number): void {
  selectIndex(index, props.tracks.length);
  keyboardPanel.setActivePanel('center');
  focusTrackList();
}

function moveTrackSelection(step: number): void {
  moveSelection(props.tracks.length, step);
}

function selectTrackBoundary(boundary: 'start' | 'end'): void {
  selectBoundary(props.tracks.length, boundary);
}

function scrollSelectedTrackIntoView(index: number): void {
  const selectedTrackElement = trackListElement.value?.querySelector<HTMLElement>(
    `[data-track-index="${index}"]`,
  );

  if (selectedTrackElement !== null && selectedTrackElement !== undefined) {
    selectedTrackElement.scrollIntoView({ block: 'nearest' });
    return;
  }

  virtualScrollElement.value?.scrollTo(index, index === 0 ? 'start' : 'center');
}

function handlePrimaryEnter(): void {
  const track = props.tracks[selectedIndex.value];

  if (track !== undefined) {
    emit('play-track', track, selectedIndex.value);
  }
}

function handleShiftEnter(): void {
  const track = props.tracks[selectedIndex.value];

  if (track !== undefined) {
    emit('play-next', track);
  }
}

function handleQueueShortcut(): void {
  const track = props.tracks[selectedIndex.value];

  if (track !== undefined) {
    emit('add-queue', track);
  }
}

onMounted(() => {
  scrollTargetElement.value = trackListElement.value?.closest('.context-page') ?? undefined;
});

watch(
  () => props.tracks,
  (tracks) => {
    const visibleTrackPaths = new Set(tracks.map((track) => track.path));
    artworkErrors.value = new Set(
      [...artworkErrors.value].filter((trackPath) => visibleTrackPaths.has(trackPath)),
    );

    if (tracks.length === 0) {
      selectedIndex.value = 0;
      return;
    }

    selectedIndex.value = Math.min(selectedIndex.value, tracks.length - 1);
  },
  { immediate: true },
);

watch(selectedIndex, async (index) => {
  await nextTick();
  scrollSelectedTrackIntoView(index);
});

watch(
  () => [props.requestedTrackPath, props.tracks] as const,
  async ([requestedTrackPath, tracks]) => {
    if (requestedTrackPath === null) {
      return;
    }

    const targetIndex = tracks.findIndex((track) => track.path === requestedTrackPath);

    if (targetIndex < 0) {
      return;
    }

    selectedIndex.value = targetIndex;
    keyboardPanel.setActivePanel('center');

    await nextTick();
    focusTrackList();
    scrollSelectedTrackIntoView(targetIndex);
    emit('requested-track-path-applied', requestedTrackPath);
  },
  { immediate: true },
);
</script>
