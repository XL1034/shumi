<template>
  <div
    class="cover-deck"
    tabindex="0"
    aria-label="Обложки вложенных папок"
    @wheel.prevent="handleWheel"
    @keydown.left.prevent="move(-1)"
    @keydown.right.prevent="move(1)"
    @keydown.enter.prevent="openFront"
    @pointerdown="handlePointerDown"
    @pointerup="handlePointerUp"
  >
    <button
      v-for="(card, index) in visibleCards"
      :key="card.path"
      type="button"
      class="cover-deck__card"
      v-context-menu="mediaMenus.folderMenu(card.path, card.title)"
      :class="`cover-deck__card--${4 - visibleCards.length + index}`"
      :aria-label="index === 0 ? `Открыть ${card.title}` : `Показать ${card.title}`"
      @click="handleCardClick(card.path, index)"
    >
      <img :src="card.cover" alt="">
    </button>
  </div>
</template>

<script setup lang="ts">
import { vContextMenu } from 'src/directives/contextMenu';
import { useMediaMenus } from 'src/composables/useMediaMenus';
import { computed, ref } from 'vue';

export interface AlbumCoverDeckCard {
  path: string;
  title: string;
  cover: string;
}

const props = defineProps<{ cards: AlbumCoverDeckCard[]; modelValue: string | null }>();
const emit = defineEmits<{
  'update:modelValue': [path: string];
  open: [path: string];
}>();
const mediaMenus = useMediaMenus();
const pointerStartX = ref<number | null>(null);
let lastWheelAt = 0;

const selectedIndex = computed(() => {
  const index = props.cards.findIndex((card) => card.path === props.modelValue);
  return index < 0 ? 0 : index;
});
const visibleCards = computed(() => Array.from(
  { length: Math.min(props.cards.length, 4) },
  (_, offset) => props.cards[(selectedIndex.value + offset) % props.cards.length]!,
).reverse());

function move(direction: number): void {
  if (props.cards.length < 2) return;
  const nextIndex = (selectedIndex.value + direction + props.cards.length) % props.cards.length;
  emit('update:modelValue', props.cards[nextIndex]!.path);
}

function handleWheel(event: WheelEvent): void {
  const now = performance.now();
  if (now - lastWheelAt < 260 || Math.abs(event.deltaY) < 4) return;
  lastWheelAt = now;
  move(event.deltaY > 0 ? 1 : -1);
}

function handlePointerDown(event: PointerEvent): void {
  if (event.button === 0) pointerStartX.value = event.clientX;
}

function handlePointerUp(event: PointerEvent): void {
  if (pointerStartX.value === null) return;
  const delta = event.clientX - pointerStartX.value;
  pointerStartX.value = null;
  if (Math.abs(delta) >= 28) move(delta < 0 ? 1 : -1);
}

function handleCardClick(path: string, reversedIndex: number): void {
  const depth = visibleCards.value.length - 1 - reversedIndex;
  if (depth === 0) emit('open', path);
  else emit('update:modelValue', path);
}

function openFront(): void {
  const card = props.cards[selectedIndex.value];
  if (card !== undefined) emit('open', card.path);
}
</script>

<style scoped lang="scss">
.cover-deck {
  position: relative;
  flex: 0 0 var(--context-hero-cover-size, 188px);
  width: var(--context-hero-cover-size, 188px);
  height: var(--context-hero-cover-size, 188px);
  perspective: 720px;
  touch-action: pan-y;
  outline: none;
}

.cover-deck:focus-visible {
  border-radius: var(--radius-card);
  box-shadow: 0 0 0 3px var(--accent-line);
}

.cover-deck__card {
  position: absolute;
  width: 82%;
  height: 82%;
  padding: 0;
  overflow: hidden;
  border: 0;
  border-radius: var(--radius-card);
  background: var(--surface-strong);
  box-shadow: 0 18px 45px rgba(12, 16, 22, 0.24);
  cursor: pointer;
  transform-origin: center bottom;
  transition: inset 420ms cubic-bezier(0.2, 0.8, 0.2, 1), transform 420ms cubic-bezier(0.2, 0.8, 0.2, 1), opacity 320ms ease;
}

.cover-deck__card img { width: 100%; height: 100%; object-fit: cover; }
.cover-deck__card--0 { top: -3%; left: 23%; z-index: 1; opacity: 0.55; transform: rotateY(-12deg) scale(0.88); }
.cover-deck__card--1 { top: 4%; left: 16%; z-index: 2; opacity: 0.7; transform: rotateY(-9deg) scale(0.92); }
.cover-deck__card--2 { top: 11%; left: 9%; z-index: 3; opacity: 0.86; transform: rotateY(-5deg) scale(0.96); }
.cover-deck__card--3 { top: 18%; left: 2%; z-index: 4; opacity: 1; transform: rotateY(0) scale(1); }

@media (prefers-reduced-motion: reduce) {
  .cover-deck__card { transition: none; }
}
</style>
