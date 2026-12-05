<template>
  <SettingsCard :title="t('settings.createUserTitle')">
    <SettingsItem :title="t('settings.createUserTitle')">
      {{ t('settings.createUserHint') }}
    </SettingsItem>
    <q-input
      :model-value="username"
      dense
      borderless
      autocomplete="username"
      class="settings-input"
      :placeholder="t('auth.usernameLabel')"
      @update:model-value="emit('update:username', String($event ?? ''))"
    />
    <q-input
      :model-value="password"
      dense
      borderless
      type="password"
      autocomplete="new-password"
      class="settings-input"
      :placeholder="t('auth.passwordLabel')"
      @update:model-value="emit('update:password', String($event ?? ''))"
    />
    <div class="settings-item">
      <div class="settings-item__title">
        {{ t('settings.isAdminLabel') }}
      </div>
      <q-toggle
        :model-value="isAdmin"
        color="primary"
        checked-icon="done"
        unchecked-icon="close"
        @update:model-value="emit('update:isAdmin', $event === true)"
      />
    </div>
    <div class="settings-card__actions">
      <q-btn
        unelevated
        color="primary"
        no-caps
        :loading="creatingUser"
        :label="t('auth.createUserAction')"
        @click="emit('submit')"
      />
    </div>
  </SettingsCard>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import SettingsCard from 'src/components/settings/SettingsCard.vue';
import SettingsItem from 'src/components/settings/SettingsItem.vue';

defineProps<{
  username: string;
  password: string;
  isAdmin: boolean;
  creatingUser: boolean;
}>();

const emit = defineEmits<{
  'update:username': [value: string];
  'update:password': [value: string];
  'update:isAdmin': [value: boolean];
  submit: [];
}>();

const { t } = useI18n();
</script>
