/** Composable для управления выделением одного элемента в списке по индексу. */

import { ref } from 'vue';

type Boundary = 'start' | 'end';

export function clampIndex(index: number, length: number): number {
  return Math.max(0, Math.min(index, Math.max(length - 1, 0)));
}

export function syncIndexedSelection<T extends string | number>(
  selectedIndex: { value: number },
  values: T[],
  activeValue: T | null | undefined,
): void {
  if (values.length === 0) {
    selectedIndex.value = 0;
    return;
  }

  const activeIndex = activeValue === null || activeValue === undefined ? -1 : values.indexOf(activeValue);
  selectedIndex.value = activeIndex >= 0 ? activeIndex : clampIndex(selectedIndex.value, values.length);
}

export function useIndexedSelection(initialIndex = 0) {
  const selectedIndex = ref(initialIndex);

  function selectIndex(index: number, length: number): void {
    selectedIndex.value = clampIndex(index, length);
  }

  function moveSelection(length: number, step: number): void {
    if (length === 0) {
      selectedIndex.value = 0;
      return;
    }

    selectedIndex.value = clampIndex(selectedIndex.value + step, length);
  }

  function selectBoundary(length: number, boundary: Boundary): void {
    if (length === 0) {
      selectedIndex.value = 0;
      return;
    }

    selectedIndex.value = boundary === 'start' ? 0 : length - 1;
  }

  return {
    selectedIndex,
    selectIndex,
    moveSelection,
    selectBoundary,
  };
}
