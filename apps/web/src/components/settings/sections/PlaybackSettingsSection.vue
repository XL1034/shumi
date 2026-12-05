<template>
  <SettingsCard :title="t('settings.windowTitleSimple')">
    <SettingsItem :title="t('settings.windowTitleLeftPart')">
      {{ t('settings.windowTitleHint') }}
    </SettingsItem>
    <q-input
      :model-value="appSettings.playbackTitleTemplate"
      dense
      borderless
      class="settings-input"
      :placeholder="t('settings.windowTitlePlaceholder')"
      @update:model-value="updatePlaybackTitleTemplate"
    />
    <SettingsItem :title="t('settings.windowTitleTags')">
      <code>{track}</code> {{ t('settings.windowTitleTagTrack') }}<br>
      <code>{artist}</code> {{ t('settings.windowTitleTagArtist') }}<br>
      <code>{album}</code> {{ t('settings.windowTitleTagAlbum') }}<br>
      <code>{genre}</code> {{ t('settings.windowTitleTagGenre') }}<br>
      <code>{year}</code> {{ t('settings.windowTitleTagYear') }}<br>
      <code>{time}</code> {{ t('settings.windowTitleTagTime') }}<br>
      <code>{remaining}</code> {{ t('settings.windowTitleTagRemaining') }}
    </SettingsItem>
    <SettingsItem :title="t('settings.windowTitleExamples')">
      <code>{track} - {artist}</code><br>
      <code>{artist} - {track}</code><br>
      <code>[{artist}] {track}</code><br>
      <code>{artist} - {album} ({year})</code><br>
      <code>{time} • {track} • {genre}</code><br>
      <code>-{remaining} • {artist} • {track}</code>
    </SettingsItem>
    <SettingsItem :title="t('settings.windowTitleSuffix')">
      <code>{{ appSettings.playbackTitleTemplateSuffix }}</code>
    </SettingsItem>
  </SettingsCard>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import SettingsCard from 'src/components/settings/SettingsCard.vue';
import SettingsItem from 'src/components/settings/SettingsItem.vue';
import { useAppSettingsStore } from 'src/stores/appSettings';

const appSettings = useAppSettingsStore();
const { t } = useI18n();

function updatePlaybackTitleTemplate(value: string | number | null): void {
  void appSettings.setPlaybackTitleTemplate(typeof value === 'string' ? value : '');
}
</script>
