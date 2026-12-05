<template>
  <div class="nav-panel__section nav-panel__section--context">
    <template v-if="isFolderMode">
      <FolderTreeView
        :nodes="folderRoots"
        :selected-path="selectedFolderPath"
        :expanded-paths="expandedPaths"
        @toggle="emit('toggle-folder', $event)"
        @select="emit('select-folder', $event)"
      />
    </template>

    <template v-else-if="isCollectionsMode">
      <div class="nav-panel__context-title">
        {{ collectionsTitle }}
      </div>
      <SidebarSelectableList
        :items="collectionSidebarItems"
        :menu-for-item="collectionMenu"
        :active-id="activeCollectionId"
        :drop-target-id="collectionDropTargetId"
        stacked
        @select="emit('select-collection', $event)"
        @dragover-item="emit('dragover-collection-item', $event)"
        @drop-item="emit('drop-on-collection-item', $event)"
      />
    </template>

    <template v-else-if="isSearchMode">
      <div class="nav-panel__context-title">
        {{ searchTitle }}
      </div>
      <div class="nav-panel__subheading">
        {{ recentQueriesLabel }}
      </div>
      <q-list class="mode-sidebar-list" dense>
        <q-item
          v-for="entry in searchHistory"
          :key="entry"
          clickable
          class="sidebar-item"
          @click="emit('commit-search', entry)"
        >
          <q-item-section avatar>
            <q-icon name="history" />
          </q-item-section>
          <q-item-section>{{ entry }}</q-item-section>
        </q-item>
      </q-list>
    </template>

    <template v-else-if="isRecentMode">
      <div class="nav-panel__context-title">
        {{ recentTitle }}
      </div>
      <SidebarSelectableList
        :items="recentSliceSidebarItems"
        :active-id="activeRecentSlice"
        stacked
        @select="emit('select-recent-slice', $event)"
      />
    </template>

    <template v-else>
      <div class="nav-panel__context-title">
        {{ settingsTitle }}
      </div>
      <SidebarSelectableList
        :items="settingsSidebarItems"
        :active-id="activeSettingsCategory"
        @select="emit('select-settings-category', $event)"
      />
    </template>
  </div>
</template>

<script setup lang="ts">
import { useMediaMenus } from 'src/composables/useMediaMenus';
import { useCollectionsStore } from 'src/stores/collections';
import type { FolderNode } from '@shumi/shared';
import type { SidebarSelectableItem } from 'src/components/navigation/SidebarSelectableList.vue';
import FolderTreeView from 'src/components/navigation/FolderTreeView.vue';
import SidebarSelectableList from 'src/components/navigation/SidebarSelectableList.vue';
import type { RecentSliceId } from 'src/utils/recent';

defineProps<{
  isFolderMode: boolean;
  isCollectionsMode: boolean;
  isSearchMode: boolean;
  isRecentMode: boolean;
  folderRoots: FolderNode[];
  selectedFolderPath: string | null;
  expandedPaths: Set<string>;
  collectionSidebarItems: SidebarSelectableItem<number>[];
  activeCollectionId: number | null;
  collectionDropTargetId: number | null;
  searchHistory: string[];
  recentSliceSidebarItems: SidebarSelectableItem<RecentSliceId>[];
  activeRecentSlice: RecentSliceId;
  settingsSidebarItems: SidebarSelectableItem<string>[];
  activeSettingsCategory: string;
  collectionsTitle: string;
  searchTitle: string;
  recentQueriesLabel: string;
  recentTitle: string;
  settingsTitle: string;
}>();

const emit = defineEmits<{
  'toggle-folder': [path: string];
  'select-folder': [path: string];
  'select-collection': [collectionId: number];
  'dragover-collection-item': [payload: { event: DragEvent; id: number }];
  'drop-on-collection-item': [payload: { event: DragEvent; id: number }];
  'commit-search': [query: string];
  'select-recent-slice': [slice: RecentSliceId];
  'select-settings-category': [category: string];
}>();
const mediaMenus = useMediaMenus();
const collections = useCollectionsStore();
function collectionMenu(id: number) {
  return { identity: id, items: () => {
    const collection = collections.items.find((item) => item.id === id);
    return collection ? mediaMenus.collectionItems(collection) : [];
  } };
}
</script>
