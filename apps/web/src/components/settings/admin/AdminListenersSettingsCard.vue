<template>
  <SettingsCard :title="t('settings.listenersSimple')">
    <SettingsItem :title="t('settings.listenersHint')">
      {{ t('settings.listenersHint') }}
    </SettingsItem>
    <div v-if="listeners.length === 0" class="settings-item__meta">
      {{ t('settings.listenersEmpty') }}
    </div>
    <div v-for="listener in listeners" :key="listener.userId" class="settings-item">
      <div>
        <div class="settings-item__title">
          {{ listener.username }}
        </div>
        <div class="settings-item__meta">
          {{ formatListenerMeta(listener) }}
        </div>
      </div>
      <div class="settings-card__actions">
        <span class="settings-item__meta" :class="{ 'settings-item__meta--active': listener.isPlaying }">
          {{ listener.isPlaying ? t('settings.listenerPlaying') : t('settings.listenerIdle') }}
        </span>
      </div>
    </div>
  </SettingsCard>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import SettingsCard from 'src/components/settings/SettingsCard.vue';
import SettingsItem from 'src/components/settings/SettingsItem.vue';
import type { AdminListenerEntry } from 'src/components/settings/admin/types';

defineProps<{
  listeners: AdminListenerEntry[];
  formatListenerMeta: (listener: AdminListenerEntry) => string;
}>();

const { t } = useI18n();
</script>
