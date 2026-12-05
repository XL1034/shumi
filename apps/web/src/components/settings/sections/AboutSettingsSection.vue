<template>
  <SettingsCard :title="t('settings.aboutSimple')">
    <SettingsItem :title="t('settings.aboutAppName')">
      {{ APP_NAME }}
    </SettingsItem>
    <SettingsItem :title="t('settings.aboutVersion')">
      {{ APP_VERSION }}
    </SettingsItem>
    <SettingsItem :title="t('settings.aboutDescriptionTitle')">
      {{ t('settings.aboutDescriptionBody') }}
    </SettingsItem>
    <SettingsItem :title="t('settings.aboutChangelogTitle')">
      <q-scroll-area class="settings-about__changelog-scroll">
        <pre v-if="aboutChangelog.length > 0" class="settings-about__changelog">{{ aboutChangelog }}</pre>
        <div v-else-if="aboutChangelogLoading" class="settings-item__meta">
          {{ t('settings.aboutChangelogLoading') }}
        </div>
        <div v-else class="settings-item__meta">
          {{ t('settings.aboutChangelogEmpty') }}
        </div>
      </q-scroll-area>
    </SettingsItem>
  </SettingsCard>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { APP_NAME, APP_VERSION } from '@shumi/shared';
import { api } from 'boot/axios';
import SettingsCard from 'src/components/settings/SettingsCard.vue';
import SettingsItem from 'src/components/settings/SettingsItem.vue';

const { t } = useI18n();
const aboutChangelog = ref('');
const aboutChangelogLoading = ref(false);

async function loadAboutChangelog(): Promise<void> {
  if (aboutChangelog.value.length > 0 || aboutChangelogLoading.value) {
    return;
  }

  aboutChangelogLoading.value = true;

  try {
    const response = await api.get<string>('/about/changelog', {
      responseType: 'text',
    });
    aboutChangelog.value = response.data.trim();
  } catch (error) {
    console.error(error);
    aboutChangelog.value = '';
  } finally {
    aboutChangelogLoading.value = false;
  }
}

onMounted(() => {
  void loadAboutChangelog();
});
</script>
