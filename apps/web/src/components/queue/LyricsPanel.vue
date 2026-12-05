<!-- Панель текстов песен: отображает синхронизированные или обычные тексты для текущего трека. -->
<template>
  <div
    class="queue-panel__section queue-panel__section--lyrics"
    data-panel-focus-default="right"
    tabindex="0"
    @focus="keyboardPanel.setActivePanel('right')"
  >
    <div class="queue-panel__lyrics-head">
      <div class="queue-panel__section-title">
        {{ t('layout.lyrics') }}
      </div>
      <q-btn
        flat
        no-caps
        dense
        icon="refresh"
        :disable="player.currentTrack === null || activeLyrics?.canRefresh === false"
        :loading="lyrics.loading"
        :label="t('lyrics.refresh')"
        @click="refreshCurrentTrackLyrics"
      />
    </div>

    <div v-if="player.currentTrack === null" class="queue-panel__lyrics-empty">
      {{ t('lyrics.noTrack') }}
    </div>

    <div v-else-if="lyrics.loading && activeLyrics === null" class="queue-panel__lyrics-empty">
      {{ t('lyrics.loading') }}
    </div>

    <div v-else-if="activeLyrics?.status === 'disabled'" class="queue-panel__lyrics-empty">
      {{ t('lyrics.disabled') }}
    </div>

    <div v-else-if="activeLyrics?.status === 'missing'" class="queue-panel__lyrics-empty">
      {{ t('lyrics.missing') }}
    </div>

    <div v-else-if="activeLyrics?.status === 'error'" class="queue-panel__lyrics-empty">
      {{ activeLyrics.error || t('lyrics.error') }}
    </div>

    <template v-else-if="activeLyrics?.status === 'ready'">
      <div class="queue-panel__lyrics-meta">
        <span>{{ activeLyrics.provider || '—' }}</span>
        <span>{{ activeLyrics.kind === 'synced' ? t('lyrics.synced') : t('lyrics.plain') }}</span>
        <span v-if="activeLyrics.fetchedAt">{{ t('lyrics.fetchedAt', { value: formatFetchedAt(activeLyrics.fetchedAt) }) }}</span>
      </div>

      <div
        v-if="activeLyrics.kind === 'synced' && activeLyrics.lines.length > 0"
        ref="lyricsLinesElement"
        class="queue-panel__lyrics-lines"
      >
        <div
          v-for="(line, index) in activeLyrics.lines"
          :key="`${line.timeMs}-${index}`"
          class="queue-panel__lyrics-line"
          :class="lyricsLineClasses(index)"
          :data-lyrics-line-active="index === activeLineIndex ? 'true' : 'false'"
          :data-lyrics-line-index="index"
        >
          {{ line.text || '…' }}
        </div>
      </div>

      <pre v-else class="queue-panel__lyrics-plain">{{ activeLyrics.plainLyrics || activeLyrics.syncedLyrics || t('lyrics.missing') }}</pre>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useKeyboardPanelStore } from 'src/stores/keyboardPanel';
import { useLyricsStore } from 'src/stores/lyrics';
import { usePlayerStore } from 'src/stores/player';

const { t, locale } = useI18n();
const keyboardPanel = useKeyboardPanelStore();
const lyrics = useLyricsStore();
const player = usePlayerStore();

const lyricsLinesElement = ref<HTMLDivElement | null>(null);

const activeLyrics = computed(() => lyrics.activeLyrics);

/** Индекс строки, соответствующей текущей позиции воспроизведения (бинарный поиск снизу). */
const activeLineIndex = computed(() => {
  if (activeLyrics.value?.kind !== 'synced' || activeLyrics.value.lines.length === 0) {
    return -1;
  }

  for (let index = activeLyrics.value.lines.length - 1; index >= 0; index -= 1) {
    if (player.currentTime * 1000 >= activeLyrics.value.lines[index]!.timeMs) {
      return index;
    }
  }

  return -1;
});

function lyricsLineClasses(index: number): Record<string, boolean> {
  const distance = index - activeLineIndex.value;

  return {
    'queue-panel__lyrics-line--active': distance === 0,
    'queue-panel__lyrics-line--upcoming': distance > 0 && distance <= 3,
    'queue-panel__lyrics-line--nearby': Math.abs(distance) <= 1,
    'queue-panel__lyrics-line--past': distance < 0,
    'queue-panel__lyrics-line--distant': Math.abs(distance) >= 4,
  };
}

function formatFetchedAt(value: string): string {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return new Intl.DateTimeFormat(locale.value, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

async function loadLyricsForCurrentTrack(force = false): Promise<void> {
  const trackPath = player.currentTrack?.path ?? null;

  if (trackPath === null) {
    lyrics.clear();
    return;
  }

  await lyrics.loadLyrics(trackPath, { force });
}

async function refreshCurrentTrackLyrics(): Promise<void> {
  const trackPath = player.currentTrack?.path ?? null;

  if (trackPath === null) {
    return;
  }

  await lyrics.refreshLyrics(trackPath);
}

/** Оставляет под текущей строфой место для чтения следующей. */
function scrollActiveLyricsLineIntoView(index: number, behavior: ScrollBehavior): void {
  const container = lyricsLinesElement.value;

  if (container === null) {
    return;
  }

  const activeLine = container.querySelector<HTMLElement>(`[data-lyrics-line-index="${index}"]`);
  const nextLine = container.querySelector<HTMLElement>(`[data-lyrics-line-index="${index + 1}"]`);

  if (activeLine === null) {
    return;
  }

  const padding = 28;
  const containerRect = container.getBoundingClientRect();
  const activeRect = activeLine.getBoundingClientRect();
  const previewBottom = nextLine?.getBoundingClientRect().bottom ?? activeRect.bottom;
  const previewHeight = previewBottom - activeRect.top;
  const anchor = Math.max(padding, Math.min(container.clientHeight * 0.3, container.clientHeight - previewHeight - padding));
  const lineTop = activeRect.top - containerRect.top - container.clientTop + container.scrollTop;

  // Запас в конце позволяет удерживать последние строфы на той же высоте.
  container.style.paddingBottom = `${Math.max(container.clientHeight * 0.7, 120)}px`;
  container.scrollTo({ top: Math.max(lineTop - anchor, 0), behavior });
}

// Загружаем тексты при переключении на вкладку или смене трека
watch(
  () => player.currentTrack?.path,
  (trackPath) => {
    if (trackPath === undefined) {
      lyrics.clear();
      return;
    }

    void loadLyricsForCurrentTrack();
  },
  { immediate: true },
);

// Учитываем загрузку текста и открытие панели уже во время воспроизведения.
watch(
  () => [lyricsLinesElement.value, activeLyrics.value, activeLineIndex.value] as const,
  async ([container, currentLyrics, index], previousValue) => {
    if (container === null) {
      return;
    }

    const trackChanged = previousValue?.[1]?.path !== currentLyrics?.path;
    await nextTick();

    if (index < 0) {
      container.scrollTo({ top: 0, behavior: 'auto' });
      return;
    }

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    scrollActiveLyricsLineIntoView(index, trackChanged || reducedMotion ? 'auto' : 'smooth');
  },
);
</script>
