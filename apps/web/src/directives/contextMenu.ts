import type { ObjectDirective } from 'vue';
import { useContextMenuStore, type MenuBinding } from 'src/stores/contextMenu';

type MenuElement = HTMLElement & {
  menuBinding?: MenuBinding | undefined;
  menuListener?: EventListener;
};

function isTextInput(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    target.closest('input, textarea, select, [contenteditable="true"]') !== null
  );
}

export const vContextMenu: ObjectDirective<MenuElement, MenuBinding | undefined> = {
  mounted(element, binding) {
    element.menuBinding = binding.value;
    element.menuListener = (event) => {
      if (isTextInput(event.target)) return;
      if (
        event instanceof KeyboardEvent &&
        event.key !== 'ContextMenu' &&
        !(event.shiftKey && event.key === 'F10')
      )
        return;
      if (element.menuBinding) {
        void useContextMenuStore().open(
          event as MouseEvent | KeyboardEvent,
          element.menuBinding,
          element,
        );
      }
    };
    element.addEventListener('contextmenu', element.menuListener);
    element.addEventListener('keydown', element.menuListener);
  },
  updated(element, binding) {
    if (binding.value?.identity !== binding.oldValue?.identity)
      useContextMenuStore().closeWithin(element);
    element.menuBinding = binding.value;
  },
  beforeUnmount(element) {
    useContextMenuStore().closeWithin(element);
    if (element.menuListener) {
      element.removeEventListener('contextmenu', element.menuListener);
      element.removeEventListener('keydown', element.menuListener);
    }
  },
};
