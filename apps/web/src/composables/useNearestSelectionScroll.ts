/** Composable для автоматической прокрутки к выделенному элементу в виртуальном списке. */

import { nextTick, watch, type Ref } from 'vue';

export function useNearestSelectionScroll(
  containerRef: Ref<HTMLElement | null>,
  selectedIndex: Ref<number>,
  selectorForIndex: (index: number) => string,
): void {
  watch(selectedIndex, async (index) => {
    await nextTick();
    containerRef.value?.querySelector<HTMLElement>(selectorForIndex(index))?.scrollIntoView({ block: 'nearest' });
  });
}
