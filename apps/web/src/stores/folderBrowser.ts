/**
 * Стор браузера папок музыкальной библиотеки.
 * Управляет деревом папок, выбранной папкой, треками в ней,
 * и запускает/отслеживает ресканирование через useRescanPoller.
 */

import { computed, ref } from 'vue';
import { defineStore } from 'pinia';
import type {
  FolderNode,
  FolderTracksQuery,
  FolderTracksResponse,
  FolderTreeResponse,
  FolderTrack,
  RescanLibraryRequest,
} from '@shumi/shared';
import { api } from 'boot/axios';
import { useAppSettingsStore } from 'src/stores/appSettings';
import { usePlayerStore } from 'src/stores/player';
import { useRescanPoller } from 'src/composables/useRescanPoller';

export const useFolderBrowserStore = defineStore('folderBrowser', () => {
  const appSettings = useAppSettingsStore();
  const player = usePlayerStore();
  const { rescanStatus, fetchRescanStatus, waitForRescanToFinish, syncRescanState } = useRescanPoller();
  const tracksCache = new Map<string, FolderTrack[]>();
  let tracksRequestToken = 0;

  const folderRoots = ref<FolderNode[]>([]);
  const folderLoading = ref(false);
  const folderLoadError = ref(false);
  const treeRefreshLoading = ref(false);
  const selectedFolderPath = ref<string | null>(null);
  const expandedPaths = ref(new Set<string>());
  const tracks = ref<FolderTrack[]>([]);
  const tracksLoading = ref(false);
  const tracksLoadError = ref(false);
  const pendingRevealTrackPath = ref<string | null>(null);
  const initialized = ref(false);
  const persistTreeState = computed(() => appSettings.persistFolderTreeState);
  const isRescanning = computed(() => rescanStatus.value?.active === true);

  function findNodePath(nodes: FolderNode[], targetPath: string, branch: string[] = []): string[] | null {
    for (const node of nodes) {
      const nextBranch = [...branch, node.path];

      if (node.path === targetPath) {
        return nextBranch;
      }

      const childBranch = findNodePath(node.children, targetPath, nextBranch);

      if (childBranch !== null) {
        return childBranch;
      }
    }

    return null;
  }

  function findNodeByPath(nodes: FolderNode[], targetPath: string): FolderNode | null {
    for (const node of nodes) {
      if (node.path === targetPath) {
        return node;
      }

      const childMatch = findNodeByPath(node.children, targetPath);

      if (childMatch !== null) {
        return childMatch;
      }
    }

    return null;
  }

  function collectNodePaths(node: FolderNode): string[] {
    return [node.path, ...node.children.flatMap((child) => collectNodePaths(child))];
  }

  function findDefaultFolder(nodes: FolderNode[]): FolderNode | null {
    return nodes.find(node => !node.unavailable) ?? null;
  }

  function loadBrowserFoldersState(): { selectedFolderPath: string | null; expandedPaths: string[] } | null {
    if (!persistTreeState.value) {
      return null;
    }

    return {
      selectedFolderPath: appSettings.browserSelectedFolderPath,
      expandedPaths: appSettings.browserExpandedPaths,
    };
  }

  function saveBrowserFoldersState(): void {
    if (!persistTreeState.value) {
      return;
    }

    void appSettings.setBrowserFoldersState({
      selectedFolderPath: selectedFolderPath.value,
      expandedPaths: [...expandedPaths.value],
    });
  }

  function setPersistTreeState(nextValue: boolean): void {
    if (!nextValue) {
      void appSettings.saveSettings({
        persistFolderTreeState: false,
        browserSelectedFolderPath: null,
        browserExpandedPaths: [],
      });
      return;
    }

    void appSettings.saveSettings({
      persistFolderTreeState: true,
      browserSelectedFolderPath: selectedFolderPath.value,
      browserExpandedPaths: [...expandedPaths.value],
    });
  }

  function getParentFolderPath(trackPath: string): string {
    const normalizedPath = trackPath.trim().replace(/\/+$/, '');
    const lastSeparatorIndex = normalizedPath.lastIndexOf('/');
    return lastSeparatorIndex > 0 ? normalizedPath.slice(0, lastSeparatorIndex) : '/';
  }

  function replaceTrackInList(list: FolderTrack[], updatedTrack: FolderTrack): FolderTrack[] {
    return list.map((track) => (track.path === updatedTrack.path ? { ...track, ...updatedTrack } : track));
  }

  const selectedFolderName = computed(() => {
    if (selectedFolderPath.value === null) {
      return null;
    }

    return findNodeByPath(folderRoots.value, selectedFolderPath.value)?.name ?? null;
  });

  const displayFolderPath = computed(() => {
    if (selectedFolderPath.value === null) {
      return '—';
    }

    const normalizedPath = selectedFolderPath.value;
    const isAbsolute = normalizedPath.startsWith('/');
    const segments = normalizedPath.split('/').filter((segment) => segment.length > 0);

    if (segments.length <= 5) {
      return normalizedPath;
    }

    const head = segments.slice(0, 3);
    const tail = segments.slice(-2);
    return `${isAbsolute ? '/' : ''}${head.join('/')}/…/${tail.join('/')}`;
  });

  async function loadTracks(folderPath: string, options?: { force?: boolean }): Promise<void> {
    if (options?.force !== true) {
      const cachedTracks = tracksCache.get(folderPath);

      if (cachedTracks !== undefined) {
        tracks.value = cachedTracks;
        tracksLoadError.value = false;
        return;
      }
    }

    const requestToken = ++tracksRequestToken;
    tracksLoading.value = true;
    tracksLoadError.value = false;

    try {
      const response = await api.get<FolderTracksResponse>('/folders/tracks', {
        params: {
          path: folderPath,
        } satisfies FolderTracksQuery,
      });

      tracksCache.set(folderPath, response.data.tracks);

      if (requestToken === tracksRequestToken) {
        tracks.value = response.data.tracks;
      }
    } catch (error) {
      console.error(error);

      if (requestToken === tracksRequestToken) {
        tracks.value = [];
        tracksLoadError.value = true;
      }
    } finally {
      if (requestToken === tracksRequestToken) {
        tracksLoading.value = false;
      }
    }
  }

  function updateCachedTrack(updatedTrack: FolderTrack): void {
    for (const [folderPath, cachedTracks] of tracksCache.entries()) {
      if (cachedTracks.some((track) => track.path === updatedTrack.path)) {
        tracksCache.set(folderPath, replaceTrackInList(cachedTracks, updatedTrack));
      }
    }

    tracks.value = replaceTrackInList(tracks.value, updatedTrack);
  }

  async function selectFolder(folderPath: string): Promise<void> {
    if (findNodeByPath(folderRoots.value, folderPath)?.unavailable) return;
    selectedFolderPath.value = folderPath;
    const branch = findNodePath(folderRoots.value, folderPath) ?? [folderPath];
    expandedPaths.value = new Set([...expandedPaths.value, ...branch]);
    saveBrowserFoldersState();
    await loadTracks(folderPath);
  }

  function toggleFolder(folderPath: string): void {
    const nextExpandedPaths = new Set(expandedPaths.value);

    if (nextExpandedPaths.has(folderPath)) {
      const targetNode = findNodeByPath(folderRoots.value, folderPath);

      if (targetNode !== null) {
        for (const path of collectNodePaths(targetNode)) {
          nextExpandedPaths.delete(path);
        }
      } else {
        nextExpandedPaths.delete(folderPath);
      }
    } else {
      const branch = findNodePath(folderRoots.value, folderPath) ?? [folderPath];

      for (const path of branch) {
        nextExpandedPaths.add(path);
      }
    }

    expandedPaths.value = nextExpandedPaths;
    saveBrowserFoldersState();
  }

  async function loadFolders(force = false): Promise<void> {
    if (initialized.value && !force) {
      return;
    }

    folderLoading.value = true;
    folderLoadError.value = false;

    try {
      const response = await api.get<FolderTreeResponse>('/folders/tree');
      folderRoots.value = response.data.roots;
      const persistedState = loadBrowserFoldersState();
      const savedPath = persistedState?.selectedFolderPath;
      function available(path: string) {
        const node = findNodeByPath(response.data.roots, path);
        return node !== null && !node.unavailable;
      }
      const persistedSelectedFolderPath = savedPath && available(savedPath) ? savedPath : null;
      const playbackContextPath =
        player.contextLabel.trim().startsWith('/') && available(player.contextLabel)
          ? player.contextLabel
          : null;
      const fallbackFolderPath = findDefaultFolder(response.data.roots)?.path ?? null;
      const initialFolderPath = persistedSelectedFolderPath ?? playbackContextPath ?? fallbackFolderPath;

      expandedPaths.value = new Set(
        (persistedState?.expandedPaths ?? []).filter((path) => findNodeByPath(response.data.roots, path) !== null),
      );

      if (initialFolderPath !== null) {
        await selectFolder(initialFolderPath);
      } else {
        selectedFolderPath.value = null;
        tracksRequestToken++;
        tracks.value = [];
      }

      initialized.value = true;
    } catch (error) {
      console.error(error);
      folderLoadError.value = true;
    } finally {
      folderLoading.value = false;
    }
  }

  async function stopRescan(): Promise<void> {
    await api.post('/library/rescan/stop');
    await syncRescanState();
  }

  async function refreshLibraryTree(): Promise<void> {
    if (treeRefreshLoading.value) {
      return;
    }

    treeRefreshLoading.value = true;
    folderLoadError.value = false;

    try {
      const currentStatus = await fetchRescanStatus();

      if (!currentStatus.active) {
        await api.post('/library/rescan', {} satisfies RescanLibraryRequest);
        rescanStatus.value = {
          ...currentStatus,
          active: true,
          phase: 'counting',
          startedAt: new Date().toISOString(),
          finishedAt: null,
          error: null,
        };
      }

      const finalStatus = await waitForRescanToFinish();

      if (finalStatus?.phase === 'failed') {
        throw new Error(finalStatus.error ?? 'Library rescan failed');
      }

      if (finalStatus?.phase !== 'stopped') {
        tracksCache.clear();
        initialized.value = false;
        await loadFolders(true);
      }
    } catch (error) {
      console.error(error);
      folderLoadError.value = true;
      throw error;
    } finally {
      treeRefreshLoading.value = false;
    }
  }

  async function revealTrackInBrowser(trackPath: string): Promise<void> {
    const normalizedTrackPath = trackPath.trim();

    if (normalizedTrackPath.length === 0) {
      return;
    }

    if (!initialized.value) {
      await loadFolders(true);
    }

    pendingRevealTrackPath.value = normalizedTrackPath;

    const folderPath = getParentFolderPath(normalizedTrackPath);
    await selectFolder(folderPath);
  }

  function clearPendingRevealTrackPath(trackPath?: string): void {
    if (trackPath === undefined || pendingRevealTrackPath.value === trackPath) {
      pendingRevealTrackPath.value = null;
    }
  }

  return {
    folderRoots,
    folderLoading,
    folderLoadError,
    treeRefreshLoading,
    isRescanning,
    rescanStatus,
    selectedFolderPath,
    selectedFolderName,
    displayFolderPath,
    expandedPaths,
    tracks,
    tracksLoading,
    tracksLoadError,
    pendingRevealTrackPath,
    persistTreeState,
    collectNodePaths,
    findNodeByPath,
    loadFolders,
    loadTracks,
    refreshLibraryTree,
    syncRescanState,
    stopRescan,
    revealTrackInBrowser,
    clearPendingRevealTrackPath,
    setPersistTreeState,
    selectFolder,
    updateCachedTrack,
    toggleFolder,
  };
});
