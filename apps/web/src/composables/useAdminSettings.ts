/**
 * Composable для страницы администратора.
 * Управляет корнями библиотеки, пользователями, сессиями, слушателями
 * и ресканированием с toast-уведомлениями через Quasar.
 */

import { ref } from 'vue';
import { useQuasar } from 'quasar';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';
import type {
  LibraryRescanStatus,
  MusicRoot,
  MusicRootsResponse,
  RemoveMusicRootRequest,
  UpdateMusicRootRequest,
} from '@shumi/shared';
import { api } from 'boot/axios';
import type {
  AdminListenerEntry,
  AdminSessionEntry,
  AuthUser,
} from 'src/components/settings/admin/types';
import { useAuthStore } from 'src/stores/auth';
import { useFolderBrowserStore } from 'src/stores/folderBrowser';
import { useServerSettingsStore } from 'src/stores/serverSettings';

interface AuthUsersResponse {
  users: AuthUser[];
}

interface CreateAuthUserRequest {
  username: string;
  password: string;
  isAdmin: boolean;
}

interface UpdateAuthUserRequest {
  id: number;
  username: string;
  isAdmin: boolean;
}

interface UpdateAuthUserPasswordRequest {
  id: number;
  newPassword: string;
}

interface AdminSessionsResponse {
  sessions: AdminSessionEntry[];
}

interface AdminListenersResponse {
  listeners: AdminListenerEntry[];
}

export function useAdminSettings() {
  const $q = useQuasar();
  const { t } = useI18n();
  const router = useRouter();
  const auth = useAuthStore();
  const folderBrowser = useFolderBrowserStore();
  const serverSettings = useServerSettingsStore();

  // --- Состояние ---

  const musicRoots = ref<MusicRoot[]>([]);
  const newRootPath = ref('');
  const editingRootPath = ref<string | null>(null);
  const editingRootLabel = ref('');
  const removeRootDialogOpen = ref(false);
  const pendingRemoveRoot = ref<MusicRoot | null>(null);

  const authUsers = ref<AuthUser[]>([]);
  const editingUserId = ref<number | null>(null);
  const editingUsername = ref('');
  const editingUserPassword = ref('');
  const editingUserIsAdmin = ref(false);
  const savingUser = ref(false);
  const creatingUser = ref(false);
  const newUsername = ref('');
  const newUserPassword = ref('');
  const newUserIsAdmin = ref(false);

  const adminSessions = ref<AdminSessionEntry[]>([]);
  const adminListeners = ref<AdminListenerEntry[]>([]);

  // Функция управления toast-уведомлением о ресканировании (обновляется вместо создания нового)
  let rescanNotification: ((properties?: Record<string, unknown>) => void) | null = null;

  // --- Корни музыкальной библиотеки ---

  async function loadMusicRoots(): Promise<void> {
    const response = await api.get<MusicRootsResponse>('/music-roots');
    musicRoots.value = response.data.roots;
  }

  async function addRoot(): Promise<void> {
    if (newRootPath.value.trim().length === 0) {
      return;
    }

    await api.post<MusicRootsResponse>('/music-roots', {
      path: newRootPath.value.trim(),
    });
    newRootPath.value = '';
    await loadMusicRoots();
    await folderBrowser.loadFolders(true);
  }

  function startRootEditing(root: MusicRoot): void {
    editingRootPath.value = root.path;
    editingRootLabel.value = root.label;
  }

  function startRootEditingByPath(path: string): void {
    const root = musicRoots.value.find((entry) => entry.path === path);

    if (root !== undefined) {
      startRootEditing(root);
    }
  }

  function cancelRootEditing(): void {
    editingRootPath.value = null;
    editingRootLabel.value = '';
  }

  async function renameRoot(path: string): Promise<void> {
    const label = editingRootLabel.value.trim();

    if (label.length === 0) {
      return;
    }

    await api.patch<MusicRootsResponse>('/music-roots', {
      path,
      label,
    } satisfies UpdateMusicRootRequest);
    cancelRootEditing();
    await loadMusicRoots();
    await folderBrowser.loadFolders(true);
  }

  function promptRemoveRoot(root: MusicRoot): void {
    pendingRemoveRoot.value = root;
    removeRootDialogOpen.value = true;
  }

  function promptRemoveRootByPath(path: string): void {
    const root = musicRoots.value.find((entry) => entry.path === path);

    if (root !== undefined) {
      promptRemoveRoot(root);
    }
  }

  async function confirmRemoveRoot(): Promise<void> {
    const path = pendingRemoveRoot.value?.path;

    if (path === undefined) {
      return;
    }

    await api.delete<MusicRootsResponse>('/music-roots', {
      data: {
        path,
      } satisfies RemoveMusicRootRequest,
    });

    if (editingRootPath.value === path) {
      cancelRootEditing();
    }

    removeRootDialogOpen.value = false;
    pendingRemoveRoot.value = null;
    await loadMusicRoots();
    await folderBrowser.loadFolders(true);
  }

  // --- Пользователи ---

  async function loadUsers(): Promise<void> {
    if (!auth.currentUser?.isAdmin) {
      authUsers.value = [];
      return;
    }

    const response = await api.get<AuthUsersResponse>('/auth/users');
    authUsers.value = response.data.users;
  }

  function startUserEditing(user: AuthUser): void {
    editingUserId.value = user.id;
    editingUsername.value = user.username;
    editingUserPassword.value = '';
    editingUserIsAdmin.value = user.isAdmin;
  }

  function startUserEditingById(userId: number): void {
    const user = authUsers.value.find((entry) => entry.id === userId);

    if (user !== undefined) {
      startUserEditing(user);
    }
  }

  function cancelUserEditing(): void {
    editingUserId.value = null;
    editingUsername.value = '';
    editingUserPassword.value = '';
    editingUserIsAdmin.value = false;
  }

  async function createUser(): Promise<void> {
    const username = newUsername.value.trim();
    const password = newUserPassword.value.trim();

    if (username.length < 3) {
      $q.notify({ type: 'negative', message: t('auth.usernameRequired') });
      return;
    }

    if (password.length < 8) {
      $q.notify({ type: 'negative', message: t('auth.passwordHint') });
      return;
    }

    creatingUser.value = true;

    try {
      await api.post('/auth/users', {
        username,
        password,
        isAdmin: newUserIsAdmin.value,
      } satisfies CreateAuthUserRequest);
      newUsername.value = '';
      newUserPassword.value = '';
      newUserIsAdmin.value = false;
      await loadUsers();
      $q.notify({ type: 'positive', message: t('auth.createUserSuccess') });
    } catch (error) {
      console.error(error);
      $q.notify({ type: 'negative', message: t('auth.failed') });
    } finally {
      creatingUser.value = false;
    }
  }

  async function saveUser(userId: number): Promise<void> {
    const username = editingUsername.value.trim();
    const nextPassword = editingUserPassword.value.trim();
    const isCurrentUser = auth.currentUser?.id === userId;

    if (username.length < 3) {
      $q.notify({ type: 'negative', message: t('auth.usernameRequired') });
      return;
    }

    if (nextPassword.length > 0 && nextPassword.length < 8) {
      $q.notify({ type: 'negative', message: t('auth.passwordHint') });
      return;
    }

    savingUser.value = true;

    try {
      await api.patch('/auth/users', {
        id: userId,
        username,
        isAdmin: editingUserIsAdmin.value,
      } satisfies UpdateAuthUserRequest);

      if (nextPassword.length > 0) {
        await api.post('/auth/users/password', {
          id: userId,
          newPassword: nextPassword,
        } satisfies UpdateAuthUserPasswordRequest);

        if (isCurrentUser) {
          cancelUserEditing();
          auth.handleUnauthorized();
          $q.notify({ type: 'positive', message: t('auth.changePasswordSuccess') });
          await router.replace('/login');
          return;
        }
      }

      cancelUserEditing();

      if (isCurrentUser) {
        await auth.refreshStatus();
      } else {
        await loadUsers();
      }

      $q.notify({ type: 'positive', message: t('settings.userUpdated') });
    } catch (error) {
      console.error(error);
      $q.notify({ type: 'negative', message: t('auth.failed') });
    } finally {
      savingUser.value = false;
    }
  }

  // --- Мониторинг: сессии и слушатели ---

  async function loadAdminSessions(): Promise<void> {
    if (!auth.currentUser?.isAdmin) {
      adminSessions.value = [];
      return;
    }

    const response = await api.get<AdminSessionsResponse>('/admin/sessions');
    adminSessions.value = response.data.sessions;
  }

  async function loadAdminListeners(): Promise<void> {
    if (!auth.currentUser?.isAdmin) {
      adminListeners.value = [];
      return;
    }

    const response = await api.get<AdminListenersResponse>('/admin/listeners');
    adminListeners.value = response.data.listeners;
  }

  function formatAdminSessionMeta(session: AdminSessionEntry): string {
    const updatedAt = new Date(session.updatedAt);
    const expiresAt = new Date(session.expiresAt);

    return [
      `id ${session.sessionId.slice(0, 8)}`,
      Number.isNaN(updatedAt.getTime()) ? session.updatedAt : updatedAt.toLocaleString(),
      Number.isNaN(expiresAt.getTime())
        ? String(session.expiresAt)
        : `${t('settings.sessionExpiresAt')} ${expiresAt.toLocaleString()}`,
    ].join(' • ');
  }

  function formatAdminListenerMeta(listener: AdminListenerEntry): string {
    const updatedAt = new Date(listener.updatedAt);
    const updatedAtLabel = Number.isNaN(updatedAt.getTime())
      ? listener.updatedAt
      : updatedAt.toLocaleString();
    const trackLabel =
      listener.currentTrack === null
        ? t('settings.listenerNothingPlaying')
        : `${listener.currentTrack.artist || t('common.unknownArtist')} — ${listener.currentTrack.title}`;
    const contextLabel =
      listener.contextLabel.trim().length > 0 ? listener.contextLabel : t('layout.queue');

    return [trackLabel, contextLabel, updatedAtLabel].join(' • ');
  }

  // --- Ресканирование ---

  async function updateLyricsLookup(value: boolean): Promise<void> {
    try {
      await serverSettings.setLyricsLookupEnabled(value);
    } catch (error) {
      console.error(error);
      $q.notify({ type: 'negative', message: t('auth.failed') });
    }
  }

  async function updateFolderTopTracks(value: boolean): Promise<void> {
    try {
      await serverSettings.setFolderTopTracksEnabled(value);
    } catch (error) {
      console.error(error);
      $q.notify({ type: 'negative', message: t('auth.failed') });
    }
  }

  async function updateIframeEmbedding(value: boolean): Promise<void> {
    try {
      await serverSettings.setAllowIframeEmbedding(value);
    } catch (error) {
      console.error(error);
      $q.notify({ type: 'negative', message: t('auth.failed') });
    }
  }

  function escapeHtml(value: string): string {
    return value
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
      .replaceAll("'", '&#39;');
  }

  function formatRescanCaption(status: LibraryRescanStatus): string {
    if (status.phase === 'counting') {
      return t('settings.rescanCounting');
    }

    const progress =
      status.foldersTotal !== null && status.foldersTotal > 0
        ? `${Math.min(100, Math.round((status.foldersScanned / status.foldersTotal) * 100))}% • ${t(
            'settings.rescanProgress',
            {
              scanned: status.foldersScanned,
              total: status.foldersTotal,
              tracks: status.tracksProcessed,
            },
          )}`
        : t('settings.rescanProgressUnknownTotal', {
            scanned: status.foldersScanned,
            tracks: status.tracksProcessed,
          });

    if (status.currentPath === null) {
      return progress;
    }

    return `${progress}<br>${escapeHtml(status.currentPath)}`;
  }

  /** Синхронизирует toast-уведомление о ресканировании с текущим статусом. */
  function syncRescanNotification(status: LibraryRescanStatus | null): void {
    if (status === null || status.phase === 'idle') {
      return;
    }

    if (status.active) {
      const nextOptions = {
        actions: [
          {
            color: 'white',
            flat: true,
            label: t('settings.stopRescan'),
            noCaps: true,
            handler: () => {
              void stopRescan();
            },
          },
        ],
        classes: 'shumi-rescan-notify',
        group: false,
        timeout: 0,
        spinner: true,
        multiLine: true,
        html: true,
        color: 'primary',
        message: t('settings.rescanStarted'),
        caption: formatRescanCaption(status),
      };

      if (rescanNotification === null) {
        rescanNotification = $q.notify(nextOptions);
        return;
      }

      rescanNotification(nextOptions);
      return;
    }

    if (rescanNotification !== null) {
      if (status.phase === 'completed') {
        rescanNotification({
          classes: 'shumi-rescan-notify',
          group: false,
          timeout: 2500,
          spinner: false,
          icon: 'done',
          color: 'positive',
          multiLine: true,
          html: true,
          message: t('settings.rescanCompleted'),
          caption: formatRescanCaption(status),
        });
      } else if (status.phase === 'stopped') {
        rescanNotification({
          classes: 'shumi-rescan-notify',
          group: false,
          timeout: 2500,
          spinner: false,
          icon: 'stop_circle',
          color: 'warning',
          multiLine: true,
          html: true,
          message: t('settings.rescanStopped'),
          caption: formatRescanCaption(status),
        });
      } else if (status.phase === 'failed' || status.phase === 'partial') {
        rescanNotification({
          classes: 'shumi-rescan-notify',
          group: false,
          timeout: 5000,
          spinner: false,
          icon: 'warning',
          color: 'negative',
          multiLine: true,
          html: true,
          message: t(status.phase === 'partial' ? 'settings.rescanPartial' : 'settings.rescanFailed'),
          caption: status.error ?? t('settings.failedRescan'),
        });
      }

      rescanNotification = null;
      return;
    }

    if (status.phase === 'failed' || status.phase === 'partial') {
      $q.notify({
        classes: 'shumi-rescan-notify',
        group: false,
        timeout: 5000,
        spinner: false,
        icon: 'warning',
        color: 'negative',
        multiLine: true,
        html: true,
        message: t(status.phase === 'partial' ? 'settings.rescanPartial' : 'settings.rescanFailed'),
        caption: status.error ?? t('settings.failedRescan'),
      });
    }
  }

  async function stopRescan(): Promise<void> {
    try {
      await folderBrowser.stopRescan();
    } catch (error) {
      console.error(error);
    }
  }

  async function handleRescan(): Promise<void> {
    try {
      await folderBrowser.refreshLibraryTree();
    } catch {
      // Состояние ошибки уже отображается через syncRescanNotification
    }
  }

  /** Закрывает активное уведомление о ресканировании (вызывать при размонтировании). */
  function dismissRescanNotification(): void {
    rescanNotification?.();
    rescanNotification = null;
  }

  // --- Инициализация ---

  async function loadAll(): Promise<void> {
    await Promise.all([
      serverSettings.load(),
      loadMusicRoots(),
      folderBrowser.syncRescanState(),
      loadUsers(),
      loadAdminSessions(),
      loadAdminListeners(),
    ]);
  }

  return {
    // Состояние: корни
    musicRoots,
    newRootPath,
    editingRootPath,
    editingRootLabel,
    removeRootDialogOpen,
    pendingRemoveRoot,
    // Состояние: пользователи
    authUsers,
    editingUserId,
    editingUsername,
    editingUserPassword,
    editingUserIsAdmin,
    savingUser,
    creatingUser,
    newUsername,
    newUserPassword,
    newUserIsAdmin,
    // Состояние: мониторинг
    adminSessions,
    adminListeners,
    // Действия: корни
    addRoot,
    startRootEditingByPath,
    cancelRootEditing,
    renameRoot,
    promptRemoveRootByPath,
    confirmRemoveRoot,
    // Действия: пользователи
    startUserEditingById,
    cancelUserEditing,
    createUser,
    saveUser,
    // Действия: мониторинг
    formatAdminSessionMeta,
    formatAdminListenerMeta,
    // Действия: ресканирование
    syncRescanNotification,
    dismissRescanNotification,
    stopRescan,
    handleRescan,
    // Действия: настройки сервера
    updateIframeEmbedding,
    updateLyricsLookup,
    updateFolderTopTracks,
    // Загрузка всех данных
    loadAll,
  };
}
