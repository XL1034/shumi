<template>
  <SettingsCard :title="t('settings.iframeEmbeddingSimple')">
    <div class="settings-item">
      <div>
        <div class="settings-item__title">
          {{ t('settings.iframeEmbeddingTitle') }}
        </div>
        <div class="settings-item__meta">
          {{ t('settings.iframeEmbeddingMeta') }}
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

defineProps<{
  modelValue: boolean;
}>();

const emit = defineEmits<{
  'update:modelValue': [value: boolean];
}>();

const { t } = useI18n();
</script>
