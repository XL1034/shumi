<!-- Секция настроек администратора: корни библиотеки, пользователи, сессии, слушатели. -->
<template>
  <MusicRootsSettingsCard
    v-model:new-root-path="admin.newRootPath"
    v-model:editing-root-label="admin.editingRootLabel"
    :music-roots="admin.musicRoots"
    :editing-root-path="admin.editingRootPath"
    :is-rescanning="folderBrowser.isRescanning"
    @start-edit-root="admin.startRootEditingByPath"
    @cancel-edit-root="admin.cancelRootEditing"
    @rename-root="admin.renameRoot"
    @prompt-remove-root="admin.promptRemoveRootByPath"
    @add-root="admin.addRoot"
    @rescan="admin.handleRescan"
  />

  <LyricsSettingsCard
    :model-value="serverSettings.lyricsLookupEnabled"
    @update:model-value="admin.updateLyricsLookup"
  />

  <FolderTopTracksSettingsCard
    :model-value="serverSettings.folderTopTracksEnabled"
    @update:model-value="admin.updateFolderTopTracks"
  />

  <IframeEmbeddingSettingsCard
    :model-value="serverSettings.allowIframeEmbedding"
    @update:model-value="admin.updateIframeEmbedding"
  />

  <UsersSettingsCard
    v-model:editing-username="admin.editingUsername"
    v-model:editing-user-password="admin.editingUserPassword"
    v-model:editing-user-is-admin="admin.editingUserIsAdmin"
    :users="admin.authUsers"
    :editing-user-id="admin.editingUserId"
    :saving-user="admin.savingUser"
    @start-edit-user="admin.startUserEditingById"
    @cancel-edit-user="admin.cancelUserEditing"
    @save-user="admin.saveUser"
  />

  <CreateUserSettingsCard
    v-model:username="admin.newUsername"
    v-model:password="admin.newUserPassword"
    v-model:is-admin="admin.newUserIsAdmin"
    :creating-user="admin.creatingUser"
    @submit="admin.createUser"
  />

  <AdminSessionsSettingsCard
    :sessions="admin.adminSessions"
    :format-session-meta="admin.formatAdminSessionMeta"
  />

  <AdminListenersSettingsCard
    :listeners="admin.adminListeners"
    :format-listener-meta="admin.formatAdminListenerMeta"
  />

  <AppConfirmDialog
    v-model="admin.removeRootDialogOpen"
    :title="t('settings.confirmRemoveRootTitle')"
    :message="t('settings.confirmRemoveRootBody', { name: admin.pendingRemoveRoot?.label || admin.pendingRemoveRoot?.path || '' })"
    :confirm-label="t('settings.removeSource')"
    :cancel-label="t('collections.cancel')"
    :confirm-disabled="admin.pendingRemoveRoot === null"
    @confirm="admin.confirmRemoveRoot"
  />
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, reactive, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import AppConfirmDialog from 'src/components/dialogs/AppConfirmDialog.vue';
import AdminListenersSettingsCard from 'src/components/settings/admin/AdminListenersSettingsCard.vue';
import AdminSessionsSettingsCard from 'src/components/settings/admin/AdminSessionsSettingsCard.vue';
import CreateUserSettingsCard from 'src/components/settings/admin/CreateUserSettingsCard.vue';
import IframeEmbeddingSettingsCard from 'src/components/settings/admin/IframeEmbeddingSettingsCard.vue';
import LyricsSettingsCard from 'src/components/settings/admin/LyricsSettingsCard.vue';
import FolderTopTracksSettingsCard from 'src/components/settings/admin/FolderTopTracksSettingsCard.vue';
import MusicRootsSettingsCard from 'src/components/settings/admin/MusicRootsSettingsCard.vue';
import UsersSettingsCard from 'src/components/settings/admin/UsersSettingsCard.vue';
import { useAdminSettings } from 'src/composables/useAdminSettings';
import { useAuthStore } from 'src/stores/auth';
import { useFolderBrowserStore } from 'src/stores/folderBrowser';
import { useServerSettingsStore } from 'src/stores/serverSettings';

const { t } = useI18n();
const auth = useAuthStore();
const folderBrowser = useFolderBrowserStore();
const serverSettings = useServerSettingsStore();
// reactive() оборачивает объект так, что вложенные ref автоматически разворачиваются в шаблоне
const admin = reactive(useAdminSettings());

onMounted(async () => {
  if (!auth.currentUser?.isAdmin) {
    return;
  }

  await admin.loadAll();
});

// Синхронизируем уведомление о ресканировании со статусом в сторе
watch(
  () => folderBrowser.rescanStatus,
  (status) => {
    admin.syncRescanNotification(status);
  },
  { immediate: true },
);

onBeforeUnmount(() => {
  admin.dismissRescanNotification();
});
</script>
