<template>
  <SettingsCard :title="t('settings.folderTopTracksSimple')">
    <SettingsItem :title="t('settings.folderTopTracksTitle')">
      {{ t('settings.folderTopTracksHint') }}
    </SettingsItem>
    <div class="settings-item">
      <div>
        <div class="settings-item__title">
          {{ t('settings.folderTopTracksTitle') }}
        </div>
        <div class="settings-item__meta">
          {{ t('settings.folderTopTracksMeta') }}
        </div>
      </div>
      <q-toggle
        :model-value="modelValue"
        color="primary"
        checked-icon="done"
        unchecked-icon="close"
        :aria-label="t('settings.folderTopTracksTitle')"
        @update:model-value="emit('update:modelValue', $event === true)"
      />
    </div>
  </SettingsCard>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import SettingsCard from 'src/components/settings/SettingsCard.vue';
import SettingsItem from 'src/components/settings/SettingsItem.vue';

defineProps<{ modelValue: boolean }>();
const emit = defineEmits<{ 'update:modelValue': [value: boolean] }>();
const { t } = useI18n();
</script>
