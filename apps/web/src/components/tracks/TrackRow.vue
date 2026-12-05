<template>
  <div
    role="listitem"
    class="track-row"
    v-context-menu="menu"
    :data-track-index="index"
    :class="{
      'track-row--ranked': rank !== undefined,
      'track-row--active': isActive,
      'track-row--selected': isSelected,
      'track-row--selected-active': isSelected && keyboardPanel.activePanel === 'center',
      'track-row--drop-before': showDropBefore,
      'track-row--drop-after': showDropAfter,
      'track-row--reorderable': reorderable,
    }"
    :tabindex="-1"
    draggable="true"
    @click="$emit('select')"
    @dblclick="$emit('play')"
    @dragstart="$emit('dragstart', $event)"
  >
    <span
      v-if="reorderable"
      class="track-row__drag-handle"
      :title="t('collections.reorderTrack')"
      aria-hidden="true"
    >
      <q-icon name="drag_indicator" />
    </span>
    <div v-if="rank !== undefined" class="track-row__rank" aria-hidden="true">
      {{ rank }}
    </div>
    <div class="track-row__art">
      <img
        :src="artworkUrl"
        alt=""
        loading="lazy"
        :class="{ 'track-row__art-image--hidden': artworkFailed }"
        @error="$emit('artwork-error', $event)"
      >
      <button
        type="button"
        class="track-row__play"
        :aria-label="t('menu.playFromHere')"
        @click.stop="$emit('play')"
      >
        <q-icon name="play_arrow" />
      </button>
    </div>

    <div class="track-row__body">
      <div class="track-row__title">
        <span class="track-row__title-text">{{ track.title }}</span>
        <q-icon
          v-if="showEncodingIssueIndicator"
          name="warning_amber"
          class="track-row__encoding-indicator"
          aria-hidden="true"
        >
          <q-tooltip>{{ encodingIssueLabel }}</q-tooltip>
        </q-icon>
      </div>
      <div class="track-row__meta">
        <span>{{ track.artist || fallbackArtist }}</span>
      </div>
    </div>

    <div
      v-if="isActive"
      class="track-row__bars"
      :class="{ 'track-row__bars--paused': !isPlaying }"
      aria-hidden="true"
    >
      <span />
      <span />
      <span />
      <span />
    </div>

    <div class="track-row__duration">
      {{ track.durationLabel || unknownDurationLabel }}
    </div>

    <div class="track-row__actions">
      <q-btn
        flat
        round
        size="sm"
        :icon="isFavorite ? 'favorite' : 'favorite_border'"
        :text-color="isFavorite ? 'primary' : 'grey-7'"
        :aria-label="t(isFavorite ? 'page.removeFromFavorites' : 'page.addToFavorites')"
        @click.stop="$emit('toggle-favorite')"
      />
      <MediaMenuButton :menu="menu" />
    </div>
  </div>
</template>

<script setup lang="ts">
import { vContextMenu } from 'src/directives/contextMenu';
import type { MenuBinding } from 'src/stores/contextMenu';
import MediaMenuButton from 'src/components/context/MediaMenuButton.vue';
import type { FolderTrack } from '@shumi/shared';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { useAppSettingsStore } from 'src/stores/appSettings';
import { useKeyboardPanelStore } from 'src/stores/keyboardPanel';

defineEmits<{
  select: [];
  play: [];
  'toggle-favorite': [];
  dragstart: [event: DragEvent];
  'artwork-error': [event: Event];
}>();

const props = defineProps<{
  index: number;
  rank?: number | undefined;
  track: FolderTrack;
  menu: MenuBinding;
  fallbackArtist: string;
  artworkUrl: string;
  artworkFailed: boolean;
  isActive: boolean;
  isPlaying: boolean;
  isSelected: boolean;
  isFavorite: boolean;
  unknownDurationLabel: string;
  showDropBefore?: boolean;
  showDropAfter?: boolean;
  reorderable?: boolean;
}>();

const keyboardPanel = useKeyboardPanelStore();
const appSettings = useAppSettingsStore();
const { t } = useI18n();
const encodingIssueLabel = computed(() => t('tags.encodingIndicatorTooltip'));
const showEncodingIssueIndicator = computed(() => (
  appSettings.showEncodingIssueIndicators && props.track.metadataEncodingIssue === true
));
</script>
