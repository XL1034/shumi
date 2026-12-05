<template>
  <SettingsCard :title="t('settings.activeSessionsSimple')">
    <SettingsItem :title="t('settings.activeSessionsHint')">
      {{ t('settings.activeSessionsHint') }}
    </SettingsItem>
    <div v-if="sessions.length === 0" class="settings-item__meta">
      {{ t('settings.activeSessionsEmpty') }}
    </div>
    <div v-for="session in sessions" :key="session.sessionId" class="settings-item">
      <div>
        <div class="settings-item__title">
          {{ session.username }}
        </div>
        <div class="settings-item__meta">
          {{ formatSessionMeta(session) }}
        </div>
      </div>
      <div class="settings-card__actions">
        <span v-if="session.isAdmin" class="settings-item__meta">{{ t('settings.adminBadge') }}</span>
      </div>
    </div>
  </SettingsCard>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import SettingsCard from 'src/components/settings/SettingsCard.vue';
import SettingsItem from 'src/components/settings/SettingsItem.vue';
import type { AdminSessionEntry } from 'src/components/settings/admin/types';

defineProps<{
  sessions: AdminSessionEntry[];
  formatSessionMeta: (session: AdminSessionEntry) => string;
}>();

const { t } = useI18n();
</script>
