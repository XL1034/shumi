import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';
import { copyToClipboard } from 'quasar';
import type {
  CollectionResponse,
  CollectionSummary,
  FolderTrack,
  FolderTracksResponse,
} from '@shumi/shared';
import { api } from 'boot/axios';
import { useAuthStore } from 'src/stores/auth';
import { useCollectionsStore } from 'src/stores/collections';
import { useFavoritesStore } from 'src/stores/favorites';
import { useFolderBrowserStore } from 'src/stores/folderBrowser';
import { usePlayerStore } from 'src/stores/player';
import { useTrackTagsStore } from 'src/stores/trackTags';
import { useMediaDialogsStore } from 'src/stores/mediaDialogs';
import type { MenuAction, MenuBinding } from 'src/stores/contextMenu';
import { useTrackContextPlayback } from 'src/composables/useTrackContextPlayback';

interface TrackMenuOptions {
  play: () => unknown;
  next?: () => unknown;
  enqueue?: () => unknown;
  queueIndex?: number;
  current?: boolean;
  extra?: MenuAction[];
}

export function useMediaMenus() {
  const { t } = useI18n();
  const router = useRouter();
  const auth = useAuthStore();
  const collections = useCollectionsStore();
  const favorites = useFavoritesStore();
  const folders = useFolderBrowserStore();
  const player = usePlayerStore();
  const tags = useTrackTagsStore();
  const dialogs = useMediaDialogsStore();
  const playback = useTrackContextPlayback();

  function trackItems(track: FolderTrack, options: TrackMenuOptions): MenuAction[] {
    const queueIndex = options.queueIndex;
    const items: MenuAction[] = [
      {
        key: 'play',
        icon: options.current && player.isPlaying ? 'pause' : 'play_arrow',
        label: options.current
          ? t(player.isPlaying ? 'share.pause' : 'menu.resume')
          : t(queueIndex === undefined ? 'menu.playFromHere' : 'menu.playNow'),
        run: options.play,
      },
    ];
    if (options.current) {
      items.push({
        key: 'reveal-queue',
        label: t('menu.showInQueue'),
        icon: 'queue_music',
        run: () => {
          dialogs.revealQueueRequest += 1;
        },
      });
    } else if (queueIndex !== undefined) {
      items.push({
        key: 'next',
        label: t('menu.moveNext'),
        icon: 'playlist_play',
        disabled: queueIndex === player.currentIndex,
        run: () => player.moveQueueItemNext(queueIndex),
      });
    } else {
      items.push(
        {
          key: 'next',
          label: t('player.playNext'),
          icon: 'playlist_play',
          run: options.next ?? (() => playback.playNext(track)),
        },
        {
          key: 'enqueue',
          label: t('menu.enqueue'),
          icon: 'queue_music',
          run: options.enqueue ?? (() => playback.addToQueue(track, player.contextLabel)),
        },
      );
    }
    items.push(
      {
        key: 'collect',
        label: t('menu.addToCollection'),
        icon: 'playlist_add',
        separator: true,
        run: () => dialogs.addToCollection([track]),
      },
      {
        key: 'favorite',
        label: t(
          favorites.isFavorite(track.path) ? 'page.removeFromFavorites' : 'page.addToFavorites',
        ),
        icon: favorites.isFavorite(track.path) ? 'favorite' : 'favorite_border',
        run: () => favorites.toggle(track),
      },
      {
        key: 'reveal',
        label: t('menu.showInFolder'),
        icon: 'folder_open',
        separator: true,
        run: () => playback.revealTrack(track.path),
      },
      {
        key: 'share',
        label: t('share.menuItem'),
        icon: 'ios_share',
        run: () => {
          dialogs.shareTrack = track;
        },
      },
    );
    if (auth.currentUser?.isAdmin) {
      items.push({
        key: 'tags',
        label: t('tags.edit'),
        icon: 'edit',
        disabled: !tags.canEditTrack(track),
        run: () => tags.open(track),
      });
    }
    items.push(...(options.extra ?? []));
    if (queueIndex !== undefined && !options.current) {
      items.push({
        key: 'remove',
        label: t('layout.removeFromQueue'),
        icon: 'playlist_remove',
        separator: true,
        danger: true,
        run: () => player.removeFromQueue(queueIndex),
      });
    }
    return items;
  }

  function listItems(
    load: () => FolderTrack[] | Promise<FolderTrack[]>,
    label: string,
    empty = false,
  ): MenuAction[] {
    return [
      {
        key: 'play',
        label: t('menu.playList'),
        icon: 'play_arrow',
        disabled: empty,
        run: async () => playback.playAll(await load(), label),
      },
      {
        key: 'shuffle',
        label: t('menu.shufflePlay'),
        icon: 'shuffle',
        disabled: empty,
        run: async () => {
          const tracks = [...(await load())];
          for (let i = tracks.length - 1; i > 0; i -= 1) {
            const j = Math.floor(Math.random() * (i + 1));
            [tracks[i], tracks[j]] = [tracks[j]!, tracks[i]!];
          }
          await playback.playAll(tracks, label);
        },
      },
      {
        key: 'next',
        label: t('player.playNext'),
        icon: 'playlist_play',
        disabled: empty,
        run: async () => player.playNextTracks(await load()),
      },
      {
        key: 'enqueue',
        label: t('menu.enqueue'),
        icon: 'queue_music',
        disabled: empty,
        run: async () => player.enqueueTracks(await load(), label),
      },
      {
        key: 'collect',
        label: t('menu.addToCollection'),
        icon: 'playlist_add',
        separator: true,
        disabled: empty,
        run: async () => dialogs.addToCollection(await load()),
      },
    ];
  }

  function folderItems(path: string, name: string, hasChildren: boolean): MenuAction[] {
    const load = async (recursive: boolean): Promise<FolderTrack[]> => {
      const response = await api.get<FolderTracksResponse>('/folders/tracks', {
        params: { path, recursive },
      });
      return response.data.tracks;
    };
    const direct = listItems(() => load(false), path);
    direct[0]!.label = t('menu.playFolder');
    const items: MenuAction[] = [
      {
        key: 'open',
        label: t('menu.open'),
        icon: 'folder_open',
        run: async () => {
          await router.push('/');
          await folders.selectFolder(path);
        },
      },
    ];
    if (hasChildren) {
      items.push(
        { key: 'direct', label: t('menu.onlyFolder'), icon: 'folder', children: direct },
        {
          key: 'recursive',
          label: t('menu.withSubfolders'),
          icon: 'folder_copy',
          children: listItems(() => load(true), path).map((item) =>
            item.key === 'play' ? { ...item, label: t('menu.playFolder') } : item,
          ),
        },
      );
    } else items.push(...direct);
    items.push(
      {
        key: 'share',
        label: t('share.folderMenuItem'),
        icon: 'ios_share',
        separator: true,
        run: () => {
          dialogs.shareFolder = { path, name };
        },
      },
      {
        key: 'copy',
        label: t('menu.copyPath'),
        icon: 'content_copy',
        run: () => copyToClipboard(path),
      },
    );
    if (auth.currentUser?.isAdmin && folders.folderRoots.some((root) => root.path === path)) {
      items.push(
        {
          key: 'rename',
          label: t('menu.renameSource'),
          icon: 'edit',
          separator: true,
          run: () => {
            dialogs.prompt = {
              title: t('menu.renameSource'),
              value: name,
              save: async (label) => {
                await api.patch('/music-roots', { path, label });
                await folders.loadFolders(true);
              },
            };
          },
        },
        {
          key: 'remove',
          label: t('menu.removeSource'),
          icon: 'remove_circle_outline',
          danger: true,
          run: () => {
            dialogs.confirmation = {
              title: t('settings.confirmRemoveRootTitle'),
              message: t('settings.confirmRemoveRootBody', { name }),
              run: async () => {
                await api.delete('/music-roots', { data: { path } });
                await folders.loadFolders(true);
              },
            };
          },
        },
      );
    }
    return items;
  }

  function folderMenu(path: string, name: string, hasChildren?: boolean): MenuBinding {
    return {
      identity: path,
      items: () =>
        folderItems(
          path,
          name,
          hasChildren ?? folders.findNodeByPath(folders.folderRoots, path)?.hasChildren ?? false,
        ),
    };
  }

  function collectionItems(collection: CollectionSummary): MenuAction[] {
    const id = collection.id;
    const load = async () =>
      (await api.get<CollectionResponse>(`/collections/${id}`)).data.collection;
    const items: MenuAction[] = [
      {
        key: 'open',
        label: t('menu.open'),
        icon: 'playlist_play',
        run: () => router.push({ path: '/collections', query: { collectionId: String(id) } }),
      },
      ...listItems(async () => (await load()).tracks, collection.name, collection.trackCount === 0),
      {
        key: 'share',
        label: t('share.collectionMenuItem'),
        icon: 'ios_share',
        separator: true,
        run: async () => {
          dialogs.shareCollection = await load();
        },
      },
    ];
    if (collection.systemKey === null)
      items.push(
        {
          key: 'rename',
          label: t('collections.renameCollection'),
          icon: 'edit',
          run: () => {
            dialogs.prompt = {
              title: t('collections.renameCollection'),
              value: collection.name,
              save: (name) => collections.rename(id, name),
            };
          },
        },
        {
          key: 'remove',
          label: t('collections.removeCollection'),
          icon: 'delete_outline',
          danger: true,
          separator: true,
          run: () => {
            dialogs.confirmation = {
              title: t('collections.confirmRemoveTitle'),
              message: t('collections.confirmRemoveBody', { name: collection.name }),
              run: async () => {
                await collections.remove(id);
                if (
                  router.currentRoute.value.path === '/collections' &&
                  Number(router.currentRoute.value.query.collectionId) === id
                ) {
                  await router.replace({ path: '/collections' });
                }
              },
            };
          },
        },
      );
    return items;
  }

  function queueItems(): MenuAction[] {
    if (player.queue.length === 0) return [];
    return [
      {
        key: 'current',
        label: t('menu.showInQueue'),
        icon: 'my_location',
        disabled: player.currentIndex < 0,
        run: () => {
          dialogs.revealQueueRequest += 1;
        },
      },
      {
        key: 'collect',
        label: t('menu.addToCollection'),
        icon: 'playlist_add',
        run: () => dialogs.addToCollection(player.queue),
      },
      {
        key: 'clear',
        label: t('layout.clearQueue'),
        icon: 'clear_all',
        danger: true,
        separator: true,
        run: () => player.clearQueue(),
      },
    ];
  }

  return { trackItems, listItems, folderItems, folderMenu, collectionItems, queueItems };
}
