<!-- Панель очереди воспроизведения: список треков с поддержкой drag-and-drop. -->
<template>
  <div class="queue-panel__section queue-panel__section--list">
    <div class="queue-panel__section-headline">
      <span>{{ t('layout.nextUpCaps') }}</span>
      <span>{{ player.upNext.length }}</span>
    </div>

    <div
      ref="queueListElement"
      v-context-menu="{ identity: player.queue, items: queueMenuItems }"
      class="queue-list"
      :class="{
        'queue-list--drop-active': dropInsertionIndex !== null,
        'queue-list--drop-empty': dropInsertionIndex === 0 && player.queue.length === 0,
      }"
      data-panel-focus-default="right"
      tabindex="0"
      @focus="keyboardPanel.setActivePanel('right')"
      @dragover.prevent="handleQueueDragOver"
      @dragleave="handleQueueDragLeave"
      @drop="handleQueueDrop"
      @keydown.up.prevent="moveQueueSelection(-1)"
      @keydown.down.prevent="moveQueueSelection(1)"
      @keydown.home.prevent="selectQueueBoundary('start')"
      @keydown.end.prevent="selectQueueBoundary('end')"
      @keydown.enter.prevent="playSelectedTrack"
    >
      <q-virtual-scroll
        ref="queueVirtualScrollElement"
        class="queue-list__virtual-scroll"
        type="list"
        :items="player.queue"
        :virtual-scroll-item-size="QUEUE_ITEM_HEIGHT"
      >
        <template #default="{ item: track, index }">
          <QueueListItem
            :key="`${track.path}-${index}`"
            :index="index"
            :track="track"
            :menu="trackMenu(index)"
            :is-active="index === player.currentIndex"
            :is-selected="index === selectedIndex"
            :unknown-artist-label="t('common.unknownArtist')"
            :unknown-duration-label="t('common.unknownDuration')"
            :is-favorite="isFavorite(track.path)"
            :add-to-favorites-label="t('page.addToFavorites')"
            :remove-from-favorites-label="t('page.removeFromFavorites')"
            :remove-label="t('layout.removeFromQueue')"
            :show-drop-before="dropInsertionIndex === index"
            :show-drop-after="dropInsertionIndex === index + 1"
            @select="selectTrack(index)"
            @play="player.playFromQueue(index)"
            @toggle-favorite="toggleFavorite(track)"
            @remove="player.removeFromQueue(index)"
            @dragstart="handleItemDragStart($event, index)"
          />
        </template>
      </q-virtual-scroll>
    </div>
  </div>
</template>

<script setup lang="ts">
import { vContextMenu } from 'src/directives/contextMenu';
import { useMediaMenus } from 'src/composables/useMediaMenus';
import { useMediaDialogsStore } from 'src/stores/mediaDialogs';
import type { MenuBinding } from 'src/stores/contextMenu';
import { nextTick, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import type { FolderTrack } from '@shumi/shared';
import { useIndexedSelection } from 'src/composables/useIndexedSelection';
import { useFavoritesStore } from 'src/stores/favorites';
import { useKeyboardPanelStore } from 'src/stores/keyboardPanel';
import { usePlayerStore } from 'src/stores/player';
import QueueListItem from 'src/components/queue/QueueListItem.vue';

interface VirtualScrollHandle {
  scrollTo: (index: number, edge?: 'start' | 'center' | 'end') => void;
}

const QUEUE_ITEM_HEIGHT = 64;

const { t } = useI18n();
const favorites = useFavoritesStore();
const keyboardPanel = useKeyboardPanelStore();
const player = usePlayerStore();

const queueListElement = ref<HTMLDivElement | null>(null);
const queueVirtualScrollElement = ref<VirtualScrollHandle | null>(null);
const dropInsertionIndex = ref<number | null>(null);
const { selectedIndex, selectBoundary, selectIndex } = useIndexedSelection(-1);

watch(
  [queueVirtualScrollElement, () => player.currentIndex, () => player.playbackRequestId],
  async () => {
    await nextTick();

    if (player.currentIndex < 0 || player.currentIndex >= player.queue.length) {
      return;
    }

    selectIndex(player.currentIndex, player.queue.length);
    queueVirtualScrollElement.value?.scrollTo(player.currentIndex, 'center');
  },
  { flush: 'post' },
);

const mediaMenus = useMediaMenus();
const mediaDialogs = useMediaDialogsStore();

function trackMenu(index: number): MenuBinding {
  const track = player.queue[index]!;
  return { identity: `${index}:${player.currentIndex}:${track.path}`, select: () => selectTrack(index),
    items: () => mediaMenus.trackItems(track, { queueIndex: index, play: () => player.playFromQueue(index) }) };
}

function queueMenuItems(event?: MouseEvent | KeyboardEvent) {
  if (event instanceof KeyboardEvent) {
    const index = selectedIndex.value;
    if (player.queue[index]) return trackMenu(index).items();
  }
  return mediaMenus.queueItems();
}

watch(() => mediaDialogs.revealQueueRequest, async () => {
  await nextTick();
  if (player.currentIndex >= 0) {
    selectIndex(player.currentIndex, player.queue.length);
    queueVirtualScrollElement.value?.scrollTo(player.currentIndex, 'center');
  }
});

function selectTrack(index: number): void {
  selectIndex(index, player.queue.length);
  keyboardPanel.setActivePanel('right');
  queueListElement.value?.focus();
}

function moveQueueSelection(step: number): void {
  if (player.queue.length === 0) {
    return;
  }

  const baseIndex = selectedIndex.value >= 0 ? selectedIndex.value : Math.max(player.currentIndex, 0);
  selectIndex(baseIndex + step, player.queue.length);
}

function selectQueueBoundary(boundary: 'start' | 'end'): void {
  selectBoundary(player.queue.length, boundary);
}

function playSelectedTrack(): void {
  if (selectedIndex.value < 0 || selectedIndex.value >= player.queue.length) {
    return;
  }

  player.playFromQueue(selectedIndex.value);
}

function isFavorite(trackPath: string): boolean {
  return favorites.isFavorite(trackPath);
}

async function toggleFavorite(track: FolderTrack): Promise<void> {
  await favorites.toggle(track);
}

function handleItemDragStart(event: DragEvent, index: number): void {
  const track = player.queue[index];

  event.dataTransfer?.setData('application/x-shumi-queue-index', String(index));
  if (track !== undefined) {
    event.dataTransfer?.setData('application/x-shumi-track', JSON.stringify(track));
  }
  event.dataTransfer!.effectAllowed = 'move';
}

function hasQueueDropPayload(dataTransfer: DataTransfer | null): boolean {
  if (dataTransfer === null) {
    return false;
  }

  return dataTransfer.types.includes('application/x-shumi-queue-index')
    || dataTransfer.types.includes('application/x-shumi-track');
}

function resolveDropInsertionIndex(event: DragEvent): number {
  if (player.queue.length === 0) {
    return 0;
  }

  const target = event.target;

  if (!(target instanceof HTMLElement)) {
    return player.queue.length;
  }

  const queueItem = target.closest<HTMLElement>('[data-queue-index]');

  if (queueItem === null) {
    return player.queue.length;
  }

  const index = Number.parseInt(queueItem.dataset.queueIndex ?? '', 10);

  if (!Number.isInteger(index)) {
    return player.queue.length;
  }

  const { top, height } = queueItem.getBoundingClientRect();
  const isBeforeHalf = event.clientY < top + (height / 2);

  return isBeforeHalf ? index : index + 1;
}

function clearDropState(): void {
  dropInsertionIndex.value = null;
}

function handleQueueDragOver(event: DragEvent): void {
  if (!hasQueueDropPayload(event.dataTransfer)) {
    clearDropState();
    return;
  }

  dropInsertionIndex.value = resolveDropInsertionIndex(event);
}

function handleQueueDragLeave(event: DragEvent): void {
  const currentTarget = event.currentTarget;

  if (!(currentTarget instanceof HTMLElement)) {
    clearDropState();
    return;
  }

  const rect = currentTarget.getBoundingClientRect();
  const stillInside = event.clientX >= rect.left
    && event.clientX <= rect.right
    && event.clientY >= rect.top
    && event.clientY <= rect.bottom;

  if (!stillInside) {
    clearDropState();
  }
}

function handleQueueDrop(event: DragEvent): void {
  const queueIndex = event.dataTransfer?.getData('application/x-shumi-queue-index');
  const trackPayload = event.dataTransfer?.getData('application/x-shumi-track');
  const insertionIndex = dropInsertionIndex.value ?? resolveDropInsertionIndex(event);

  clearDropState();

  if (queueIndex && queueIndex.length > 0) {
    const parsedIndex = Number.parseInt(queueIndex, 10);

    if (Number.isInteger(parsedIndex)) {
      player.moveQueueItemToIndex(parsedIndex, insertionIndex);
    }
    return;
  }

  if (trackPayload && trackPayload.length > 0) {
    try {
      const parsedTrack = JSON.parse(trackPayload) as FolderTrack;
      player.insertQueueTracks([parsedTrack], insertionIndex);
    } catch (error) {
      console.error(error);
    }
  }
}
</script>
