import { reactive, watch } from 'vue';

export const frequencies = [60, 170, 310, 600, 1000, 3000, 6000, 12000, 14000, 16000];
const key = 'shumi.player.equalizer';
const flat = frequencies.map(() => 0);
export const presets = {
  flat,
  bass: [5, 4, 2, 0, 0, 0, 0, 0, 0, 0],
  vocal: [-3, -2, 0, 2, 3, 3, 1, 0, 0, 0],
  rock: [4, 2, -3, -4, -2, 2, 4, 5, 5, 5],
  pop: [-1, 2, 4, 4, 3, 0, -1, -1, -1, -1],
  electronic: [4, 3, 0, -3, -2, 0, 4, 5, 5, 4],
  classical: [0, 0, 0, 0, 0, 0, -3, -3, -3, -5],
  hipHop: [4, 2, -2, -1, 0, 2, 1, 0, 0, 0],
  jazz: [1, 2, 1, 0, 0, 1, 0, 2, 1, 0],
  acoustic: [0, -1, -3, -1, 1, 3, 1, 1, 0, 0],
  softTreble: [0, 0, 0, 0, 0, -1, -3, -4, -5, -5],
};
function level(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(-12, Math.min(12, value)) : 0;
}
export const equalizer = reactive({ enabled: false, preamp: 0, bands: [...flat] });
try {
  const saved = JSON.parse(localStorage.getItem(key) ?? 'null');
  if (saved) {
    equalizer.enabled = saved.enabled === true;
    equalizer.preamp = level(saved.preamp);
    equalizer.bands = frequencies.map((_, i) => level(saved.bands?.[i]));
  }
} catch { /* Use flat settings when storage is unavailable. */ }

watch(equalizer, () => {
  try { localStorage.setItem(key, JSON.stringify(equalizer)); } catch { /* Private browsing */ }
});

export function createEqualizer(context: AudioContext, output: AudioNode) {
  const input = context.createGain();
  let previous: AudioNode = input;
  const filters = frequencies.map((frequency) => {
    const filter = context.createBiquadFilter();
    filter.type = 'peaking';
    filter.frequency.value = Math.min(frequency, context.sampleRate / 2 - 1);
    filter.Q.value = 1.4;
    previous.connect(filter);
    previous = filter;
    return filter;
  });
  previous.connect(output);
  const stop = watch(equalizer, () => {
    const time = context.currentTime;
    input.gain.setTargetAtTime(equalizer.enabled ? 10 ** (equalizer.preamp / 20) : 1, time, 0.01);
    filters.forEach((filter, i) => {
      filter.gain.setTargetAtTime(equalizer.enabled ? equalizer.bands[i] ?? 0 : 0, time, 0.01);
    });
  }, { immediate: true });
  return { input, stop };
}
