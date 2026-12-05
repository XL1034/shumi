import { ref } from 'vue';
import { defineStore } from 'pinia';

export type QueueReplacementChoice = 'replace' | 'play-next' | 'add-queue' | 'cancel';

export const useQueueReplacementStore = defineStore('queueReplacement', () => {
  const isOpen = ref(false);
  let resolvePending: ((choice: QueueReplacementChoice) => void) | null = null;

  function requestChoice(): Promise<QueueReplacementChoice> {
    if (resolvePending !== null) {
      resolvePending('cancel');
    }

    isOpen.value = true;

    return new Promise((resolve) => {
      resolvePending = resolve;
    });
  }

  function choose(choice: QueueReplacementChoice): void {
    isOpen.value = false;
    resolvePending?.(choice);
    resolvePending = null;
  }

  return {
    isOpen,
    requestChoice,
    choose,
  };
});
