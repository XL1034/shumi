<template>
  <SettingsCard :title="t('settings.usersSimple')">
    <SettingsItem :title="t('settings.usersMeta')">
      {{ t('settings.usersMeta') }}
    </SettingsItem>
    <div v-if="users.length === 0" class="settings-item__meta">
      {{ t('settings.usersEmpty') }}
    </div>
    <div v-for="user in users" :key="user.id" class="settings-item settings-user">
      <div class="settings-user__body">
        <div v-if="editingUserId !== user.id" class="settings-item__title">
          {{ user.username }}
        </div>
        <q-input
          v-else
          :model-value="editingUsername"
          dense
          borderless
          class="settings-input"
          :placeholder="t('auth.usernameLabel')"
          @update:model-value="emit('update:editingUsername', String($event ?? ''))"
          @keydown.enter.prevent="emit('save-user', user.id)"
          @keydown.escape.prevent="emit('cancel-edit-user')"
        />
        <q-input
          v-if="editingUserId === user.id"
          :model-value="editingUserPassword"
          dense
          borderless
          type="password"
          autocomplete="new-password"
          class="settings-input"
          :placeholder="t('settings.userPasswordPlaceholder')"
          @update:model-value="emit('update:editingUserPassword', String($event ?? ''))"
        />
        <div v-if="user.isAdmin" class="settings-item__meta">
          {{ t('settings.adminBadge') }}
        </div>
        <q-checkbox
          v-if="editingUserId === user.id"
          :model-value="editingUserIsAdmin"
          dense
          color="primary"
          :label="t('settings.isAdminLabel')"
          @update:model-value="emit('update:editingUserIsAdmin', $event === true)"
        />
      </div>
      <div class="settings-card__actions settings-user__actions">
        <q-btn
          v-if="editingUserId === user.id"
          flat
          no-caps
          :label="t('settings.cancelEditUser')"
          @click="emit('cancel-edit-user')"
        />
        <q-btn
          v-if="editingUserId === user.id"
          unelevated
          color="primary"
          no-caps
          :loading="savingUser"
          :label="t('settings.saveUser')"
          @click="emit('save-user', user.id)"
        />
        <q-btn
          v-else
          flat
          no-caps
          :label="t('settings.editUser')"
          @click="emit('start-edit-user', user.id)"
        />
      </div>
    </div>
  </SettingsCard>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import SettingsCard from 'src/components/settings/SettingsCard.vue';
import SettingsItem from 'src/components/settings/SettingsItem.vue';
import type { AuthUser } from 'src/components/settings/admin/types';

defineProps<{
  users: AuthUser[];
  editingUserId: number | null;
  editingUsername: string;
  editingUserPassword: string;
  editingUserIsAdmin: boolean;
  savingUser: boolean;
}>();

const emit = defineEmits<{
  'update:editingUsername': [value: string];
  'update:editingUserPassword': [value: string];
  'update:editingUserIsAdmin': [value: boolean];
  'start-edit-user': [userId: number];
  'cancel-edit-user': [];
  'save-user': [userId: number];
}>();

const { t } = useI18n();
</script>
