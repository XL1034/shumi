<template>
  <section class="context-page">
    <div class="context-page__sticky-head">
      <ContextPageHeader :eyebrow="t('settings.application')" :title="activeSettingsTitle" />
    </div>

    <div
      class="settings-grid"
      data-panel-focus-default="center"
      tabindex="0"
      @focus="keyboardPanel.setActivePanel('center')"
      @click="handleCenterPanelClick"
    >
      <LibrarySettingsSection v-if="activeSettingsCategory === 'library'" />
      <InterfaceSettingsSection v-else-if="activeSettingsCategory === 'interface'" />
      <PlaybackSettingsSection v-else-if="activeSettingsCategory === 'playback'" />
      <SecuritySettingsSection v-else-if="activeSettingsCategory === 'security'" />
      <AdminSettingsSection v-else-if="activeSettingsCategory === 'admin' && auth.currentUser?.isAdmin" />
      <AboutSettingsSection v-else-if="activeSettingsCategory === 'about'" />
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute } from 'vue-router';
import ContextPageHeader from 'src/components/context/ContextPageHeader.vue';
import AboutSettingsSection from 'src/components/settings/sections/AboutSettingsSection.vue';
import AdminSettingsSection from 'src/components/settings/sections/AdminSettingsSection.vue';
import InterfaceSettingsSection from 'src/components/settings/sections/InterfaceSettingsSection.vue';
import LibrarySettingsSection from 'src/components/settings/sections/LibrarySettingsSection.vue';
import PlaybackSettingsSection from 'src/components/settings/sections/PlaybackSettingsSection.vue';
import SecuritySettingsSection from 'src/components/settings/sections/SecuritySettingsSection.vue';
import { isSettingsCategoryId, settingsCategories } from 'src/components/settings/settingsCategories';
import { useAppSettingsStore } from 'src/stores/appSettings';
import { useAuthStore } from 'src/stores/auth';
import { useKeyboardPanelStore } from 'src/stores/keyboardPanel';

const route = useRoute();
const appSettings = useAppSettingsStore();
const auth = useAuthStore();
const keyboardPanel = useKeyboardPanelStore();
const { t } = useI18n();

const activeSettingsCategory = computed(() => {
  const category = typeof route.query.category === 'string' ? route.query.category : settingsCategories[0].id;
  return isSettingsCategoryId(category) ? category : settingsCategories[0].id;
});

const activeSettingsTitle = computed(() => {
  const category = settingsCategories.find((entry) => entry.id === activeSettingsCategory.value) ?? settingsCategories[0];
  return t(category.labelKey);
});

function handleCenterPanelClick(event: MouseEvent): void {
  const target = event.currentTarget;
  const origin = event.target;

  if (target instanceof HTMLDivElement && origin === target) {
    keyboardPanel.setActivePanel('center');
    target.focus();
  }
}

onMounted(async () => {
  await appSettings.initialize();
  await auth.ensureStatus();
});
</script>
