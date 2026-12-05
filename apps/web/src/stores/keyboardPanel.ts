/**
 * Стор управления клавиатурной фокусировкой между панелями (left / center / right).
 * Используется компонентами, чтобы передавать фокус при навигации с клавиатуры.
 */

import { ref } from 'vue';
import { defineStore } from 'pinia';

export type KeyboardPanelId = 'left' | 'center' | 'right';

export const useKeyboardPanelStore = defineStore('keyboardPanel', () => {
  const activePanel = ref<KeyboardPanelId>('center');

  function setActivePanel(panel: KeyboardPanelId): void {
    activePanel.value = panel;
  }

  return {
    activePanel,
    setActivePanel,
  };
});
