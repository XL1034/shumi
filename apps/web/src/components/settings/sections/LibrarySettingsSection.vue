<template>
  <SettingsCard :title="t('settings.generalLibrarySimple')">
    <div class="settings-item">
      <div>
        <div class="settings-item__title">
          {{ t('settings.persistFolderTreeState') }}
        </div>
        <div class="settings-item__meta">
          {{ t('settings.persistFolderTreeStateHint') }}
        </div>
      </div>
      <q-toggle
        :model-value="folderBrowser.persistTreeState"
        color="primary"
        checked-icon="done"
        unchecked-icon="close"
        @update:model-value="updatePersistTreeState"
      />
    </div>
  </SettingsCard>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import SettingsCard from 'src/components/settings/SettingsCard.vue';
import { useFolderBrowserStore } from 'src/stores/folderBrowser';

const folderBrowser = useFolderBrowserStore();
const { t } = useI18n();

function updatePersistTreeState(value: boolean | null): void {
  folderBrowser.setPersistTreeState(value === true);
}
</script>
