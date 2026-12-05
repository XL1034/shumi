<template>
  <div class="buffered-seek-slider">
    <div class="buffered-seek-slider__rail" aria-hidden="true">
      <span
        v-for="range in normalizedRanges"
        :key="`${range.start}-${range.end}`"
        class="buffered-seek-slider__range"
        :style="rangeStyle(range)"
      />
    </div>
    <q-slider
      :model-value="modelValue"
      :min="0"
      :max="safeDuration"
      :step="step"
      color="primary"
      track-color="transparent"
      inner-track-color="transparent"
      :track-size="trackSize"
      :thumb-size="thumbSize"
      :aria-label="label"
      @update:model-value="emit('update:modelValue', $event ?? 0)"
    />
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { CSSProperties } from 'vue';
import type { BufferedTimeRange } from 'src/utils/audioBuffer';

const props = withDefaults(defineProps<{
  modelValue: number;
  duration: number;
  bufferedRanges: BufferedTimeRange[];
  label: string;
  step?: number;
  trackSize?: string;
  thumbSize?: string;
}>(), {
  step: 1,
  trackSize: '6px',
  thumbSize: '18px',
});

const emit = defineEmits<{
  'update:modelValue': [value: number];
}>();

const safeDuration = computed(() => Math.max(props.duration, props.modelValue, 1));
const normalizedRanges = computed(() => props.bufferedRanges
  .map((range) => ({
    start: Math.max(0, Math.min(range.start, safeDuration.value)),
    end: Math.max(0, Math.min(range.end, safeDuration.value)),
  }))
  .filter((range) => range.end > range.start));

function rangeStyle(range: BufferedTimeRange): CSSProperties {
  return {
    left: `${(range.start / safeDuration.value) * 100}%`,
    width: `${((range.end - range.start) / safeDuration.value) * 100}%`,
  };
}
</script>

<style scoped>
.buffered-seek-slider {
  position: relative;
  min-width: 0;
}

.buffered-seek-slider__rail {
  position: absolute;
  top: 50%;
  right: 0;
  left: 0;
  height: 6px;
  overflow: hidden;
  border-radius: var(--radius-pill);
  background: var(--line-soft);
  transform: translateY(-50%);
  pointer-events: none;
}

.buffered-seek-slider__range {
  position: absolute;
  top: 0;
  bottom: 0;
  border-radius: var(--radius-pill);
  background: color-mix(in srgb, var(--accent) 38%, var(--surface-subtle));
}

.buffered-seek-slider :deep(.q-slider) {
  position: relative;
  z-index: 1;
}
</style>
