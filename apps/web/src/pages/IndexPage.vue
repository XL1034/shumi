<template>
  <ContextTrackPageShell :menu="currentFolderMenu" :eyebrow="t('layout.filesystem')" :title="t('nav.folders')">
    <template #actions>
      <q-btn
        unelevated
        color="primary"
        icon="play_arrow"
        :label="t('player.play')"
        no-caps
        class="context-header__play"
        @click="playFolder"
      />
      <MediaMenuButton v-if="folderBrowser.selectedFolderPath" :menu="currentFolderMenu" />
    </template>

    <template #meta>
      <template v-for="(segment, index) in breadcrumbSegments" :key="`${segment.path}-${index}`">
        <button
          v-if="segment.clickable"
          type="button"
          class="context-header__crumb"
          v-context-menu="mediaMenus.folderMenu(segment.path, segment.label)"
          @click="openBreadcrumb(segment.path)"
        >
          {{ segment.label }}
        </button>
        <span v-else>{{ segment.label }}</span>
        <q-icon v-if="index < breadcrumbSegments.length - 1" name="chevron_right" />
      </template>
    </template>

    <template #hero>
      <ContextHero :menu="currentFolderMenu">
        <template #cover>
          <img
            v-if="heroTrack"
            :src="artworkUrl(heroTrack.artworkPath ?? heroTrack.path)"
            alt=""
            class="context-hero__cover"
          >
          <AlbumCoverDeck
            v-else-if="heroFolderCards.length > 0"
            v-model="selectedHeroFolderPath"
            class="context-hero__cover context-hero__cover-stack"
            :cards="heroFolderCards"
            @open="openFolder"
          />
          <div v-else class="context-hero__cover context-hero__cover--empty" />
        </template>
        <h1 class="context-hero__title">
          {{ folderTitle }}
        </h1>
        <div class="context-hero__meta">
          {{ folderSubtitle }}
        </div>
      </ContextHero>
    </template>

    <q-tabs
      v-if="childFolders.length > 0 || serverSettings.folderTopTracksEnabled"
      v-model="activeFolderTab"
      dense
      no-caps
      align="left"
      active-color="primary"
      indicator-color="primary"
      class="folder-context-tabs"
    >
      <q-tab name="folders" :label="t('page.subfoldersTitle')" />
      <q-tab v-if="childFolders.length > 0" name="tracks" :label="t('page.allTracksTitle')" />
      <q-tab v-if="serverSettings.folderTopTracksEnabled" name="top" :label="t('page.topTracksTitle')" />
    </q-tabs>

    <template v-if="activeFolderTab === 'folders'">
      <section v-if="childFolders.length > 0" class="folder-context-section">
        <div class="folder-context-section__header">
          <h2>{{ t('page.subfoldersTitle') }}</h2>
          <span>{{ t('page.subfoldersMeta', { count: childFolders.length }) }}</span>
        </div>

        <div class="folder-grid">
          <div
            v-for="folder in childFolders"
            :key="folder.path"
            class="folder-card"
            v-context-menu="mediaMenus.folderMenu(folder.path, folder.name, folder.hasChildren)"
          >
            <button type="button" class="folder-card__open" @click="openFolder(folder.path)">
              <span
                v-if="folderPreviewCovers(folder.path).length > 0"
                class="folder-card__cover-stack"
              >
                <img
                  v-for="preview in folderPreviewCovers(folder.path)"
                  :key="preview.cover"
                  :src="artworkUrl(preview.cover)"
                  alt=""
                  class="folder-card__cover"
                  :class="{ 'folder-card__cover--hidden': isFolderPreviewCoverFailed(preview.cover) }"
                  @load="markFolderPreviewCoverLoaded(preview.cover)"
                  @error="markFolderPreviewCoverFailed(preview.cover)"
                >
              </span>
              <q-icon v-else name="folder" class="folder-card__icon" />
              <span class="folder-card__body">
                <span class="folder-card__title">{{ folder.name }}</span>
                <span class="folder-card__meta">
                  {{
                    folder.children.length > 0
                      ? t('page.nestedFoldersMeta', { count: folder.children.length })
                      : t('page.folderLeafMeta')
                  }}
                </span>
              </span>
              <q-icon name="chevron_right" class="folder-card__chevron" />
            </button>
            <MediaMenuButton :menu="mediaMenus.folderMenu(folder.path, folder.name, folder.hasChildren)" />
          </div>
        </div>
      </section>

      <section v-if="folderBrowser.tracks.length > 0" class="folder-context-section">
        <div v-if="childFolders.length > 0" class="folder-context-section__header">
          <h2>{{ t('page.directTracksTitle') }}</h2>
          <span>{{ t('layout.tracksCount', { count: folderBrowser.tracks.length }) }}</span>
        </div>

        <TrackListView
          :tracks="folderBrowser.tracks"
          :current-track-path="player.currentTrack?.path ?? null"
          :requested-track-path="folderBrowser.pendingRevealTrackPath"
          :fallback-artist="folderBrowser.selectedFolderName || t('layout.filesystem')"
          @play-track="playTrack"
          @play-next="playNext"
          @add-queue="addTrackToQueue"
          @edit-tags="trackTags.open"
          @requested-track-path-applied="folderBrowser.clearPendingRevealTrackPath"
        />
      </section>

      <div
        v-if="childFolders.length === 0 && folderBrowser.tracks.length === 0"
        class="folder-context-empty"
      >
        {{ t('page.emptyFolder') }}
      </div>
    </template>

    <section v-else-if="activeFolderTab === 'tracks'" class="folder-context-section">
      <div class="folder-context-section__header" v-context-menu="allTracksMenu">
        <h2>{{ t('page.allTracksTitle') }}</h2>
        <MediaMenuButton :menu="allTracksMenu" />
        <span v-if="!allTracksLoading">{{ t('layout.tracksCount', { count: allTracks.length }) }}</span>
      </div>
      <div v-if="allTracksLoading" class="folder-top-tracks__loading" aria-live="polite">
        <q-spinner color="primary" size="24px" />
        <span>{{ t('page.allTracksLoading') }}</span>
      </div>
      <div v-else-if="allTracks.length === 0" class="folder-context-empty">
        {{ t('page.allTracksEmpty') }}
      </div>
      <TrackListView
        v-else
        :tracks="allTracks"
        :current-track-path="player.currentTrack?.path ?? null"
        :fallback-artist="folderTitle"
        @play-track="playAllTrack"
        @play-next="playNext"
        @add-queue="addAllTrackToQueue"
        @edit-tags="trackTags.open"
      />
    </section>

    <section v-else class="folder-context-section">
      <div v-if="folderTopResponse?.status === 'ready'" class="folder-context-section__header">
        <h2 v-context-menu="topMenu">{{ t('page.topTracksTitle') }}</h2>
        <MediaMenuButton :menu="topMenu" />
        <div class="folder-context-section__header-actions">
          <span>{{ folderTopSourceLabel }}</span>
          <q-btn
            flat
            dense
            no-caps
            color="primary"
            icon="play_arrow"
            class="folder-context-section__play"
            :label="t('page.playTopTracks')"
            @click="playTopTracks"
          />
        </div>
      </div>
      <div v-if="folderTopLoading" class="folder-top-tracks__loading" aria-live="polite">
        <q-spinner color="primary" size="24px" />
        <span>{{ t('page.topTracksLoading') }}</span>
      </div>
      <div
        v-else-if="folderTopResponse?.status !== 'ready'"
        class="folder-top-tracks__loading"
        role="status"
      >
        <q-icon name="info_outline" size="22px" />
        <span>{{ folderTopUnavailableLabel }}</span>
      </div>
      <TrackListView
        v-else
        ranked
        :tracks="folderTopTracks"
        :current-track-path="player.currentTrack?.path ?? null"
        :fallback-artist="folderTopResponse?.artistName || folderTitle"
        @play-track="playTopTrack"
        @play-next="playNext"
        @add-queue="addTopTrackToQueue"
        @edit-tags="trackTags.open"
      />
    </section>

  </ContextTrackPageShell>
</template>

<script setup lang="ts">
import { vContextMenu } from 'src/directives/contextMenu';
import { useMediaMenus } from 'src/composables/useMediaMenus';
import MediaMenuButton from 'src/components/context/MediaMenuButton.vue';
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import type {
  FolderNode,
  FolderTopTracksResponse,
  FolderTrack,
  FolderTracksQuery,
  FolderTracksResponse,
} from '@shumi/shared';
import { api } from 'boot/axios';
import ContextHero from 'src/components/context/ContextHero.vue';
import ContextTrackPageShell from 'src/components/context/ContextTrackPageShell.vue';
import AlbumCoverDeck, { type AlbumCoverDeckCard } from 'src/components/AlbumCoverDeck.vue';
import TrackListView from 'src/components/TrackListView.vue';
import { useTrackContextActions } from 'src/composables/useTrackContextActions';
import { useTrackContextPlayback } from 'src/composables/useTrackContextPlayback';
import { artworkUrl } from 'src/utils/media';
import { useFolderBrowserStore } from 'src/stores/folderBrowser';
import { usePlayerStore } from 'src/stores/player';
import { useTrackTagsStore } from 'src/stores/trackTags';
import { useServerSettingsStore } from 'src/stores/serverSettings';
import { useAppSettingsStore } from 'src/stores/appSettings';
import { RECENT_HISTORY_UPDATED_EVENT } from 'src/utils/recent';

const folderBrowser = useFolderBrowserStore();
const player = usePlayerStore();
const trackTags = useTrackTagsStore();
const serverSettings = useServerSettingsStore();
const appSettings = useAppSettingsStore();
const { t } = useI18n();
const folderTitle = computed(() => folderBrowser.selectedFolderName ?? t('layout.library'));
const { playAll } = useTrackContextPlayback();
const { enqueueTrack, playTrackAt, playNext } = useTrackContextActions(
  computed(() => folderBrowser.tracks),
  computed(() => folderContextLabel()),
);
const folderTopResponse = ref<FolderTopTracksResponse | null>(null);
const folderTopLoading = ref(false);
const activeFolderTab = ref<'folders' | 'tracks' | 'top'>('folders');
const allTracks = ref<FolderTrack[]>([]);
const allTracksLoading = ref(false);
const allTracksCache = new Map<string, FolderTrack[]>();
let allTracksRequestToken = 0;
const folderTopCache = new Map<string, FolderTopTracksResponse>();
const folderTopRequests = new Map<string, Promise<FolderTopTracksResponse>>();
let folderTopRequestToken = 0;
const folderTopTracks = computed(() => folderTopResponse.value?.tracks ?? []);
const folderTopContextLabel = computed(() => `${folderTitle.value} · ${t('page.topTracksTitle')}`);
const {
  playAllTracks: playTopTracks,
  playTrackAt: playTopTrackAt,
  enqueueTrack: enqueueTopTrack,
} = useTrackContextActions(folderTopTracks, folderTopContextLabel);
const allTracksContextLabel = computed(() => `${folderTitle.value} · ${t('page.allTracksTitle')}`);
const {
  playTrackAt: playAllTrackAt,
  enqueueTrack: enqueueAllTrack,
} = useTrackContextActions(allTracks, allTracksContextLabel);

interface FolderPreviewCover {
  cover: string;
  groupKey: string;
}

type FolderPreviewMap = Map<string, FolderPreviewCover[]>;

const childFolderPreviews = ref<FolderPreviewMap>(new Map());
const loadedFolderPreviewCovers = ref(new Set<string>());
const failedFolderPreviewCovers = ref(new Set<string>());
let childFolderPreviewRequestToken = 0;

const breadcrumbSegments = computed(() => {
  const path = folderBrowser.selectedFolderPath ?? '/';
  const output = [{ label: '/', path: '/', clickable: false }];
  const rootNode = folderBrowser.folderRoots.find((node) => path === node.path || path.startsWith(`${node.path}/`));

  if (rootNode === undefined) {
    const segments = path.split('/').filter((segment) => segment.length > 0);
    let currentPath = '';

    for (const segment of segments) {
      currentPath += `/${segment}`;
      output.push({
        label: segment,
        path: currentPath,
        clickable: folderBrowser.findNodeByPath(folderBrowser.folderRoots, currentPath) !== null,
      });
    }

    return output;
  }

  output.push({
    label: rootNode.name,
    path: rootNode.path,
    clickable: true,
  });

  const relativePath = path.slice(rootNode.path.length).replace(/^\/+/, '');
  const relativeSegments = relativePath.split('/').filter((segment) => segment.length > 0);
  let currentPath = rootNode.path;

  for (const segment of relativeSegments) {
    currentPath += `/${segment}`;
    output.push({
      label: segment,
      path: currentPath,
      clickable: true,
    });
  }

  return output;
});

const folderTopSourceLabel = computed(() => {
  if (folderTopResponse.value?.source === 'deezer') {
    return t('page.topTracksDeezer', {
      artist: folderTopResponse.value.artistName ?? folderTitle.value,
    });
  }
  return t('page.topTracksHistory');
});
const folderTopUnavailableLabel = computed(() => {
  const reason = folderTopResponse.value?.reason;
  if (reason === 'provider-error') return t('page.topTracksProviderError');
  if (reason === 'artist-not-found') return t('page.topTracksArtistNotFound');
  if (reason === 'no-local-matches') return t('page.topTracksNoLocalMatches');
  if (reason === 'no-history') return t('page.topTracksNoHistory');
  return t('page.topTracksUnavailable');
});
const folderSubtitle = computed(() => {
  const parts = (folderBrowser.selectedFolderPath ?? '').split('/').filter(Boolean);
  const parent = parts.at(-2);
  const year = folderTitle.value.match(/\b(19|20)\d{2}\b/)?.[0];

  if (parent !== undefined && year !== undefined) {
    return `${parent} · ${year}`;
  }

  return parent ?? folderBrowser.displayFolderPath;
});

const heroTrack = computed(() => folderBrowser.tracks[0] ?? null);
const selectedFolderNode = computed<FolderNode | null>(() => {
  const folderPath = folderBrowser.selectedFolderPath;

  if (folderPath === null) {
    return null;
  }

  return folderBrowser.findNodeByPath(folderBrowser.folderRoots, folderPath);
});
const directChildFolders = computed(() => selectedFolderNode.value?.children ?? []);
const isSelectedFolderRoot = computed(() => folderBrowser.folderRoots.some(
  (root) => root.path === folderBrowser.selectedFolderPath,
));
const flattenedFolderContainer = computed<FolderNode | null>(() => {
  if (
    isSelectedFolderRoot.value
    || folderBrowser.tracks.length > 0
    || directChildFolders.value.length !== 1
  ) {
    return null;
  }

  const onlyChild = directChildFolders.value[0]!;
  if (onlyChild.children.length === 0) return null;

  const containsOnlyDiscFolders = onlyChild.children.every((folder) => (
    /^\s*(?:cd|disc|disk|диск)\s*\d+\s*$/i.test(folder.name)
  ));

  return containsOnlyDiscFolders ? null : onlyChild;
});
const childFolders = computed(() => (
  flattenedFolderContainer.value?.children ?? directChildFolders.value
));
const heroFolderCards = computed<AlbumCoverDeckCard[]>(() => {
  const cards: AlbumCoverDeckCard[] = [];
  const releaseKeys = new Set<string>();

  for (const folder of childFolders.value) {
    const releaseKey = folderReleaseGroupKey(folder);
    const cover = folderPreviewCovers(folder.path).find((preview) => (
      loadedFolderPreviewCovers.value.has(preview.cover)
    ))?.cover;

    if (cover === undefined || releaseKeys.has(releaseKey)) {
      continue;
    }

    releaseKeys.add(releaseKey);
    cards.push({ path: folder.path, title: folder.name, cover: artworkUrl(cover) });
  }

  return cards;
});
const selectedHeroFolderPath = computed({
  get: () => {
    const parentPath = folderBrowser.selectedFolderPath;
    const savedPath = parentPath === null ? undefined : appSettings.folderCoverSelections[parentPath];
    return heroFolderCards.value.some((card) => card.path === savedPath)
      ? savedPath!
      : heroFolderCards.value[0]?.path ?? null;
  },
  set: (childPath: string) => {
    const parentPath = folderBrowser.selectedFolderPath;
    if (parentPath !== null) void appSettings.setFolderCoverSelection(parentPath, childPath);
  },
});
const mediaMenus = useMediaMenus();
const allTracksMenu = computed(() => ({ identity: allTracks.value,
  items: () => mediaMenus.listItems(() => allTracks.value, folderTitle.value, allTracksLoading.value || !allTracks.value.length) }));
const topMenu = computed(() => ({ identity: folderTopTracks.value,
  items: () => mediaMenus.listItems(() => folderTopTracks.value, folderTitle.value, !folderTopTracks.value.length) }));
const currentFolderMenu = computed(() => ({
  identity: folderBrowser.selectedFolderPath,
  items: () => folderBrowser.selectedFolderPath
    ? mediaMenus.folderItems(folderBrowser.selectedFolderPath, folderTitle.value, selectedFolderNode.value?.hasChildren ?? false) : [],
}));

function folderContextLabel(): string {
  return folderBrowser.selectedFolderPath ?? '';
}

function normalizeFolderPreviewName(value: string): string {
  return value
    .replace(/^\s*(?:cd|disc|disk)\s*\d+\s*[-_.:]\s*/i, '')
    .replace(/\([^)]*\b(?:cd|disc|disk)\s*\d+[^)]*\)/gi, '')
    .replace(/\b(?:cd|disc|disk)\s*\d+\b/gi, '')
    .replace(/\s+-\s*$/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLocaleLowerCase();
}

function folderReleaseGroupKey(folder: FolderNode): string {
  return normalizeFolderPreviewName(folder.name) || folder.path.toLocaleLowerCase();
}

function folderPreviewGroupKey(track: FolderTrack, folder: FolderNode): string {
  const artist = track.rawArtist ?? track.artist ?? '';
  const album = track.rawAlbum ?? track.album ?? '';
  const taggedKey = `${artist} ${album}`.trim();

  if (taggedKey.length > 0) {
    return taggedKey.toLocaleLowerCase();
  }

  return normalizeFolderPreviewName(folder.name) || folder.path.toLocaleLowerCase();
}

function collectPreviewCovers(folder: FolderNode, tracks: FolderTrack[]): FolderPreviewCover[] {
  const covers: FolderPreviewCover[] = [];
  const groupKeys = new Set<string>();

  for (const track of tracks) {
    const cover = track.artworkPath ?? track.path;
    const groupKey = folderPreviewGroupKey(track, folder);

    if (!groupKeys.has(groupKey)) {
      groupKeys.add(groupKey);
      covers.push({ cover, groupKey });
    }

    if (covers.length >= 3) {
      return covers;
    }
  }

  return covers;
}

function folderPreviewCovers(folderPath: string): FolderPreviewCover[] {
  return childFolderPreviews.value.get(folderPath) ?? [];
}

function markFolderPreviewCoverLoaded(cover: string): void {
  loadedFolderPreviewCovers.value = new Set([...loadedFolderPreviewCovers.value, cover]);
  failedFolderPreviewCovers.value = new Set(
    [...failedFolderPreviewCovers.value].filter((candidate) => candidate !== cover),
  );
}

function markFolderPreviewCoverFailed(cover: string): void {
  failedFolderPreviewCovers.value = new Set([...failedFolderPreviewCovers.value, cover]);
}

function isFolderPreviewCoverFailed(cover: string): boolean {
  return failedFolderPreviewCovers.value.has(cover);
}

async function loadChildFolderPreviews(folders: FolderNode[]): Promise<void> {
  const requestToken = ++childFolderPreviewRequestToken;
  childFolderPreviews.value = new Map();
  loadedFolderPreviewCovers.value = new Set();
  failedFolderPreviewCovers.value = new Set();

  const previewEntries = await Promise.all(
    folders.map(async (folder): Promise<[string, FolderPreviewCover[]]> => {
      try {
        const response = await api.get<FolderTracksResponse>('/folders/tracks', {
          params: {
            path: folder.path,
          } satisfies FolderTracksQuery,
        });

        return [folder.path, collectPreviewCovers(folder, response.data.tracks)];
      } catch (error) {
        console.error(error);
        return [folder.path, []];
      }
    }),
  );

  if (requestToken !== childFolderPreviewRequestToken) {
    return;
  }

  childFolderPreviews.value = new Map(previewEntries);
}

async function loadFolderPlaybackTracks(recursive: boolean): Promise<FolderTrack[]> {
  const folderPath = folderBrowser.selectedFolderPath;

  if (folderPath === null) {
    return [];
  }

  if (!recursive) {
    return [...folderBrowser.tracks];
  }

  try {
    const response = await api.get<FolderTracksResponse>('/folders/tracks', {
      params: {
        path: folderPath,
        recursive: true,
      } satisfies FolderTracksQuery,
    });

    return response.data.tracks;
  } catch (error) {
    console.error(error);
    return [];
  }
}

async function playFolder(): Promise<void> {
  const tracks = await loadFolderPlaybackTracks(childFolders.value.length > 0);
  await playAll(tracks, folderContextLabel());
}

function playTrack(_track: FolderTrack, index: number): void {
  void playTrackAt(index);
}

function addTrackToQueue(track: FolderTrack): void {
  enqueueTrack(track);
}

function playTopTrack(_track: FolderTrack, index: number): void {
  void playTopTrackAt(index);
}

function addTopTrackToQueue(track: FolderTrack): void {
  enqueueTopTrack(track);
}

function playAllTrack(_track: FolderTrack, index: number): void {
  void playAllTrackAt(index);
}

function addAllTrackToQueue(track: FolderTrack): void {
  enqueueAllTrack(track);
}

async function loadAllTracks(): Promise<void> {
  const folderPath = folderBrowser.selectedFolderPath;
  if (activeFolderTab.value !== 'tracks' || folderPath === null) return;

  const cached = allTracksCache.get(folderPath);
  if (cached !== undefined) {
    allTracks.value = cached;
    return;
  }

  const requestToken = ++allTracksRequestToken;
  allTracks.value = [];
  allTracksLoading.value = true;
  try {
    const response = await api.get<FolderTracksResponse>('/folders/tracks', {
      params: { path: folderPath, recursive: true } satisfies FolderTracksQuery,
    });
    allTracksCache.set(folderPath, response.data.tracks);
    if (requestToken === allTracksRequestToken) allTracks.value = response.data.tracks;
  } catch (error) {
    console.error(error);
  } finally {
    if (requestToken === allTracksRequestToken) allTracksLoading.value = false;
  }
}

function resetAllTracks(): void {
  allTracksRequestToken += 1;
  allTracks.value = [];
  allTracksLoading.value = false;
}

async function loadFolderTopTracks(): Promise<void> {
  const folderPath = folderBrowser.selectedFolderPath;
  if (activeFolderTab.value !== 'top' || !serverSettings.folderTopTracksEnabled || folderPath === null) {
    return;
  }

  const cachedResponse = folderTopCache.get(folderPath);
  if (cachedResponse !== undefined) {
    folderTopResponse.value = cachedResponse;
  } else {
    folderTopResponse.value = null;
  }

  const requestToken = ++folderTopRequestToken;
  folderTopLoading.value = cachedResponse === undefined;
  let request = folderTopRequests.get(folderPath);
  try {
    if (request === undefined) {
      request = api.get<FolderTopTracksResponse>('/folders/top-tracks', {
        params: { path: folderPath },
      }).then((response) => response.data);
      folderTopRequests.set(folderPath, request);
    }

    const refreshedResponse = await request;
    const previousResponse = folderTopCache.get(folderPath);
    const keepPreviousReadyResponse = previousResponse?.status === 'ready' && refreshedResponse.status !== 'ready';

    if (!keepPreviousReadyResponse) {
      folderTopCache.set(folderPath, refreshedResponse);
    }

    if (requestToken === folderTopRequestToken && folderBrowser.selectedFolderPath === folderPath) {
      folderTopResponse.value = keepPreviousReadyResponse ? previousResponse : refreshedResponse;
    }
  } catch (error) {
    console.error(error);
  } finally {
    if (folderTopRequests.get(folderPath) === request) {
      folderTopRequests.delete(folderPath);
    }
    if (requestToken === folderTopRequestToken) {
      folderTopLoading.value = false;
    }
  }
}

function resetFolderTopTracks(): void {
  folderTopRequestToken += 1;
  folderTopResponse.value = null;
  folderTopLoading.value = false;
}

async function handleRecentHistoryUpdated(): Promise<void> {
  const folderPath = folderBrowser.selectedFolderPath;
  if (activeFolderTab.value !== 'top' || folderPath === null) return;

  try {
    await folderTopRequests.get(folderPath);
  } catch {
    // The next request below retries a failed background refresh.
  }

  if (activeFolderTab.value === 'top' && folderBrowser.selectedFolderPath === folderPath) {
    await loadFolderTopTracks();
  }
}

function handleRecentHistoryEvent(): void {
  void handleRecentHistoryUpdated();
}

function openBreadcrumb(path: string): void {
  void folderBrowser.selectFolder(path);
}

function openFolder(path: string): void {
  void folderBrowser.selectFolder(path);
}

watch(
  childFolders,
  (folders) => {
    void loadChildFolderPreviews(folders);
  },
  { immediate: true },
);

watch(
  () => [folderBrowser.selectedFolderPath, serverSettings.folderTopTracksEnabled],
  () => {
    activeFolderTab.value = 'folders';
    resetAllTracks();
    resetFolderTopTracks();
  },
  { immediate: true },
);

watch(activeFolderTab, (tab) => {
  if (tab === 'tracks') void loadAllTracks();
  if (tab === 'top') void loadFolderTopTracks();
});

onMounted(() => {
  void serverSettings.load().catch((error: unknown) => console.error(error));
  window.addEventListener(RECENT_HISTORY_UPDATED_EVENT, handleRecentHistoryEvent);
});

onBeforeUnmount(() => {
  window.removeEventListener(RECENT_HISTORY_UPDATED_EVENT, handleRecentHistoryEvent);
});
</script>
