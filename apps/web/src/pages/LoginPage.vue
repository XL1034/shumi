<template>
  <section class="context-page context-page--empty">
    <div class="login-page">
      <header class="login-page__header">
        <ShumiLogo size="large" />
        <h1>{{ configured ? t('auth.loginTitle') : t('auth.setupTitle') }}</h1>
      </header>

      <form class="login-page__card" @submit.prevent="submit">
        <q-input
          v-model="username"
          outlined
          dense
          autocomplete="username"
          :label="t('auth.usernameLabel')"
          :hint="configured ? undefined : t('auth.usernameHint')"
          required
        />

        <q-input
          v-model="password"
          outlined
          dense
          type="password"
          :autocomplete="configured ? 'current-password' : 'new-password'"
          :label="t('auth.passwordLabel')"
          :hint="configured ? undefined : t('auth.passwordHint')"
          required
        />

        <q-input
          v-if="!configured"
          v-model.trim="bootstrapToken"
          hide-bottom-space
          type="password"
          autocomplete="off"
          outlined dense required
          :label="t('auth.bootstrapToken')"
          :hint="t('auth.bootstrapHint')"
        />

        <p v-if="errorMessage" role="alert" class="login-page__error">{{ errorMessage }}</p>

        <q-btn
          unelevated
          color="primary"
          no-caps
          :loading="submitting"
          :label="configured ? t('auth.loginAction') : t('auth.setupAction')"
          type="submit"
        />
      </form>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute, useRouter } from 'vue-router';
import axios from 'axios';
import { useAuthStore } from 'src/stores/auth';
import ShumiLogo from 'src/components/brand/ShumiLogo.vue';

const auth = useAuthStore();
const route = useRoute();
const router = useRouter();
const { t } = useI18n();

const username = ref('');
const password = ref('');
const bootstrapToken = ref('');
const errorMessage = ref('');
const submitting = ref(false);
const configured = computed(() => auth.configured);

function redirectTarget(): string {
  const candidate = typeof route.query.redirect === 'string' ? route.query.redirect : '/';
  return candidate.startsWith('/') ? candidate : '/';
}

function normalizeError(error: unknown): string {
  if (axios.isAxiosError(error)) {
    const message = error.response?.data?.error;

    if (typeof message === 'string' && message.length > 0) {
      return message;
    }
  }

  return t('auth.failed');
}

async function submit(): Promise<void> {
  errorMessage.value = '';

  const normalizedUsername = username.value.trim();
  const normalizedPassword = password.value.trim();

  if (normalizedUsername.length === 0) {
    errorMessage.value = t('auth.usernameRequired');
    return;
  }

  if (normalizedPassword.length === 0) {
    errorMessage.value = t('auth.passwordRequired');
    return;
  }

  submitting.value = true;

  try {
    if (configured.value) {
      await auth.login(normalizedUsername, normalizedPassword);
    } else {
      await auth.bootstrap(normalizedUsername, normalizedPassword, bootstrapToken.value);
      bootstrapToken.value = '';
    }

    username.value = '';
    password.value = '';
    await router.replace(redirectTarget());
  } catch (error) {
    errorMessage.value = normalizeError(error);
  } finally {
    submitting.value = false;
  }
}

onMounted(async () => {
  try {
    await auth.ensureStatus();
  } catch (error) {
    errorMessage.value = normalizeError(error);
  }
});
</script>

<style scoped>
.login-page {
  display: flex;
  flex-direction: column;
  gap: 16px;
  width: min(100%, 460px);
  padding: 24px;
  border: 1px solid var(--shell-frame-border);
  border-radius: 24px;
  background: color-mix(in srgb, var(--panel-bg) 96%, transparent);
  box-shadow: var(--shell-frame-shadow);
  backdrop-filter: blur(18px);
}

.login-page__header {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.login-page__header h1 {
  margin: 0;
  font-size: 1.5rem;
  line-height: 1.25;
  font-weight: 600;
  color: var(--text-main);
}

.login-page__error {
  margin: 0;
  color: var(--text-main);
}

.login-page__card {
  display: flex;
  flex-direction: column;
  gap: 12px;
  width: 100%;
  padding: 0;
}

.login-page__card :deep(.q-field) {
  border-radius: 16px;
}

.login-page__card :deep(.q-field__control) {
  min-height: 46px;
  background: var(--surface-raised);
}

.login-page__card :deep(.q-field__label),
.login-page__card :deep(.q-field__native),
.login-page__card :deep(.q-field__input) {
  color: var(--text-main);
  font-size: 0.98rem;
}

.login-page__card :deep(.q-field__native),
.login-page__card :deep(.q-field__input) {
  -webkit-text-fill-color: var(--text-main);
  caret-color: var(--text-main);
}

.login-page__card :deep(.q-field__bottom) {
  padding-top: 8px;
}

.login-page__card :deep(.q-field__messages) {
  color: var(--text-muted);
  font-size: 0.86rem;
}

.login-page__card .q-btn {
  align-self: stretch;
  min-height: 44px;
  padding-inline: 16px;
  border-radius: 14px;
  font-weight: 600;
  letter-spacing: -0.01em;
}

@media (max-width: 720px) {
  .login-page {
    width: 100%;
    padding: 20px;
    gap: 14px;
  }

  .login-page__header {
    gap: 8px;
  }

  .login-page__meta,
  .login-page__card {
    max-width: none;
    width: 100%;
  }

  .login-page__card {
    padding: 0;
  }
}
</style>
