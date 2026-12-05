<template>
  <q-btn flat round label="EQ" :aria-label="t('player.eq.title')"
    :color="equalizer.enabled ? 'primary' : undefined" @click="open = true">
    <q-tooltip>{{ t('player.eq.title') }}</q-tooltip>
  </q-btn>
  <q-dialog v-model="open" @hide="stroke = null">
    <q-card class="eq">
      <header class="row items-center q-gutter-x-sm">
        <strong class="col">{{ t('player.eq.title') }}</strong>
        <q-toggle v-model="equalizer.enabled" :label="t('player.eq.on')" />
        <q-btn flat dense :label="t('player.eq.presets')">
          <q-menu>
            <q-list dense>
              <q-item v-for="(_, name) in presets" :key="name" v-close-popup clickable
                @click="applyPreset(name)">
                <q-item-section>{{ t('player.eq.' + name) }}</q-item-section>
              </q-item>
            </q-list>
          </q-menu>
        </q-btn>
        <q-btn v-close-popup flat round dense icon="close" :aria-label="$q.lang.label.close" />
      </header>
      <svg class="eq-curve" viewBox="0 0 100 28" preserveAspectRatio="none" aria-hidden="true">
        <path d="M0 14H100" stroke="currentColor" opacity=".3" vector-effect="non-scaling-stroke" />
        <polyline :points="points" fill="none" stroke="var(--accent)" stroke-width="2" vector-effect="non-scaling-stroke" />
      </svg>
      <div class="eq-controls" @pointermove="draw" @pointerup="finishStroke"
        @pointercancel="cancelStroke" @lostpointercapture="cancelStroke">
        <div v-for="(label, i) in labels" :key="label" class="eq-channel">
          <small>{{ levels[i] }} dB</small>
          <div class="eq-track" :class="{ 'eq-band': i > 0 }" @pointerdown="startStroke(i, $event)">
            <q-slider vertical reverse :min="-12" :max="12" :step="1" :model-value="levels[i] ?? 0"
            :aria-label="i === 0 ? t('player.eq.preamp') : frequencies[i - 1] + ' Hz'"
            @update:model-value="setLevel(i, $event)" />
          </div>
          <small>{{ label }}</small>
        </div>
      </div>
    </q-card>
  </q-dialog>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { equalizer, frequencies, presets } from 'src/utils/equalizer';

const { t } = useI18n();
const open = ref(false);
const labels = ['Preamp', ...frequencies.map(f => f >= 1000 ? f / 1000 + 'k' : String(f))];
const levels = computed(() => [equalizer.preamp, ...equalizer.bands]);
const points = computed(() => equalizer.bands.map((gain, i) =>
  [100 * i / (frequencies.length - 1), 14 - gain].join(',')).join(' '));

let stroke: {
  pointer: number;
  bounds: DOMRect[];
  index: number;
  gain: number;
} | null = null;

function gainAt(y: number, bounds: DOMRect) {
  return Math.max(-12, Math.min(12, Math.round(12 - 24 * (y - bounds.top) / bounds.height)));
}

function startStroke(channel: number, event: PointerEvent) {
  if (channel === 0 || event.button !== 0 || stroke) return;
  const track = event.currentTarget as HTMLElement;
  const controls = track.closest<HTMLElement>('.eq-controls')!;
  const bounds = Array.from(controls.querySelectorAll('.eq-band'), el => el.getBoundingClientRect());
  const index = channel - 1;
  const gain = gainAt(event.clientY, track.getBoundingClientRect());
  event.preventDefault();
  track.querySelector<HTMLElement>('[role="slider"]')?.focus({ preventScroll: true });
  controls.setPointerCapture(event.pointerId);
  stroke = { pointer: event.pointerId, bounds, index, gain };
  equalizer.bands[index] = gain;
}

function draw(event: PointerEvent) {
  if (!stroke || stroke.pointer !== event.pointerId) return;
  const { bounds, index, gain } = stroke;
  const next = bounds.findIndex(rect => event.clientX < rect.right);
  const target = next === -1 ? bounds.length - 1 : next;
  const nextGain = gainAt(event.clientY, bounds[target]!);
  // A quick sweep can cross several bands between pointer events.
  const step = Math.sign(target - index);
  for (let i = index; i !== target; ) {
    i += step;
    equalizer.bands[i] = Math.round(gain + (nextGain - gain) * (i - index) / (target - index));
  }
  equalizer.bands[target] = nextGain;
  stroke.index = target;
  stroke.gain = nextGain;
}

function finishStroke(event: PointerEvent) {
  draw(event);
  cancelStroke(event);
}

function cancelStroke(event: PointerEvent) {
  if (stroke?.pointer === event.pointerId) stroke = null;
}

function setLevel(index: number, value: number | null) {
  if (value === null) return;
  if (index === 0) equalizer.preamp = value;
  else equalizer.bands[index - 1] = value;
}
function applyPreset(name: keyof typeof presets) {
  if (name === 'flat') equalizer.preamp = 0;
  equalizer.bands = [...presets[name]];
}
</script>

<style scoped>
.eq { width: 520px; padding: 16px; background: var(--panel-bg); color: var(--text-main); }
.eq-curve { width: 100%; height: 38px; margin-block: 12px; background: var(--page-shell-bg); }
.eq-controls { display: flex; overflow-x: auto; }
.eq-channel { flex: 1 0 29px; display: grid; justify-items: center; gap: 6px; white-space: nowrap; }
.eq-channel:first-child { margin-right: 8px; }
.eq-track { display: grid; width: 100%; justify-items: center; }
.eq-band { touch-action: none; cursor: crosshair; user-select: none; }
.eq-band .q-slider { pointer-events: none; }
.eq-channel .q-slider { height: 116px; }
</style>
