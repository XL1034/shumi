<template>
  <SettingsCard :title="t('settings.themeSimple')" body-class="settings-card__body--chips">
    <ThemeOptionButton
      v-for="palette in theme.themes"
      :key="palette.id"
      :label="palette.label"
      :color="palette.primary"
      :active="palette.id === theme.activeThemeId"
      @select="theme.setTheme(palette.id)"
    />
  </SettingsCard>

  <SettingsCard :title="t('settings.queueAppearanceSimple')">
    <div class="settings-item">
      <div>
        <div class="settings-item__title">
          {{ t('settings.showNowPlayingInQueue') }}
        </div>
        <div class="settings-item__meta">
          {{ t('settings.showNowPlayingInQueueHint') }}
        </div>
      </div>
      <q-toggle
        :model-value="appSettings.showNowPlayingInQueue"
        color="primary"
        checked-icon="done"
        unchecked-icon="close"
        @update:model-value="updateShowNowPlayingInQueue"
      />
    </div>

    <div class="settings-item">
      <div>
        <div class="settings-item__title">
          {{ t('settings.showEncodingIssueIndicators') }}
        </div>
        <div class="settings-item__meta">
          {{ t('settings.showEncodingIssueIndicatorsHint') }}
        </div>
      </div>
      <q-toggle
        :model-value="appSettings.showEncodingIssueIndicators"
        color="primary"
        checked-icon="done"
        unchecked-icon="close"
        @update:model-value="updateShowEncodingIssueIndicators"
      />
    </div>
  </SettingsCard>

  <SettingsCard :title="t('settings.visualisationTitle')">
    <div class="settings-item">
      <div>
        <div class="settings-item__title">{{ t('settings.visualisationType') }}</div>
        <div class="settings-item__meta">{{ t('settings.visualisationTypeHint') }}</div>
      </div>
      <q-select
        :model-value="visualisationMode"
        :options="visualisationOptions"
        :aria-label="t('settings.visualisationType')"
        emit-value map-options outlined dense
        style="min-width: 160px"
        @update:model-value="setVisualisationMode"
      />
    </div>
    <div class="settings-item">
      <div>
        <div class="settings-item__title">{{ t('settings.visualisationColor') }}</div>
        <div class="settings-item__meta">{{ t('settings.visualisationColorHint') }}</div>
      </div>
      <div class="visualisation-color-control">
        <input
          type="color"
          :value="visualisationColor ?? theme.activeTheme.primary"
          :aria-label="t('settings.visualisationColor')"
          @input="updateVisualisationColor"
        >
        <q-btn flat no-caps :disable="visualisationColor === null" :label="t('settings.visualisationUseTheme')" @click="setVisualisationColor(null)" />
      </div>
    </div>
  </SettingsCard>

  <SettingsCard :title="t('settings.playerEffectsSimple')">
    <div class="settings-item">
      <div>
        <div class="settings-item__title">
          {{ t('settings.showListeningCelebration') }}
        </div>
        <div class="settings-item__meta">
          {{ t('settings.showListeningCelebrationHint') }}
        </div>
      </div>
      <q-toggle
        :model-value="appSettings.showListeningCelebration"
        color="primary"
        checked-icon="done"
        unchecked-icon="close"
        @update:model-value="updateShowListeningCelebration"
      />
    </div>
  </SettingsCard>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import SettingsCard from 'src/components/settings/SettingsCard.vue';
import ThemeOptionButton from 'src/components/settings/ThemeOptionButton.vue';
import { useAppSettingsStore } from 'src/stores/appSettings';
import { useThemeStore } from 'src/stores/theme';
import { setVisualisationColor, setVisualisationMode, visualisationColor, visualisationMode, visualisationModes } from 'src/utils/playerVisualisation';

const appSettings = useAppSettingsStore();
const theme = useThemeStore();
const { t } = useI18n();
const visualisationOptions = computed(() => visualisationModes.map((value) => ({
  value,
  label: t(`player.visualisationModes.${value}`),
})));

function updateVisualisationColor(event: Event): void {
  setVisualisationColor((event.target as HTMLInputElement).value);
}

function updateShowNowPlayingInQueue(value: boolean | null): void {
  void appSettings.setShowNowPlayingInQueue(value === true);
}

function updateShowEncodingIssueIndicators(value: boolean | null): void {
  void appSettings.setShowEncodingIssueIndicators(value === true);
}

function updateShowListeningCelebration(value: boolean | null): void {
  void appSettings.setShowListeningCelebration(value === true);
}
</script>
