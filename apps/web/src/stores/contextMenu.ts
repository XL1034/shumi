import { nextTick, ref, shallowRef } from 'vue';
import { defineStore } from 'pinia';

export interface MenuAction {
  key: string;
  label: string;
  icon?: string;
  disabled?: boolean;
  danger?: boolean;
  separator?: boolean;
  children?: MenuAction[];
  run?: () => unknown;
}

export interface MenuBinding {
  items: (event?: MouseEvent | KeyboardEvent) => MenuAction[];
  identity: unknown;
  select?: () => void;
}

export const useContextMenuStore = defineStore('contextMenu', () => {
  const visible = ref(false);
  const items = shallowRef<MenuAction[]>([]);
  const owner = shallowRef<HTMLElement | null>(null);
  const position = ref({ x: 0, y: 0 });
  let generation = 0;

  function close(): void {
    generation += 1;
    visible.value = false;
    owner.value = null;
  }

  function closeWithin(element: HTMLElement): void {
    if (owner.value && element.contains(owner.value)) close();
  }

  async function open(
    event: MouseEvent | KeyboardEvent,
    binding: MenuBinding,
    element: HTMLElement,
  ): Promise<void> {
    const actions = binding.items(event);
    if (actions.length === 0) return;
    event.preventDefault();
    event.stopPropagation();
    close();
    const request = generation;
    owner.value = element;
    binding.select?.();
    await nextTick();
    if (request !== generation || !element.isConnected) return;
    const rect = element.getBoundingClientRect();
    position.value =
      event instanceof MouseEvent &&
      event.type === 'contextmenu' &&
      (event.clientX !== 0 || event.clientY !== 0)
        ? { x: event.clientX, y: event.clientY }
        : { x: rect.left, y: rect.bottom };
    items.value = actions;
    owner.value = element;
    visible.value = true;
  }

  return { visible, items, owner, position, open, close, closeWithin };
});
