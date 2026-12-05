<template>
  <div
    ref="rootElement"
    class="listening-heart"
    :style="visualisationColor ? { '--effect-color': visualisationColor } : undefined"
    :class="{
      'listening-heart--active': active,
      'listening-heart--favorite': activeFavorite,
    }"
  >
    <q-btn
      flat
      round
      class="listening-heart__button"
      :icon="favorite ? 'favorite' : 'favorite_border'"
      :text-color="favorite ? 'primary' : undefined"
      :disable="disabled"
      :aria-label="label"
      @click="emit('activate')"
    />
    <template v-if="active && !activeFavorite">
      <q-icon
        v-for="particle in particles"
        :key="particle.id"
        name="favorite"
        class="listening-heart__particle"
        :style="particle.style"
        aria-hidden="true"
      />
    </template>
  </div>
</template>

<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, watch } from 'vue';
import type { CSSProperties } from 'vue';
import { visualisationColor } from 'src/utils/playerVisualisation';

const props = withDefaults(defineProps<{
  triggerId: number;
  strength: number;
  favorite: boolean;
  enabled?: boolean;
  disabled?: boolean;
  label?: string;
}>(), {
  enabled: true,
  disabled: false,
  label: 'Favorite',
});

const emit = defineEmits<{ activate: [] }>();
const rootElement = ref<HTMLElement | null>(null);
const active = ref(false);
const activeFavorite = ref(false);
const particles = ref<Array<{ id: number; style: CSSProperties }>>([]);
let animationHandle: number | null = null;
let particleLifetime = 1100;

function randomBetween(minimum: number, maximum: number): number {
  return minimum + Math.random() * (maximum - minimum);
}

function createParticles(): Array<{ id: number; style: CSSProperties }> {
  const count = [3, 7, 14][Math.max(1, Math.min(3, props.strength)) - 1]!;
  const buttonTop = rootElement.value?.getBoundingClientRect().top ?? window.innerHeight;
  const horizontalSpread = Math.min(150, window.innerWidth * 0.12);
  particleLifetime = 0;

  return Array.from({ length: count }, (_, index) => {
    const spreadPosition = count === 1 ? 0 : index / (count - 1);
    const x = -horizontalSpread + spreadPosition * horizontalSpread * 2 + randomBetween(-24, 24);
    const firstX = x * 0.18 + randomBetween(-38, 38);
    const secondX = x * 0.48 + randomBetween(-46, 46);
    const thirdX = x * 0.78 + randomBetween(-34, 34);
    const rise = Math.max(120, buttonTop - randomBetween(8, 56));
    const duration = Math.min(4400, Math.max(1700, rise / randomBetween(480, 620) * 1000));
    const delay = randomBetween(0, 180 + props.strength * 240);
    particleLifetime = Math.max(particleLifetime, duration + delay);

    const rotation = randomBetween(-38, 38);
    return {
      id: index,
      style: {
        '--heart-x': `${x.toFixed(1)}px`,
        '--heart-x-1': `${firstX.toFixed(1)}px`,
        '--heart-x-2': `${secondX.toFixed(1)}px`,
        '--heart-x-3': `${thirdX.toFixed(1)}px`,
        '--heart-y-1': `${(-rise * 0.24).toFixed(1)}px`,
        '--heart-y-2': `${(-rise * 0.5).toFixed(1)}px`,
        '--heart-y-3': `${(-rise * 0.76).toFixed(1)}px`,
        '--heart-y': `${(-rise).toFixed(1)}px`,
        '--heart-rotate': `${rotation.toFixed(1)}deg`,
        '--heart-rotate-1': `${randomBetween(-18, 18).toFixed(1)}deg`,
        '--heart-rotate-2': `${randomBetween(-24, 24).toFixed(1)}deg`,
        '--heart-rotate-3': `${randomBetween(-30, 30).toFixed(1)}deg`,
        '--heart-delay': `${Math.round(delay)}ms`,
        '--heart-duration': `${Math.round(duration)}ms`,
        '--heart-scale': randomBetween(0.78, 1.34).toFixed(2),
      } as CSSProperties,
    };
  });
}

watch(
  () => props.triggerId,
  async (triggerId, previousId) => {
    if (triggerId === previousId || !props.enabled) return;

    if (animationHandle !== null) window.clearTimeout(animationHandle);
    active.value = false;
    activeFavorite.value = props.favorite;
    particles.value = activeFavorite.value ? [] : createParticles();
    await nextTick();
    active.value = true;
    animationHandle = window.setTimeout(() => {
      active.value = false;
      animationHandle = null;
    }, activeFavorite.value ? 1100 : particleLifetime + 150);
  },
);

onBeforeUnmount(() => {
  if (animationHandle !== null) window.clearTimeout(animationHandle);
});
</script>

<style scoped lang="scss">
.listening-heart {
  position: relative;
  width: 36px;
  height: 36px;
  flex: 0 0 36px;
  overflow: visible;
}

.listening-heart__button {
  width: 36px;
  height: 36px;
  border: 1px solid var(--line-soft);
  background: var(--surface-subtle);
}

.listening-heart--active:not(.listening-heart--favorite) .listening-heart__button {
  animation: listening-heart-pulse 620ms cubic-bezier(0.2, 0.8, 0.25, 1);
}

.listening-heart--active .listening-heart__button :deep(.q-icon) {
  color: var(--effect-color, var(--accent));
}

.listening-heart--active.listening-heart--favorite::before {
  position: absolute;
  inset: 2px;
  border: 2px solid var(--effect-color, var(--accent));
  border-radius: 50%;
  content: '';
  pointer-events: none;
  animation: listening-heartbeat-ring 850ms ease-out both;
}

.listening-heart--active.listening-heart--favorite :deep(.q-icon) {
  animation: listening-heartbeat-icon 850ms cubic-bezier(0.22, 0.9, 0.3, 1) both;
}

.listening-heart__particle {
  position: absolute;
  top: -6px;
  left: -6px;
  z-index: 20;
  color: var(--effect-color, var(--accent));
  font-size: 48px;
  pointer-events: none;
  opacity: 0;
  filter: drop-shadow(0 5px 12px color-mix(in srgb, var(--effect-color, var(--accent)) 42%, transparent));
  animation: listening-heart-rise var(--heart-duration) cubic-bezier(0.16, 0.68, 0.24, 1) var(--heart-delay) both;
}

@keyframes listening-heart-pulse {
  0%, 100% { transform: scale(1); }
  35% { transform: scale(1.3); filter: drop-shadow(0 0 8px var(--effect-color, var(--accent))); }
  65% { transform: scale(0.94); }
}

@keyframes listening-heartbeat-icon {
  0%, 100% { transform: scale(1); filter: none; }
  20% { transform: scale(1.58); filter: drop-shadow(0 0 9px var(--effect-color, var(--accent))); }
  38% { transform: scale(0.88); }
  58% { transform: scale(1.38); filter: drop-shadow(0 0 6px var(--effect-color, var(--accent))); }
  76% { transform: scale(0.96); }
}

@keyframes listening-heartbeat-ring {
  0% { transform: scale(0.65); opacity: 0; }
  20% { opacity: 0.65; }
  75%, 100% { transform: scale(1.65); opacity: 0; }
}

@keyframes listening-heart-rise {
  0% { transform: translate(0, 0) scale(0.45) rotate(0); opacity: 0; }
  8% { opacity: 1; }
  24% {
    transform: translate(var(--heart-x-1), var(--heart-y-1)) scale(var(--heart-scale)) rotate(var(--heart-rotate-1));
    opacity: 1;
  }
  50% {
    transform: translate(var(--heart-x-2), var(--heart-y-2)) scale(var(--heart-scale)) rotate(var(--heart-rotate-2));
    opacity: 1;
  }
  76% {
    transform: translate(var(--heart-x-3), var(--heart-y-3)) scale(var(--heart-scale)) rotate(var(--heart-rotate-3));
    opacity: 0.96;
  }
  90% {
    opacity: 0.82;
  }
  100% {
    transform: translate(var(--heart-x), var(--heart-y)) scale(var(--heart-scale)) rotate(var(--heart-rotate));
    opacity: 0;
  }
}

@media (prefers-reduced-motion: reduce) {
  .listening-heart--active .listening-heart__button {
    animation: none;
    color: var(--effect-color, var(--accent));
  }

  .listening-heart__particle {
    display: none;
  }

  .listening-heart--active.listening-heart--favorite::before,
  .listening-heart--active.listening-heart--favorite :deep(.q-icon) {
    animation: none;
  }
}
</style>
