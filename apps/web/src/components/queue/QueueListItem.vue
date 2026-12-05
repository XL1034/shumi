<template>
  <div
    role="listitem"
    class="queue-item"
    v-context-menu="menu"
    :data-queue-index="index"
    :class="{
      'queue-item--active': isActive,
      'queue-item--selected': isSelected,
      'queue-item--selected-active': isSelected && keyboardPanel.activePanel === 'right',
      'queue-item--drop-before': showDropBefore,
      'queue-item--drop-after': showDropAfter,
    }"
    :tabindex="-1"
    draggable="true"
    @click="$emit('select')"
    @dblclick="$emit('play')"
    @dragstart="$emit('dragstart', $event)"
  >
    <div class="queue-item__drag">
      <q-icon name="drag_indicator" />
    </div>
    <div class="queue-item__body">
      <div class="queue-item__title">
        {{ track.title }}
      </div>
      <div class="queue-item__meta">
        <span class="queue-item__artist">
          {{ track.artist || unknownArtistLabel }}
        </span>
        <span class="queue-item__duration">
          {{ track.durationLabel || unknownDurationLabel }}
        </span>
      </div>
    </div>
    <div class="queue-item__actions">
      <q-btn
        flat
        round
        size="sm"
        :icon="isFavorite ? 'favorite' : 'favorite_border'"
        :text-color="isFavorite ? 'primary' : 'grey-7'"
        :aria-label="isFavorite ? removeFromFavoritesLabel : addToFavoritesLabel"
        @click.stop="$emit('toggle-favorite')"
      />
      <MediaMenuButton :menu="menu" />
      <q-btn flat round size="sm" icon="close" :aria-label="removeLabel" @click.stop="$emit('remove')" />
    </div>
  </div>
</template>

<script setup lang="ts">
import { vContextMenu } from 'src/directives/contextMenu';
import type { MenuBinding } from 'src/stores/contextMenu';
import MediaMenuButton from 'src/components/context/MediaMenuButton.vue';
import type { FolderTrack } from '@shumi/shared';
import { useKeyboardPanelStore } from 'src/stores/keyboardPanel';

defineEmits<{
  select: [];
  play: [];
  'toggle-favorite': [];
  remove: [];
  dragstart: [event: DragEvent];
}>();

defineProps<{
  index: number;
  track: FolderTrack;
  menu: MenuBinding;
  isActive: boolean;
  isSelected: boolean;
  unknownArtistLabel: string;
  unknownDurationLabel: string;
  isFavorite: boolean;
  addToFavoritesLabel: string;
  removeFromFavoritesLabel: string;
  removeLabel: string;
  showDropBefore?: boolean;
  showDropAfter?: boolean;
}>();

const keyboardPanel = useKeyboardPanelStore();
</script>
