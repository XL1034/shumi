<template>
  <div
    ref="treeElement"
    v-context-menu="{ identity: nodes, items: currentMenuItems }"
    class="folder-tree"
    role="tree"
    data-panel-focus-default="left"
    tabindex="0"
    @focus="keyboardPanel.setActivePanel('left')"
    @click.capture="focusTree"
    @keydown="handleTreeKeydown"
  >
    <FolderTreeNode
      v-for="node in nodes"
      :key="node.path"
      :node="node"
      :selected-path="selectedPath"
      :current-path="currentPath"
      :expanded-paths="expandedPaths"
      @focus-node="focusNode"
      @toggle="emit('toggle', $event)"
      @select="handleTreeSelect"
    />
  </div>
</template>

<script setup lang="ts">
import { vContextMenu } from 'src/directives/contextMenu';
import { useMediaMenus } from 'src/composables/useMediaMenus';
import { computed, nextTick, ref, watch } from 'vue';
import type { FolderNode } from '@shumi/shared';
import { useKeyboardPanelStore } from 'src/stores/keyboardPanel';
import FolderTreeNode from 'src/components/FolderTreeNode.vue';

interface VisibleFolderNode {
  path: string;
  parentPath: string | null;
}

const props = defineProps<{
  nodes: FolderNode[];
  selectedPath: string | null;
  expandedPaths: Set<string>;
}>();

const emit = defineEmits<{
  select: [folderPath: string];
  toggle: [folderPath: string];
}>();

const mediaMenus = useMediaMenus();
function currentMenuItems(event?: MouseEvent | KeyboardEvent) {
  if (!(event instanceof KeyboardEvent)) return [];
  const path = currentPath.value ?? props.selectedPath;
  const node = path ? findNodeByPath(props.nodes, path) : null;
  return node ? mediaMenus.folderItems(node.path, node.name, node.hasChildren) : [];
}

const keyboardPanel = useKeyboardPanelStore();
const treeElement = ref<HTMLDivElement | null>(null);
const currentPath = ref<string | null>(null);

const visibleNodes = computed(() => flattenVisibleFolderNodes(props.nodes, props.expandedPaths));

function flattenVisibleFolderNodes(
  nodes: FolderNode[],
  expandedPaths: Set<string>,
  parentPath: string | null = null,
): VisibleFolderNode[] {
  return nodes.flatMap((node) => {
    const branch = [{ path: node.path, parentPath }];

    if (!expandedPaths.has(node.path) || node.children.length === 0) {
      return branch;
    }

    return [...branch, ...flattenVisibleFolderNodes(node.children, expandedPaths, node.path)];
  });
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

function focusNode(path: string): void {
  currentPath.value = path;
  focusTree();
}

function focusTree(): void {
  keyboardPanel.setActivePanel('left');
  treeElement.value?.focus();
}

function selectVisibleNode(index: number): void {
  const node = visibleNodes.value[index];

  if (node !== undefined) {
    currentPath.value = node.path;
  }
}

function handleTreeSelect(folderPath: string): void {
  currentPath.value = folderPath;
  focusTree();
  emit('select', folderPath);
}

async function scrollCurrentNodeIntoView(): Promise<void> {
  await nextTick();
  treeElement.value?.querySelector<HTMLElement>('.folder-node__button--current')?.scrollIntoView({ block: 'nearest' });
}

function handleTreeKeydown(event: KeyboardEvent): void {
  const selectedPath = currentPath.value ?? props.selectedPath ?? visibleNodes.value[0]?.path ?? null;

  if (selectedPath === null) {
    return;
  }

  const currentIndex = visibleNodes.value.findIndex((node) => node.path === selectedPath);
  const currentNode = findNodeByPath(props.nodes, selectedPath);

  if (event.key === 'ArrowUp') {
    event.preventDefault();
    selectVisibleNode(Math.max(currentIndex - 1, 0));
    return;
  }

  if (event.key === 'ArrowDown') {
    event.preventDefault();
    selectVisibleNode(Math.min(currentIndex + 1, visibleNodes.value.length - 1));
    return;
  }

  if (currentNode === null) {
    return;
  }

  if (event.key === 'ArrowRight') {
    event.preventDefault();

    if (currentNode.hasChildren && !props.expandedPaths.has(selectedPath)) {
      emit('toggle', selectedPath);
      return;
    }

    const firstChild = currentNode.children[0];

    if (firstChild !== undefined) {
      currentPath.value = firstChild.path;
    }

    return;
  }

  if (event.key === 'ArrowLeft') {
    event.preventDefault();

    if (currentNode.hasChildren && props.expandedPaths.has(selectedPath)) {
      emit('toggle', selectedPath);
      return;
    }

    const parentPath = visibleNodes.value[currentIndex]?.parentPath;

    if (parentPath !== null && parentPath !== undefined) {
      currentPath.value = parentPath;
    }

    return;
  }

  if (event.key === 'Enter') {
    event.preventDefault();
    emit('select', selectedPath);
  }
}

watch(
  [visibleNodes, () => props.selectedPath],
  ([nodes, selectedPath]) => {
    if (nodes.length === 0) {
      currentPath.value = null;
      return;
    }

    const preferredPath = currentPath.value ?? selectedPath;
    const hasPreferredPath = preferredPath !== null && nodes.some((node) => node.path === preferredPath);
    currentPath.value = hasPreferredPath ? preferredPath : selectedPath ?? nodes[0]?.path ?? null;
  },
  { immediate: true },
);

watch(currentPath, () => {
  void scrollCurrentNodeIntoView();
});
</script>
