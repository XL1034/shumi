<template>
  <SettingsCard :title="t('settings.lyricsSimple')">
    <SettingsItem :title="t('settings.lyricsLookupTitle')">
      {{ t('settings.lyricsLookupHint') }}
    </SettingsItem>
    <div class="settings-item">
      <div>
        <div class="settings-item__title">
          {{ t('settings.lyricsLookupTitle') }}
        </div>
        <div class="settings-item__meta">
          {{ t('settings.lyricsLookupMeta') }}
        </div>
      </div>
      <q-toggle
        :model-value="modelValue"
        color="primary"
        checked-icon="done"
        unchecked-icon="close"
        @update:model-value="emit('update:modelValue', $event === true)"
      />
    </div>
  </SettingsCard>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import SettingsCard from 'src/components/settings/SettingsCard.vue';
import SettingsItem from 'src/components/settings/SettingsItem.vue';

defineProps<{
  modelValue: boolean;
}>();

const emit = defineEmits<{
  'update:modelValue': [value: boolean];
}>();

const { t } = useI18n();
</script>
