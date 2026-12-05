<template>
  <canvas ref="canvas" class="player-visualisation" :style="visualisationColor ? { color: visualisationColor } : undefined" aria-hidden="true" />
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { usePlayerStore } from 'src/stores/player';
import { visualisationAnalyser, visualisationColor, visualisationMode } from 'src/utils/playerVisualisation';

const canvas = ref<HTMLCanvasElement | null>(null);
const player = usePlayerStore();
let frame = 0;
let reducedMotion: MediaQueryList;
let observer: ResizeObserver;
let width = 0;
let height = 0;

function resize(): void {
  const element = canvas.value;
  if (!element) return;
  const bounds = element.getBoundingClientRect();
  width = bounds.width;
  height = bounds.height;
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  element.width = Math.round(width * ratio);
  element.height = Math.round(height * ratio);
  element.getContext('2d')?.setTransform(ratio, 0, 0, ratio, 0, 0);
}

function draw(time: number): void {
  const element = canvas.value;
  const ctx = element?.getContext('2d');
  const analyser = visualisationAnalyser.value;
  if (!ctx || !analyser || !player.isPlaying || visualisationMode.value === 'off' || reducedMotion.matches || document.hidden) return;
  const bins = new Uint8Array(analyser.frequencyBinCount);
  analyser.getByteFrequencyData(bins);
  const level = (index: number) => (bins[Math.min(index, bins.length - 1)] ?? 0) / 255;
  const bass = (level(1) + level(2) + level(3)) / 3;
  ctx.clearRect(0, 0, width, height);
  ctx.strokeStyle = getComputedStyle(element!).color;
  ctx.fillStyle = ctx.strokeStyle;
  ctx.lineWidth = 1.5;
  const mode = visualisationMode.value;
  if (mode === 'equalizer' || mode === 'mirror') {
    const count = 64;
    const step = width / count;
    for (let i = 0; i < count; i++) {
      const value = level(Math.floor((i / count) ** 2 * 100));
      const bar = Math.max(2, value * height * 0.8);
      ctx.globalAlpha = 0.12 + value * 0.35;
      ctx.fillRect(i * step + 2, mode === 'mirror' ? (height - bar) / 2 : height - bar, Math.max(1, step - 4), bar);
    }
  } else if (mode === 'wave' || mode === 'ribbons') {
    const lines = mode === 'wave' ? 3 : 7;
    for (let line = 0; line < lines; line++) {
      ctx.beginPath();
      ctx.globalAlpha = 0.16 + bass * 0.18;
      for (let x = 0; x <= width; x += 8) {
        const frequency = level(Math.floor(x / width * 55));
        const y = height / 2 + Math.sin(x / (45 + line * 14) + time / 1000 * (0.5 + line * 0.08) + line) * (8 + frequency * height * 0.35) + (line - lines / 2) * 5;
        if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  } else if (mode === 'orbit') {
    for (let i = 0; i < 12; i++) {
      const x = width * (i + 0.5) / 12;
      const radius = 8 + level(i * 3) * height * 0.45;
      ctx.globalAlpha = 0.1 + level(i * 3) * 0.3;
      ctx.beginPath();
      ctx.ellipse(x, height / 2, radius * 1.7, radius * 0.55, time / 7000 + i, 0, Math.PI * 2);
      ctx.stroke();
    }
  } else if (mode === 'supernova') {
    const cx = width * 0.5;
    const cy = height * 0.5;
    const pulse = 0.65 + bass * 0.8;
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, width * 0.45);
    glow.addColorStop(0, 'rgba(255, 220, 180, 0.45)');
    glow.addColorStop(0.08, 'rgba(255, 80, 125, 0.3)');
    glow.addColorStop(0.3, 'rgba(122, 50, 255, 0.15)');
    glow.addColorStop(1, 'transparent');
    ctx.globalAlpha = pulse;
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, width, height);
    for (let i = 0; i < 100; i++) {
      const angle = i * 2.39996 + time * 0.00008;
      const energy = level(2 + i % 55);
      const distance = (0.05 + ((i * 37 % 100) / 100) * 0.48) * width;
      const x = cx + Math.cos(angle) * distance;
      const y = cy + Math.sin(angle) * distance * height / width * 1.6;
      const length = (8 + energy * 60 + bass * 20) * (0.3 + distance / width);
      ctx.strokeStyle = `hsla(${(i * 3 + time / 80) % 360}, 100%, 72%, ${0.18 + energy * 0.65})`;
      ctx.lineWidth = 0.5 + energy * 2;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + Math.cos(angle) * length, y + Math.sin(angle) * length * height / width * 1.6);
      ctx.stroke();
    }
    ctx.restore();
  } else if (mode === 'prism') {
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    for (let ribbon = 0; ribbon < 12; ribbon++) {
      const energy = level(2 + ribbon * 4);
      const hue = (ribbon * 28 + time / 100) % 360;
      ctx.beginPath();
      for (let x = 0; x <= width; x += 8) {
        const wave = Math.sin(x / (90 + ribbon * 9) + time / (900 + ribbon * 55) + ribbon * 0.7);
        const y = height * 0.5 + wave * height * (0.1 + energy * 0.34) + Math.sin(x / 180 - time / 1600) * height * 0.15;
        if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = `hsla(${hue}, 100%, 70%, ${0.15 + energy * 0.45})`;
      ctx.lineWidth = 1.5 + energy * 4;
      ctx.shadowColor = `hsl(${hue}, 100%, 60%)`;
      ctx.shadowBlur = 12 + energy * 14;
      ctx.stroke();
    }
    ctx.restore();
  } else if (mode === 'neonRain') {
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    for (let i = 0; i < 110; i++) {
      const energy = level(1 + i % 60);
      const x = ((i * 137.508) % (width + 60)) - 30;
      const speed = 0.025 + (i % 7) * 0.009 + energy * 0.04;
      const y = ((time * speed + i * 73) % (height + 100)) - 50;
      const length = 8 + energy * 38 + bass * 12;
      const hue = 175 + (i % 5) * 34;
      const trail = ctx.createLinearGradient(x, y - length, x, y);
      trail.addColorStop(0, 'transparent');
      trail.addColorStop(1, `hsla(${hue}, 100%, 70%, ${0.3 + energy * 0.65})`);
      ctx.strokeStyle = trail;
      ctx.lineWidth = 1 + energy * 2.5;
      ctx.beginPath();
      ctx.moveTo(x, y - length);
      ctx.lineTo(x, y);
      ctx.stroke();
      ctx.fillStyle = `hsla(${hue}, 100%, 85%, ${0.25 + energy * 0.65})`;
      ctx.beginPath();
      ctx.arc(x, y, 0.7 + energy * 1.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  } else if (mode === 'aurora') {
    ctx.save();
    for (let band = 0; band < 5; band++) {
      const energy = level(2 + band * 5);
      const center = width * (0.12 + band * 0.2) + Math.sin(time / 2400 + band * 2) * width * 0.06;
      const spread = width * (0.12 + energy * 0.12);
      const glow = ctx.createRadialGradient(center, height * 0.35, 0, center, height * 0.35, spread);
      glow.addColorStop(0, ctx.strokeStyle);
      glow.addColorStop(1, 'transparent');
      ctx.fillStyle = glow;
      ctx.globalAlpha = 0.08 + energy * 0.18;
      ctx.fillRect(center - spread, 0, spread * 2, height);
      ctx.beginPath();
      for (let x = 0; x <= width; x += 6) {
        const y = height * (0.5 + band * 0.045) + Math.sin(x / (90 + band * 22) + time / 1800 + band) * height * (0.08 + energy * 0.2);
        if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.globalAlpha = 0.12 + energy * 0.3;
      ctx.lineWidth = 1 + energy * 2;
      ctx.stroke();
    }
    ctx.restore();
  } else if (mode === 'tunnel') {
    const cx = width / 2;
    const cy = height / 2;
    const phase = (time / 2200) % 1;
    for (let ring = 0; ring < 15; ring++) {
      const depth = (ring + phase) / 15;
      const scale = depth * depth;
      const energy = level(2 + ring * 3);
      ctx.beginPath();
      ctx.ellipse(cx, cy, 12 + scale * width * 0.7, 3 + scale * height * (0.7 + bass * 0.35), 0, 0, Math.PI * 2);
      ctx.globalAlpha = (1 - depth * 0.6) * (0.08 + energy * 0.3);
      ctx.lineWidth = 0.7 + depth * 1.8;
      ctx.stroke();
    }
    for (let ray = 0; ray < 20; ray++) {
      const angle = ray * Math.PI * 2 / 20 + time / 18000;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(angle) * 12, cy + Math.sin(angle) * 3);
      ctx.lineTo(cx + Math.cos(angle) * width * 0.7, cy + Math.sin(angle) * height);
      ctx.globalAlpha = 0.05 + level(ray * 3) * 0.13;
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  } else if (mode === 'terrain') {
    for (let layer = 7; layer >= 0; layer--) {
      const baseline = height * (0.18 + layer * 0.115);
      ctx.beginPath();
      for (let x = 0; x <= width; x += 8) {
        const energy = level(Math.floor((x / width) * 55));
        const detail = Math.sin(x / 38 + time / 1200 + layer * 0.7) * 0.35 + Math.sin(x / 83 - time / 2100 + layer) * 0.65;
        const y = baseline - energy * height * (0.12 + layer * 0.015) + detail * height * 0.045;
        if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.globalAlpha = 0.1 + (7 - layer) * 0.025 + bass * 0.1;
      ctx.lineWidth = 1 + (7 - layer) * 0.12;
      ctx.stroke();
    }
  } else {
    for (let i = 0; i < 70; i++) {
      const energy = level(i);
      const x = ((i * 137.5 + time * (0.006 + (i % 4) * 0.003)) % (width + 20)) - 10;
      const y = height * (0.15 + ((i * 53) % 100) / 145) + Math.sin(time / 1000 + i) * energy * 12;
      ctx.globalAlpha = 0.1 + energy * 0.45;
      ctx.beginPath();
      ctx.arc(x, y, 1 + energy * 4, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.globalAlpha = 1;
  frame = requestAnimationFrame(draw);
}

function update(): void {
  cancelAnimationFrame(frame);
  canvas.value?.getContext('2d')?.clearRect(0, 0, width, height);
  if (visualisationMode.value !== 'off' && player.isPlaying && !reducedMotion.matches && !document.hidden) {
    frame = requestAnimationFrame(draw);
  }
}

onMounted(() => {
  reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  reducedMotion.addEventListener('change', update);
  document.addEventListener('visibilitychange', update);
  observer = new ResizeObserver(resize);
  if (canvas.value) observer.observe(canvas.value);
  resize();
  update();
});
watch([visualisationMode, visualisationAnalyser, () => player.isPlaying], () => { if (reducedMotion) update(); });
onBeforeUnmount(() => {
  cancelAnimationFrame(frame);
  observer.disconnect();
  reducedMotion.removeEventListener('change', update);
  document.removeEventListener('visibilitychange', update);
});
</script>
