import { ref, shallowRef, watch } from 'vue';

import { createEqualizer, equalizer } from './equalizer';

export const visualisationModes = ['off', 'equalizer', 'wave', 'mirror', 'orbit', 'ribbons', 'particles', 'aurora', 'tunnel', 'terrain', 'supernova', 'prism', 'neonRain'] as const;
export type VisualisationMode = typeof visualisationModes[number];

const storageKey = 'shumi.player.visualisation';
const colorStorageKey = 'shumi.player.visualisationColor';
const saved = typeof window === 'undefined' ? null : window.localStorage.getItem(storageKey);
const savedColor = typeof window === 'undefined' ? null : window.localStorage.getItem(colorStorageKey);
export const visualisationMode = ref<VisualisationMode>(
  visualisationModes.find((mode) => mode === saved) ?? 'off',
);
export const visualisationColor = ref<string | null>(
  savedColor && /^#[0-9a-f]{6}$/i.test(savedColor) ? savedColor : null,
);
export const visualisationAnalyser = shallowRef<AnalyserNode | null>(null);
let audio: HTMLAudioElement | null = null;
let context: AudioContext | null = null;

let stopEqualizer: (() => void) | undefined;
watch(() => equalizer.enabled, startVisualisation);

export function registerVisualisationAudio(element: HTMLAudioElement | null): void {
  audio = element;
  if (!element && context) {
    stopEqualizer?.();
    void context.close();
    context = null;
    visualisationAnalyser.value = null;
  }
}

export function startVisualisation(): void {
  if (!audio || (!context && visualisationMode.value === 'off' && !equalizer.enabled)) return;
  try {
    if (!context) {
      const nextContext = new AudioContext();
      const analyser = nextContext.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.8;
      const chain = createEqualizer(nextContext, analyser);
      stopEqualizer = chain.stop;
      const source = nextContext.createMediaElementSource(audio);
      source.connect(chain.input);
      analyser.connect(nextContext.destination);
      context = nextContext;
      visualisationAnalyser.value = analyser;
    }
    if (context.state === 'suspended') void context.resume();
  } catch (error) {
    console.warn('Audio visualisation is unavailable', error);
  }
}

export function setVisualisationMode(mode: VisualisationMode): void {
  visualisationMode.value = mode;
  window.localStorage.setItem(storageKey, mode);
  startVisualisation();
}

export function setVisualisationColor(color: string | null): void {
  if (color !== null && !/^#[0-9a-f]{6}$/i.test(color)) return;
  visualisationColor.value = color;
  if (color === null) window.localStorage.removeItem(colorStorageKey);
  else window.localStorage.setItem(colorStorageKey, color);
}
