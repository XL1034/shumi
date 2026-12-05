/**
 * Стор аутентификации.
 * Хранит текущего пользователя, статус входа и управляет сессией (login/logout/bootstrap).
 */

import { ref } from 'vue';
import { defineStore } from 'pinia';
import { api } from 'boot/axios';

interface AuthUser {
  id: number;
  username: string;
  isAdmin: boolean;
}

interface AuthStatusResponse {
  configured: boolean;
  authenticated: boolean;
  user: AuthUser | null;
}

interface LoginRequest {
  username: string;
  password: string;
}

interface BootstrapAuthRequest {
  bootstrapToken: string;
  username: string;
  password: string;
}

interface ChangePasswordRequest {
  currentPassword: string;
  newPassword: string;
}

export const useAuthStore = defineStore('auth', () => {
  const configured = ref(false);
  const authenticated = ref(false);
  const currentUser = ref<AuthUser | null>(null);
  const checked = ref(false);
  let pendingStatusRequest: Promise<AuthStatusResponse> | null = null;

  function applyStatus(status: AuthStatusResponse): AuthStatusResponse {
    configured.value = status.configured;
    authenticated.value = status.authenticated;
    currentUser.value = status.user;
    checked.value = true;
    return status;
  }

  async function fetchStatus(): Promise<AuthStatusResponse> {
    const response = await api.get<AuthStatusResponse>('/auth/status');
    return applyStatus(response.data);
  }

  async function ensureStatus(force = false): Promise<AuthStatusResponse> {
    if (!force && checked.value) {
      return {
        configured: configured.value,
        authenticated: authenticated.value,
        user: currentUser.value,
      };
    }

    if (pendingStatusRequest !== null) {
      return pendingStatusRequest;
    }

    pendingStatusRequest = fetchStatus();

    try {
      return await pendingStatusRequest;
    } finally {
      pendingStatusRequest = null;
    }
  }

  async function refreshStatus(): Promise<AuthStatusResponse> {
    return ensureStatus(true);
  }

  async function login(username: string, password: string): Promise<AuthStatusResponse> {
    const response = await api.post<AuthStatusResponse, { data: AuthStatusResponse }, LoginRequest>('/auth/login', {
      username,
      password,
    });

    return applyStatus(response.data);
  }

  async function bootstrap(username: string, password: string, bootstrapToken: string): Promise<AuthStatusResponse> {
    const response = await api.post<AuthStatusResponse, { data: AuthStatusResponse }, BootstrapAuthRequest>(
      '/auth/bootstrap',
      { username, password, bootstrapToken },
    );

    return applyStatus(response.data);
  }

  async function changePassword(currentPassword: string, newPassword: string): Promise<AuthStatusResponse> {
    const response = await api.post<AuthStatusResponse, { data: AuthStatusResponse }, ChangePasswordRequest>(
      '/auth/change-password',
      { currentPassword, newPassword },
    );

    return applyStatus(response.data);
  }

  async function logout(): Promise<void> {
    const response = await api.post<AuthStatusResponse>('/auth/logout');
    applyStatus(response.data);
  }

  function handleUnauthorized(): void {
    configured.value = true;
    authenticated.value = false;
    currentUser.value = null;
    checked.value = true;
  }

  return {
    configured,
    authenticated,
    currentUser,
    checked,
    ensureStatus,
    refreshStatus,
    login,
    bootstrap,
    changePassword,
    logout,
    handleUnauthorized,
  };
});
