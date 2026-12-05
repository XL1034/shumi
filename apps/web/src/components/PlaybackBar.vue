<template>
  <footer class="playback-bar">
    <PlayerVisualisation />
    <div class="playback-bar__current"
      v-context-menu="currentMenu">
      <div class="playback-bar__cover playback-bar__cover--placeholder">
        <img
          v-if="player.currentTrack"
          :src="artworkUrl(player.currentTrack.artworkPath ?? player.currentTrack.path)"
          alt=""
          class="playback-bar__cover"
          :class="{ 'playback-bar__cover-image--hidden': artworkFailed }"
          @error="handleArtworkError"
        >
      </div>
      <div class="playback-bar__track">
        <div class="playback-bar__title">
          {{ player.currentTrack?.title || t('layout.unknownTrack') }}
        </div>
        <div class="playback-bar__meta">
          {{ player.currentTrack?.artist || player.contextLabel || t('layout.queueWaiting') }}
        </div>
      </div>
    </div>

    <div class="playback-bar__center">
      <div class="playback-bar__controls">
        <q-btn
          flat
          round
          icon="shuffle"
          :text-color="player.isShuffleEnabled ? 'white' : 'grey-7'"
          :aria-label="player.isShuffleEnabled ? t('player.disableShuffle') : t('player.enableShuffle')"
          @click="player.toggleShuffle"
        />
        <q-btn flat round icon="skip_previous" @click="player.previous" />
        <q-btn
          round
          unelevated
          color="primary"
          class="playback-bar__toggle"
          :icon="player.isPlaying ? 'pause' : 'play_arrow'"
          @click="player.togglePlayback"
        />
        <q-btn flat round icon="skip_next" @click="player.next" />
        <q-btn
          flat
          round
          :icon="player.repeatMode === 'one' ? 'repeat_one' : 'repeat'"
          :text-color="player.repeatMode === 'off' ? 'grey-7' : 'white'"
          :aria-label="repeatButtonLabel"
          @click="player.cycleRepeatMode"
        />
      </div>
    </div>

    <div class="playback-bar__side">
      <PlayerEqualizer />
      <q-btn flat round icon="graphic_eq" :aria-label="t('player.visualisation')">
        <q-menu>
          <q-list dense style="min-width: 180px">
            <q-item v-for="mode in visualisationModes" :key="mode" v-close-popup clickable
              :active="visualisationMode === mode" @click="setVisualisationMode(mode)">
              <q-item-section>{{ t(`player.visualisationModes.${mode}`) }}</q-item-section>
              <q-item-section v-if="visualisationMode === mode" side><q-icon name="check" /></q-item-section>
            </q-item>
          </q-list>
        </q-menu>
        <q-tooltip>{{ t('player.visualisation') }}</q-tooltip>
      </q-btn>
      <ListeningHeartEffect
        :trigger-id="celebrationId"
        :strength="celebrationStrength"
        :favorite="isCurrentTrackFavorite"
        :enabled="appSettings.showListeningCelebration"
        :disabled="player.currentTrack === null"
        :label="isCurrentTrackFavorite ? t('page.removeFromFavorites') : t('page.addToFavorites')"
        @activate="toggleCurrentTrackFavorite"
      />
      <div class="playback-bar__volume" @wheel.prevent="handleVolumeWheel">
        <q-icon :name="player.isMuted || player.volume === 0 ? 'volume_off' : 'volume_up'" />
        <q-slider
          :model-value="player.isMuted ? 0 : player.volume"
          :min="0"
          :max="1"
          :step="0.01"
          color="primary"
          track-size="5px"
          thumb-size="16px"
          @update:model-value="handleVolume"
        />
      </div>
      <MediaMenuButton v-if="player.currentTrack" :menu="currentMenu" />
    </div>

    <div class="playback-bar__timeline">
      <button
        type="button"
        class="playback-bar__time-toggle"
        :aria-label="showRemainingTime ? remainingTimeLabel : elapsedTimeLabel"
        @click="toggleTimeDisplayMode"
      >
        {{ displayedCurrentTime }}
      </button>
      <BufferedSeekSlider
        :model-value="player.currentTime"
        :duration="player.duration"
        :buffered-ranges="player.bufferedRanges"
        :label="t('share.seek')"
        @update:model-value="handleSeek"
      />
      <span>{{ player.currentTrack?.durationLabel || formatSeconds(player.duration) }}</span>
    </div>
  </footer>
</template>

<script setup lang="ts">
import { useMediaMenus } from 'src/composables/useMediaMenus';
import { vContextMenu } from 'src/directives/contextMenu';
import MediaMenuButton from 'src/components/context/MediaMenuButton.vue';
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useAppSettingsStore } from 'src/stores/appSettings';
import { useFavoritesStore } from 'src/stores/favorites';
import { usePlayerStore } from 'src/stores/player';
import { artworkUrl } from 'src/utils/media';
import BufferedSeekSlider from 'src/components/BufferedSeekSlider.vue';
import ListeningHeartEffect from 'src/components/ListeningHeartEffect.vue';
import PlayerEqualizer from 'src/components/PlayerEqualizer.vue';
import PlayerVisualisation from 'src/components/PlayerVisualisation.vue';
import { setVisualisationMode, visualisationMode, visualisationModes } from 'src/utils/playerVisualisation';

const { t } = useI18n();
const appSettings = useAppSettingsStore();
const favorites = useFavoritesStore();
const player = usePlayerStore();
const mediaMenus = useMediaMenus();
const currentMenu = computed(() => ({ identity: player.currentTrack,
  items: () => player.currentTrack ? mediaMenus.trackItems(player.currentTrack, { current: true, play: () => player.togglePlayback() }) : [] }));
defineProps<{ celebrationId: number; celebrationStrength: number }>();
const artworkFailed = ref(false);
const showRemainingTime = computed(() => appSettings.showRemainingTime);
const isCurrentTrackFavorite = computed(() => favorites.isFavorite(player.currentTrack?.path));
const repeatButtonLabel = computed(() => {
  if (player.repeatMode === 'all') {
    return t('player.repeatQueue');
  }

  if (player.repeatMode === 'one') {
    return t('player.repeatTrack');
  }

  return t('player.repeatOff');
});
const displayedCurrentTime = computed(() => (
  showRemainingTime.value
    ? `-${formatSeconds(Math.max(player.duration - player.currentTime, 0))}`
    : formatSeconds(player.currentTime)
));
const elapsedTimeLabel = computed(() => 'Show elapsed time');
const remainingTimeLabel = computed(() => 'Show remaining time');

function handleArtworkError(): void {
  artworkFailed.value = true;
}

function formatSeconds(value: number): string {
  if (!Number.isFinite(value) || value <= 0) {
    return '0:00';
  }

  const totalSeconds = Math.floor(value);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

function toggleTimeDisplayMode(): void {
  void appSettings.setShowRemainingTime(!showRemainingTime.value);
}

function handleSeek(value: number | null): void {
  player.seek(value ?? 0);
}

function handleVolume(value: number | null): void {
  const volume = value ?? 0;
  player.setVolumeState(volume, volume === 0);
}

function handleVolumeWheel(event: WheelEvent): void {
  const direction = Math.sign(event.deltaY);

  if (direction === 0) {
    return;
  }

  const step = 0.05;
  const currentVolume = player.isMuted ? 0 : player.volume;
  const nextVolume = Math.max(0, Math.min(1, currentVolume + (direction < 0 ? step : -step)));
  player.setVolumeState(nextVolume, nextVolume === 0);
}

async function toggleCurrentTrackFavorite(): Promise<void> {
  if (player.currentTrack === null) {
    return;
  }

  await favorites.toggle(player.currentTrack);
}

watch(
  () => player.currentTrack?.path,
  () => {
    artworkFailed.value = false;
  },
  { immediate: true },
);

</script>
