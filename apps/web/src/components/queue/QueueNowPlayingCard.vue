<template>
  <div
    v-if="track"
    class="queue-now"
    v-context-menu="currentMenu"
    :class="{ 'queue-now--active': true }"
  >
    <div class="queue-now__art">
      <img
        :src="artworkUrl"
        alt=""
        :class="{ 'queue-now__image--hidden': artworkFailed }"
        @error="$emit('artwork-error')"
      >
    </div>
    <div class="queue-now__body">
      <div class="queue-now__title">
        {{ track.title }}
      </div>
      <div class="queue-now__meta">
        {{ track.artist || metaFallback }}
      </div>
    </div>
    <MediaMenuButton :menu="currentMenu" />
  </div>
  <div
    v-else
    class="queue-empty"
  >
    {{ emptyLabel }}
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { usePlayerStore } from 'src/stores/player';
import { useMediaMenus } from 'src/composables/useMediaMenus';
import { vContextMenu } from 'src/directives/contextMenu';
import MediaMenuButton from 'src/components/context/MediaMenuButton.vue';
import type { FolderTrack } from '@shumi/shared';

defineEmits<{
  'artwork-error': [];
}>();

const props = defineProps<{
  track: FolderTrack | null;
  artworkUrl: string;
  artworkFailed: boolean;
  metaFallback: string;
  emptyLabel: string;
}>();
const player = usePlayerStore();
const mediaMenus = useMediaMenus();
const currentMenu = computed(() => ({ identity: props.track,
  items: () => props.track ? mediaMenus.trackItems(props.track, { current: true, play: () => player.togglePlayback() }) : [] }));
</script>
