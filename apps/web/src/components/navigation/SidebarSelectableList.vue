<template>
  <div
    ref="listElement"
    class="mode-sidebar-list"
    data-panel-focus-default="left"
    tabindex="0"
    @focus="keyboardPanel.setActivePanel('left')"
    @click.capture="focusList"
    @keydown="handleKeydown"
    v-context-menu="{ identity: items, items: keyboardMenuItems }"
  >
    <component
      :is="menuForItem ? 'div' : 'button'"
      :role="menuForItem ? 'group' : undefined"
      v-for="(item, index) in items"
      :key="item.id"
      :type="menuForItem ? undefined : 'button'"
      class="sidebar-item"
      :class="{
        'sidebar-item--with-menu': !!menuForItem,
        'sidebar-item--stacked': item.stacked ?? stacked,
        'sidebar-item--active': item.id === activeId,
        'sidebar-item--selected': index === selectedIndex,
        'sidebar-item--selected-active': index === selectedIndex && keyboardPanel.activePanel === 'left',
        'sidebar-item--drop-target': item.id === dropTargetId,
      }"
      v-context-menu="itemMenu(item.id, index)"
      :data-sidebar-index="index"
      tabindex="-1"
      @click="handleClick(item.id, index)"
      @dragover.prevent="handleItemDragOver($event, item.id)"
      @drop.prevent="handleItemDrop($event, item.id)"
    >
      <q-icon v-if="item.icon" :name="item.icon" />
      <span class="sidebar-item__copy">
        <template v-if="item.stacked ?? stacked">
          <span class="sidebar-item__title">{{ item.label }}</span>
          <span v-if="item.meta" class="sidebar-item__meta">{{ item.meta }}</span>
        </template>
        <template v-else>
          <span>{{ item.label }}</span>
        </template>
      </span>
      <MediaMenuButton v-if="menuForItem" :menu="itemMenu(item.id, index)!" />
    </component>
  </div>
</template>

<script setup lang="ts" generic="T extends string | number">
import { vContextMenu } from 'src/directives/contextMenu';
import type { MenuBinding } from 'src/stores/contextMenu';
import MediaMenuButton from 'src/components/context/MediaMenuButton.vue';
import { computed, ref, watch } from 'vue';
import { useIndexedSelection, syncIndexedSelection } from 'src/composables/useIndexedSelection';
import { useNearestSelectionScroll } from 'src/composables/useNearestSelectionScroll';
import { useKeyboardPanelStore } from 'src/stores/keyboardPanel';

export interface SidebarSelectableItem<T extends string | number> {
  id: T;
  label: string;
  meta?: string;
  icon?: string;
  stacked?: boolean;
}

const props = withDefaults(
  defineProps<{
    items: SidebarSelectableItem<T>[];
    menuForItem?: ((id: T) => MenuBinding) | undefined;
    activeId: T | null;
    stacked?: boolean;
    dropTargetId?: T | null;
  }>(),
  {
    stacked: false,
    dropTargetId: null,
  },
);

const emit = defineEmits<{
  select: [id: T];
  'dragover-item': [payload: { event: DragEvent; id: T }];
  'drop-item': [payload: { event: DragEvent; id: T }];
}>();

const keyboardPanel = useKeyboardPanelStore();
const listElement = ref<HTMLDivElement | null>(null);
const { selectedIndex, moveSelection, selectBoundary } = useIndexedSelection();

const itemIds = computed(() => props.items.map((item) => item.id));

function focusList(): void {
  keyboardPanel.setActivePanel('left');
  listElement.value?.focus();
}

function itemMenu(id: T, index: number): MenuBinding | undefined {
  const menu = props.menuForItem?.(id);
  return menu ? { ...menu, select: () => { selectedIndex.value = index; focusList(); } } : undefined;
}

function handleClick(id: T, index: number): void {
  selectedIndex.value = index;
  focusList();
  emit('select', id);
}

function handleItemDragOver(event: DragEvent, id: T): void {
  emit('dragover-item', { event, id });
}

function handleItemDrop(event: DragEvent, id: T): void {
  emit('drop-item', { event, id });
}

function keyboardMenuItems(event?: MouseEvent | KeyboardEvent) {
  if (!(event instanceof KeyboardEvent)) return [];
  const item = props.items[selectedIndex.value];
  return item && props.menuForItem ? props.menuForItem(item.id).items() : [];
}

function handleKeydown(event: KeyboardEvent): void {
  if (event.key === 'ArrowUp') {
    event.preventDefault();
    moveSelection(props.items.length, -1);
    return;
  }

  if (event.key === 'ArrowDown') {
    event.preventDefault();
    moveSelection(props.items.length, 1);
    return;
  }

  if (event.key === 'Home') {
    event.preventDefault();
    selectBoundary(props.items.length, 'start');
    return;
  }

  if (event.key === 'End') {
    event.preventDefault();
    selectBoundary(props.items.length, 'end');
    return;
  }

  if (event.key === 'Enter') {
    event.preventDefault();
    const selectedItem = props.items[selectedIndex.value];

    if (selectedItem !== undefined) {
      emit('select', selectedItem.id);
    }
  }
}

watch(
  [itemIds, () => props.activeId],
  ([ids, activeId]) => {
    syncIndexedSelection(selectedIndex, ids, activeId);
  },
  { immediate: true },
);

useNearestSelectionScroll(listElement, selectedIndex, (index) => `[data-sidebar-index="${index}"]`);
</script>
