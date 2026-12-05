<template>
  <div class="app-shell">
    <div class="app-shell__frame">
      <q-splitter
        v-model="leftPanelWidth"
        unit="px"
        :limits="LEFT_PANEL_LIMITS"
        class="app-shell__splitter shell-splitter"
        separator-class="shell-splitter__separator"
      >
        <template #before>
          <aside class="shell-panel shell-panel--left">
            <section class="nav-panel">
              <div class="nav-panel__brand">
                <ShumiLogo :inverse="isDarkTheme" size="small" />
              </div>

              <div class="nav-panel__top">
                <AppSearchBox
                  v-model="searchQueryInput"
                  :placeholder="t('layout.searchTracksOrFolders')"
                  @commit="commitSearch"
                />
              </div>

              <AppModeToolbar
                :modes="modes"
                :logout-label="t('auth.logoutAction')"
                @select="router.push($event)"
                @logout="handleLogout"
              />

              <AppSidebarContent
                :is-folder-mode="isFolderMode"
                :is-collections-mode="isCollectionsMode"
                :is-search-mode="isSearchMode"
                :is-recent-mode="isRecentMode"
                :folder-roots="folderBrowser.folderRoots"
                :selected-folder-path="folderBrowser.selectedFolderPath"
                :expanded-paths="folderBrowser.expandedPaths"
                :collection-sidebar-items="collectionSidebarItems"
                :active-collection-id="activeCollectionId"
                :collection-drop-target-id="collectionDropTargetId"
                :search-history="searchHistory"
                :recent-slice-sidebar-items="recentSliceSidebarItems"
                :active-recent-slice="activeRecentSlice"
                :settings-sidebar-items="settingsSidebarItems"
                :active-settings-category="activeSettingsCategory"
                :collections-title="t('nav.collections')"
                :search-title="t('nav.search')"
                :recent-queries-label="t('nav.recentQueries')"
                :recent-title="t('recent.slicesTitle')"
                :settings-title="t('nav.settings')"
                @toggle-folder="folderBrowser.toggleFolder"
                @select-folder="handleFolderTreeSelect"
                @select-collection="selectCollection"
                @dragover-collection-item="handleCollectionSidebarDragOver"
                @drop-on-collection-item="handleCollectionSidebarDrop"
                @commit-search="commitSearch"
                @select-recent-slice="selectRecentSlice"
                @select-settings-category="handleSettingsSidebarSelect"
              />
            </section>
          </aside>
        </template>

        <template #separator>
          <div class="shell-splitter__handle" />
        </template>

        <template #after>
          <q-splitter
            v-model="queuePanelWidth"
            reverse
            unit="px"
            :limits="QUEUE_PANEL_LIMITS"
            class="app-shell__splitter shell-splitter shell-splitter--inner"
            separator-class="shell-splitter__separator"
          >
            <template #before>
              <main ref="contentPanelElement" class="shell-panel shell-panel--content">
                <router-view />
              </main>
            </template>

            <template #separator>
              <div class="shell-splitter__handle" />
            </template>

            <template #after>
              <aside class="shell-panel shell-panel--queue">
                <QueueSidebar />
              </aside>
            </template>
          </q-splitter>
        </template>
      </q-splitter>
    </div>

    <PlaybackBar
      :celebration-id="listenCelebrationId"
      :celebration-strength="listenCelebrationStrength"
    />
    <span class="app-build-stamp" aria-label="Версия сборки">
      v{{ buildVersion }} · {{ buildId }}
    </span>
    <AppAudioController @recent-history-updated="handleRecentHistoryUpdated" />
    <QueueReplacementDialog />
    <TrackTagsDialog />
    <MediaMenuHost />
  </div>
</template>

<script setup lang="ts">
import MediaMenuHost from 'src/components/context/MediaMenuHost.vue';
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRouter, useRoute } from 'vue-router';
import { useI18n } from 'vue-i18n';
import type { FolderTrack, RecentTrack } from '@shumi/shared';
import { api } from 'boot/axios';
import AppAudioController from 'src/components/layout/AppAudioController.vue';
import AppModeToolbar from 'src/components/layout/AppModeToolbar.vue';
import AppSearchBox from 'src/components/layout/AppSearchBox.vue';
import AppSidebarContent from 'src/components/layout/AppSidebarContent.vue';
import PlaybackBar from 'src/components/PlaybackBar.vue';
import QueueSidebar from 'src/components/QueueSidebar.vue';
import QueueReplacementDialog from 'src/components/dialogs/QueueReplacementDialog.vue';
import TrackTagsDialog from 'src/components/dialogs/TrackTagsDialog.vue';
import ShumiLogo from 'src/components/brand/ShumiLogo.vue';
import { useAppShellNavigation } from 'src/composables/useAppShellNavigation';
import { useAppSettingsStore } from 'src/stores/appSettings';
import { useCollectionsStore } from 'src/stores/collections';
import { useFavoritesStore } from 'src/stores/favorites';
import { useFolderBrowserStore } from 'src/stores/folderBrowser';
import { useKeyboardPanelStore } from 'src/stores/keyboardPanel';
import { useThemeStore } from 'src/stores/theme';
import { dedupeRecentTracks, notifyRecentHistoryUpdated } from 'src/utils/recent';

const route = useRoute();
const router = useRouter();
const { t } = useI18n();
const appSettings = useAppSettingsStore();
const collections = useCollectionsStore();
const folderBrowser = useFolderBrowserStore();
const keyboardPanel = useKeyboardPanelStore();
const favorites = useFavoritesStore();
const theme = useThemeStore();
const isDarkTheme = computed(() => {
  const color = theme.activeTheme.panelBg.replace('#', '');
  const red = Number.parseInt(color.slice(0, 2), 16);
  const green = Number.parseInt(color.slice(2, 4), 16);
  const blue = Number.parseInt(color.slice(4, 6), 16);

  return (red * 299 + green * 587 + blue * 114) / 1000 < 150;
});
const buildVersion = process.env.APP_VERSION;
const buildId = process.env.BUILD_ID;

const contentPanelElement = ref<HTMLElement | null>(null);
const recentTracks = ref<RecentTrack[]>([]);
const collectionDropTargetId = ref<number | null>(null);
const leftPanelWidth = ref(248);
const queuePanelWidth = ref(264);
const leftPanelWidthSaveHandle = ref<number | null>(null);
const queuePanelWidthSaveHandle = ref<number | null>(null);
const listenCelebrationId = ref(0);
const listenCelebrationStrength = ref(1);
const LEFT_PANEL_LIMITS: [number, number] = [208, 420];
const QUEUE_PANEL_LIMITS: [number, number] = [228, 420];

const {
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
} = useAppShellNavigation(recentTracks);

function clampSplitterWidth(value: number, fallback: number, limits: [number, number]): number {
  if (!Number.isFinite(value)) {
    return fallback;
  }

  return Math.min(limits[1], Math.max(limits[0], Math.round(value)));
}

function scheduleLeftPanelWidthSave(value: number): void {
  if (typeof window === 'undefined') {
    return;
  }

  if (leftPanelWidthSaveHandle.value !== null) {
    window.clearTimeout(leftPanelWidthSaveHandle.value);
  }

  leftPanelWidthSaveHandle.value = window.setTimeout(() => {
    leftPanelWidthSaveHandle.value = null;
    void appSettings.setLeftPanelWidth(value);
  }, 180);
}

function scheduleQueuePanelWidthSave(value: number): void {
  if (typeof window === 'undefined') {
    return;
  }

  if (queuePanelWidthSaveHandle.value !== null) {
    window.clearTimeout(queuePanelWidthSaveHandle.value);
  }

  queuePanelWidthSaveHandle.value = window.setTimeout(() => {
    queuePanelWidthSaveHandle.value = null;
    void appSettings.setQueuePanelWidth(value);
  }, 180);
}

async function loadCollections(): Promise<void> {
  await collections.load();
}

async function loadRecent(): Promise<void> {
  const response = await api.get<{ tracks: RecentTrack[] }>('/recent', {
    params: { limit: 200 },
  });
  recentTracks.value = dedupeRecentTracks(response.data.tracks);
}

function hasCollectionDropPayload(dataTransfer: DataTransfer | null): boolean {
  if (dataTransfer === null) {
    return false;
  }

  return dataTransfer.types.includes('application/x-shumi-track');
}

function clearCollectionDropTarget(): void {
  collectionDropTargetId.value = null;
}

function handleCollectionSidebarDragOver(payload: { event: DragEvent; id: number }): void {
  if (!hasCollectionDropPayload(payload.event.dataTransfer)) {
    clearCollectionDropTarget();
    return;
  }

  collectionDropTargetId.value = payload.id;
}

async function handleCollectionSidebarDrop(payload: { event: DragEvent; id: number }): Promise<void> {
  const trackPayload = payload.event.dataTransfer?.getData('application/x-shumi-track');
  clearCollectionDropTarget();

  if (!trackPayload) {
    return;
  }

  try {
    const track = JSON.parse(trackPayload) as FolderTrack;
    await collections.addTracks(payload.id, [track], 0);
  } catch (error) {
    console.error(error);
  }
}

function focusCenterPanel(): void {
  keyboardPanel.setActivePanel('center');
  contentPanelElement.value
    ?.querySelector<HTMLElement>('[data-panel-focus-default="center"]')
    ?.focus();
}

function focusRightPanel(): void {
  keyboardPanel.setActivePanel('right');
  document.querySelector<HTMLElement>('[data-panel-focus-default="right"]')?.focus();
}

function focusLeftPanel(): void {
  keyboardPanel.setActivePanel('left');
  document.querySelector<HTMLElement>('[data-panel-focus-default="left"]')?.focus();
}

function focusPanel(panel: 'left' | 'center' | 'right'): void {
  if (panel === 'left') {
    focusLeftPanel();
    return;
  }

  if (panel === 'center') {
    focusCenterPanel();
    return;
  }

  focusRightPanel();
}

function movePanelFocus(step: -1 | 1): void {
  const panels: Array<'left' | 'center' | 'right'> = ['left', 'center', 'right'];
  const currentIndex = panels.indexOf(keyboardPanel.activePanel);
  const nextIndex = Math.max(0, Math.min(currentIndex + step, panels.length - 1));
  focusPanel(panels[nextIndex] ?? 'center');
}

function handleGlobalHotkeys(event: KeyboardEvent): void {
  const target = event.target;

  if (target instanceof HTMLElement && target.closest('[role="menu"]')) return;

  if (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement ||
    (target instanceof HTMLElement && (target.isContentEditable || target.closest('[contenteditable="true"]') !== null))
  ) {
    return;
  }

  if (event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey && event.key === 'ArrowLeft') {
    event.preventDefault();
    movePanelFocus(-1);
    return;
  }

  if (event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey && event.key === 'ArrowRight') {
    event.preventDefault();
    movePanelFocus(1);
    return;
  }

  if (event.ctrlKey && !event.altKey && !event.metaKey && !event.shiftKey && ['1', '2', '3'].includes(event.key)) {
    event.preventDefault();
    focusPanel(event.key === '1' ? 'left' : event.key === '2' ? 'center' : 'right');
  }
}

async function handleRecentHistoryUpdated(_personalScore: number, celebrationStrength: number): Promise<void> {
  if (celebrationStrength > 0) {
    listenCelebrationStrength.value = celebrationStrength;
    listenCelebrationId.value += 1;
  }
  await loadRecent();
  notifyRecentHistoryUpdated();
}

watch(
  leftPanelWidth,
  (value) => {
    scheduleLeftPanelWidthSave(clampSplitterWidth(value, 248, LEFT_PANEL_LIMITS));
  },
);

watch(
  queuePanelWidth,
  (value) => {
    scheduleQueuePanelWidthSave(clampSplitterWidth(value, 264, QUEUE_PANEL_LIMITS));
  },
);

watch(
  () => route.fullPath,
  (fullPath) => {
    void appSettings.setLastRoute(fullPath);
  },
);

onMounted(async () => {
  await appSettings.initialize();
  await theme.initializeTheme();
  leftPanelWidth.value = clampSplitterWidth(appSettings.leftPanelWidth, 248, LEFT_PANEL_LIMITS);
  queuePanelWidth.value = clampSplitterWidth(appSettings.queuePanelWidth, 264, QUEUE_PANEL_LIMITS);
  window.addEventListener('keydown', handleGlobalHotkeys);
  window.addEventListener('dragend', clearCollectionDropTarget);

  await Promise.all([
    folderBrowser.loadFolders(true),
    favorites.load(),
    loadRecent(),
  ]);
  await loadCollections();
});

onBeforeUnmount(() => {
  window.removeEventListener('keydown', handleGlobalHotkeys);
  window.removeEventListener('dragend', clearCollectionDropTarget);

  if (leftPanelWidthSaveHandle.value !== null) {
    window.clearTimeout(leftPanelWidthSaveHandle.value);
  }

  if (queuePanelWidthSaveHandle.value !== null) {
    window.clearTimeout(queuePanelWidthSaveHandle.value);
  }
});
</script>
