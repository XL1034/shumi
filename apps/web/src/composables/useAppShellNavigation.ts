/**
 * Composable навигации в оболочке приложения.
 * Отслеживает активный маршрут, управляет мобильным меню и breadcrumb-заголовком.
 */

import { computed, ref, watch, type Ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useI18n } from 'vue-i18n';
import type { RecentTrack } from '@shumi/shared';
import { useAppSettingsStore } from 'src/stores/appSettings';
import { useAuthStore } from 'src/stores/auth';
import { useCollectionsStore } from 'src/stores/collections';
import { useFolderBrowserStore } from 'src/stores/folderBrowser';
import { isSettingsCategoryId, settingsCategories } from 'src/components/settings/settingsCategories';
import {
  filterRecentTracksBySlice,
  isRecentSliceId,
  type RecentSliceId,
} from 'src/utils/recent';

export function useAppShellNavigation(recentTracks: Ref<RecentTrack[]>) {
  const route = useRoute();
  const router = useRouter();
  const { t } = useI18n();
  const appSettings = useAppSettingsStore();
  const auth = useAuthStore();
  const collections = useCollectionsStore();
  const folderBrowser = useFolderBrowserStore();

  const searchQueryInput = ref(typeof route.query.q === 'string' ? route.query.q : '');
  const searchHistory = computed(() => appSettings.searchHistory);
  const modes = computed(() => [
    { to: '/', icon: 'folder_open', label: t('nav.folders'), active: route.path === '/' },
    { to: '/collections', icon: 'star_outline', label: t('nav.collections'), active: route.path.startsWith('/collections') },
    { to: '/recent', icon: 'history', label: t('nav.recent'), active: route.path.startsWith('/recent') },
    { to: '/settings', icon: 'settings', label: t('nav.settings'), active: route.path.startsWith('/settings') },
  ]);
  const isFolderMode = computed(() => route.path === '/');
  const isCollectionsMode = computed(() => route.path.startsWith('/collections'));
  const isSearchMode = computed(() => route.path.startsWith('/search'));
  const isRecentMode = computed(() => route.path.startsWith('/recent'));

  const activeCollectionId = computed(() => {
    const value = Number.parseInt(String(route.query.collectionId ?? ''), 10);
    return Number.isInteger(value) && value > 0 ? value : collections.items[0]?.id ?? null;
  });

  const activeSettingsCategory = computed<string>(() => {
    const category = typeof route.query.category === 'string' ? route.query.category : settingsCategories[0].id;
    return isSettingsCategoryId(category) ? category : settingsCategories[0].id;
  });

  const activeRecentSlice = computed<RecentSliceId>(() => {
    const slice = typeof route.query.slice === 'string' ? route.query.slice : 'all';
    return isRecentSliceId(slice) ? slice : 'all';
  });

  const collectionSidebarItems = computed(() => collections.items.map((collection) => ({
    id: collection.id,
    label: collection.name,
    meta: t('layout.tracksCount', { count: collection.trackCount }),
  })));

  const recentSliceEntries = computed(() => {
    const entries: Array<{ id: RecentSliceId; label: string; count: number }> = [
      { id: 'all', label: t('recent.sliceAll'), count: recentTracks.value.length },
      { id: 'today', label: t('recent.sliceToday'), count: filterRecentTracksBySlice(recentTracks.value, 'today').length },
      { id: 'yesterday', label: t('recent.sliceYesterday'), count: filterRecentTracksBySlice(recentTracks.value, 'yesterday').length },
      { id: 'last7', label: t('recent.sliceLast7'), count: filterRecentTracksBySlice(recentTracks.value, 'last7').length },
      { id: 'last30', label: t('recent.sliceLast30'), count: filterRecentTracksBySlice(recentTracks.value, 'last30').length },
    ];

    return entries.filter((entry) => entry.id === 'all' || entry.count > 0);
  });

  const recentSliceSidebarItems = computed(() => recentSliceEntries.value.map((entry) => ({
    id: entry.id,
    label: entry.label,
    meta: t('recent.trackCount', { count: entry.count }),
  })));

  const settingsSidebarItems = computed(() => settingsCategories.map((category) => ({
    id: category.id,
    label: t(category.labelKey),
    icon: category.icon,
  })));

  function pushSearchHistory(query: string): void {
    const normalized = query.trim();

    if (normalized.length === 0) {
      return;
    }

    void appSettings.pushSearchHistory(normalized);
  }

  function commitSearch(query: string): void {
    const normalized = query.trim();
    pushSearchHistory(normalized);
    searchQueryInput.value = normalized;
    void router.push({ path: '/search', query: normalized.length > 0 ? { q: normalized } : {} });
  }

  function selectCollection(collectionId: number): void {
    void router.push({ path: '/collections', query: { collectionId: String(collectionId) } });
  }

  function selectRecentSlice(slice: RecentSliceId): void {
    void router.push({ path: '/recent', query: slice === 'all' ? {} : { slice } });
  }

  function selectSettingsCategory(category: string): void {
    void router.push({ path: '/settings', query: { category } });
  }

  function handleSettingsSidebarSelect(category: string | number): void {
    if (typeof category === 'string') {
      selectSettingsCategory(category);
    }
  }

  async function handleLogout(): Promise<void> {
    await auth.logout();
    await router.replace('/login');
  }

  async function handleFolderTreeSelect(folderPath: string): Promise<void> {
    await folderBrowser.selectFolder(folderPath);
  }

  watch(
    () => route.query.q,
    (query) => {
      searchQueryInput.value = typeof query === 'string' ? query : '';
    },
  );

  return {
    searchQueryInput,
    searchHistory,
    modes,
    isFolderMode,
    isCollectionsMode,
    isSearchMode,
    isRecentMode,
    activeCollectionId,
    activeSettingsCategory,
    activeRecentSlice,
    collectionSidebarItems,
    recentSliceSidebarItems,
    settingsSidebarItems,
    commitSearch,
    selectCollection,
    selectRecentSlice,
    handleSettingsSidebarSelect,
    handleLogout,
    handleFolderTreeSelect,
  };
}
