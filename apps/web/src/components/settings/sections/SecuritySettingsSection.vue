<template>
  <SettingsCard :title="t('settings.accountSimple')">
    <div class="settings-item">
      <div>
        <div class="settings-item__title">
          {{ t('settings.currentUser') }}
        </div>
        <div class="settings-item__meta">
          {{ t('settings.currentUserMeta') }}
        </div>
      </div>
      <div class="settings-card__actions">
        <span class="settings-item__title">{{ auth.currentUser?.username || '—' }}</span>
        <span v-if="auth.currentUser?.isAdmin" class="settings-item__meta">{{ t('settings.adminBadge') }}</span>
      </div>
    </div>
  </SettingsCard>

  <SettingsCard :title="t('settings.passwordSecuritySimple')">
    <SettingsItem :title="t('settings.passwordSecurityHint')">
      {{ t('settings.passwordSecurityHint') }}
    </SettingsItem>
    <q-input
      v-model="currentPassword"
      dense
      borderless
      type="password"
      autocomplete="current-password"
      class="settings-input"
      :placeholder="t('auth.currentPasswordLabel')"
    />
    <q-input
      v-model="nextPassword"
      dense
      borderless
      type="password"
      autocomplete="new-password"
      class="settings-input"
      :placeholder="t('auth.newPasswordLabel')"
    />
    <q-input
      v-model="confirmPassword"
      dense
      borderless
      type="password"
      autocomplete="new-password"
      class="settings-input"
      :placeholder="t('auth.confirmPasswordLabel')"
    />
    <div class="settings-card__actions">
      <q-btn
        unelevated
        color="primary"
        no-caps
        :loading="changingPassword"
        :label="t('auth.changePasswordAction')"
        @click="changePassword"
      />
    </div>
  </SettingsCard>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import { useQuasar } from 'quasar';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';
import SettingsCard from 'src/components/settings/SettingsCard.vue';
import SettingsItem from 'src/components/settings/SettingsItem.vue';
import { useAuthStore } from 'src/stores/auth';

const router = useRouter();
const $q = useQuasar();
const auth = useAuthStore();
const { t } = useI18n();
const currentPassword = ref('');
const nextPassword = ref('');
const confirmPassword = ref('');
const changingPassword = ref(false);

async function changePassword(): Promise<void> {
  const currentValue = currentPassword.value.trim();
  const nextValue = nextPassword.value.trim();
  const confirmValue = confirmPassword.value.trim();

  if (currentValue.length === 0) {
    $q.notify({ type: 'negative', message: t('auth.passwordRequired') });
    return;
  }

  if (nextValue.length < 8) {
    $q.notify({ type: 'negative', message: t('auth.passwordHint') });
    return;
  }

  if (confirmValue.length === 0) {
    $q.notify({ type: 'negative', message: t('auth.confirmPasswordRequired') });
    return;
  }

  if (nextValue !== confirmValue) {
    $q.notify({ type: 'negative', message: t('auth.passwordsDoNotMatch') });
    return;
  }

  changingPassword.value = true;

  try {
    await auth.changePassword(currentValue, nextValue);
    currentPassword.value = '';
    nextPassword.value = '';
    confirmPassword.value = '';
    $q.notify({ type: 'positive', message: t('auth.changePasswordSuccess') });
    await router.replace('/login');
  } catch (error) {
    console.error(error);
    $q.notify({ type: 'negative', message: t('auth.failed') });
  } finally {
    changingPassword.value = false;
  }
}
</script>
