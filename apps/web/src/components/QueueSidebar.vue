<!-- Боковая панель очереди: переключает между вкладками очереди и текстов песен. -->
<template>
  <section class="queue-panel">
    <div class="queue-panel__header" v-context-menu="queueMenu">
      <div class="queue-panel__header-main">
        <div class="queue-panel__title">
          {{ activeTab === 'queue' ? t('layout.queue') : t('layout.lyrics') }}
        </div>
        <div class="queue-panel__tabs">
          <button
            type="button"
            class="queue-panel__tab"
            :class="{ 'queue-panel__tab--active': activeTab === 'queue' }"
            @click="activeTab = 'queue'"
          >
            {{ t('layout.queue') }}
          </button>
          <button
            type="button"
            class="queue-panel__tab"
            :class="{ 'queue-panel__tab--active': activeTab === 'lyrics' }"
            @click="activeTab = 'lyrics'"
          >
            {{ t('layout.lyrics') }}
          </button>
        </div>
      </div>
      <MediaMenuButton v-if="activeTab === 'queue' && player.queue.length" :menu="queueMenu" />
    </div>

    <div v-if="appSettings.showNowPlayingInQueue" class="queue-panel__section">
      <div class="queue-panel__section-title">
        {{ t('layout.nowPlayingCaps') }}
      </div>
      <QueueNowPlayingCard
        :track="player.currentTrack"
        :artwork-url="player.currentTrack ? artworkUrl(player.currentTrack.artworkPath ?? player.currentTrack.path) : ''"
        :artwork-failed="artworkFailed"
        :meta-fallback="player.contextLabel || t('layout.filesystem')"
        :empty-label="t('layout.queueEmpty')"
        @artwork-error="handleArtworkError"
      />
    </div>

    <QueuePanel v-if="activeTab === 'queue'" />
    <LyricsPanel v-else />
  </section>
</template>

<script setup lang="ts">
import { vContextMenu } from 'src/directives/contextMenu';
import { useMediaMenus } from 'src/composables/useMediaMenus';
import { useMediaDialogsStore } from 'src/stores/mediaDialogs';
import MediaMenuButton from 'src/components/context/MediaMenuButton.vue';
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { artworkUrl } from 'src/utils/media';
import { useAppSettingsStore } from 'src/stores/appSettings';
import { usePlayerStore } from 'src/stores/player';
import QueueNowPlayingCard from 'src/components/queue/QueueNowPlayingCard.vue';
import QueuePanel from 'src/components/queue/QueuePanel.vue';
import LyricsPanel from 'src/components/queue/LyricsPanel.vue';

const { t } = useI18n();
const appSettings = useAppSettingsStore();
const player = usePlayerStore();

const artworkFailed = ref(false);
const activeTab = ref<'queue' | 'lyrics'>('queue');
const mediaMenus = useMediaMenus();
const mediaDialogs = useMediaDialogsStore();
const queueMenu = computed(() => ({ identity: player.queue,
  items: () => activeTab.value === 'queue' ? mediaMenus.queueItems() : [] }));
watch(() => mediaDialogs.revealQueueRequest, () => { activeTab.value = 'queue'; });

function handleArtworkError(): void {
  artworkFailed.value = true;
}

// Сбрасываем флаг ошибки обложки при смене трека
watch(
  () => player.currentTrack?.path,
  () => {
    artworkFailed.value = false;
  },
  { immediate: true },
);
</script>
