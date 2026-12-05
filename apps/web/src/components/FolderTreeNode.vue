<template>
  <div class="folder-node">
    <div
      role="treeitem"
      :aria-selected="isCurrent"
      :aria-disabled="node.unavailable || undefined"
      :aria-expanded="node.hasChildren ? isExpanded : undefined"
      class="folder-node__button"
      v-context-menu="folderMenu"
      :class="{
        'folder-node__button--active': isSelected,
        'folder-node__button--current': isCurrent,
        'folder-node__button--current-active': isCurrent && keyboardPanel.activePanel === 'left',
        'folder-node__button--expanded': isExpanded,
      }"
      tabindex="-1"
      :style="{ '--depth': `${depth}` }"
      @click="handleRowClick"
    >
      <span
        class="folder-node__expander"
        :class="{ 'folder-node__expander--leaf': !node.hasChildren }"
        @click.stop="toggleNode"
      >
        <q-icon v-if="node.hasChildren" :name="expanderIcon" />
      </span>
      <q-icon :name="folderIcon" />
      <span class="folder-node__name">{{ node.name }}<template v-if="node.unavailable"> · {{ $t('menu.folderUnavailable') }}</template></span>
      <MediaMenuButton :menu="folderMenu" @click.stop />
    </div>

    <div
      v-if="isExpanded && node.children.length > 0"
      class="folder-node__children"
    >
      <FolderTreeNode
        v-for="child in node.children"
        :key="child.path"
        :node="child"
        :depth="depth + 1"
        :selected-path="selectedPath"
        :current-path="currentPath"
        :expanded-paths="expandedPaths"
        @focus-node="$emit('focus-node', $event)"
        @toggle="$emit('toggle', $event)"
        @select="$emit('select', $event)"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
import { vContextMenu } from 'src/directives/contextMenu';
import { useMediaMenus } from 'src/composables/useMediaMenus';
import MediaMenuButton from 'src/components/context/MediaMenuButton.vue';
import { computed } from 'vue';
import type { FolderNode } from '@shumi/shared';
import { useKeyboardPanelStore } from 'src/stores/keyboardPanel';

const props = withDefaults(
  defineProps<{
    node: FolderNode;
    depth?: number;
    selectedPath: string | null;
    currentPath?: string | null;
    expandedPaths: Set<string>;
  }>(),
  {
    depth: 0,
    currentPath: null,
  },
);
const keyboardPanel = useKeyboardPanelStore();

const emit = defineEmits<{
  'focus-node': [folderPath: string];
  toggle: [folderPath: string];
  select: [folderPath: string];
}>();

const mediaMenus = useMediaMenus();
const folderMenu = computed(() => ({
  ...mediaMenus.folderMenu(props.node.path, props.node.name, props.node.hasChildren),
  select: () => emit('focus-node', props.node.path),
}));

const isExpanded = computed(() => props.expandedPaths.has(props.node.path));
const isSelected = computed(() => props.selectedPath === props.node.path);
const isCurrent = computed(() => props.currentPath === props.node.path);
const folderIcon = computed(() => {
  if (props.node.hasChildren) {
    return isExpanded.value ? 'folder_open' : 'folder';
  }

  return isSelected.value || isCurrent.value ? 'folder_open' : 'folder';
});
const expanderIcon = computed(() => {
  if (!props.node.hasChildren) {
    return 'chevron_right';
  }

  return isExpanded.value ? 'expand_more' : 'chevron_right';
});

function toggleNode(): void {
  if (!props.node.hasChildren) {
    return;
  }

  emit('toggle', props.node.path);
}

function handleRowClick(): void {
  if (props.node.unavailable) return;
  if (props.node.hasChildren && isExpanded.value && isSelected.value) {
    emit('toggle', props.node.path);
    return;
  }

  emit('select', props.node.path);
}
</script>
