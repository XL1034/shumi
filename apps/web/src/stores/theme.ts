/**
 * Стор управления темами оформления.
 * Хранит активную тему, применяет CSS-переменные к документу.
 * Сами палитры хранятся в src/data/themes.ts.
 */

import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import { setCssVar } from 'quasar';
import { useAppSettingsStore } from 'src/stores/appSettings';
import { type ThemePalette, themePalettes } from 'src/data/themes';

// --- Утилиты работы с цветом ---

/** Разбирает HEX-цвет (#rgb или #rrggbb) в компоненты [r, g, b]. */
function parseHexColor(hex: string): [number, number, number] {
  const normalized = hex.trim().replace('#', '');
  const value =
    normalized.length === 3
      ? normalized
          .split('')
          .map((char) => `${char}${char}`)
          .join('')
      : normalized;

  const red = Number.parseInt(value.slice(0, 2), 16);
  const green = Number.parseInt(value.slice(2, 4), 16);
  const blue = Number.parseInt(value.slice(4, 6), 16);

  return [red, green, blue];
}

/** Смешивает два HEX-цвета с заданным весом первого (0–1). */
function mixHexColors(first: string, second: string, firstWeight: number): string {
  const [firstRed, firstGreen, firstBlue] = parseHexColor(first);
  const [secondRed, secondGreen, secondBlue] = parseHexColor(second);
  const secondWeight = 1 - firstWeight;

  const toHex = (value: number): string => Math.round(value).toString(16).padStart(2, '0');

  return `#${toHex(firstRed * firstWeight + secondRed * secondWeight)}${toHex(
    firstGreen * firstWeight + secondGreen * secondWeight,
  )}${toHex(firstBlue * firstWeight + secondBlue * secondWeight)}`;
}

/** Преобразует HEX-цвет в строку rgba с заданной прозрачностью. */
function hexToRgba(hex: string, alpha: number): string {
  const [red, green, blue] = parseHexColor(hex);
  return `rgba(${red}, ${green}, ${blue}, ${alpha})`;
}

/** Определяет, тёмная ли тема, по яркости фона панели (формула ITU-R BT.601). */
function isDarkTheme(theme: ThemePalette): boolean {
  const [red, green, blue] = parseHexColor(theme.panelBg);
  const brightness = (red * 299 + green * 587 + blue * 114) / 1000;

  return brightness < 150;
}

/** Находит палитру по ID. Если не найдена — возвращает первую (тема по умолчанию). */
function resolveTheme(themeId: string | null | undefined): ThemePalette {
  return themePalettes.find((theme) => theme.id === themeId) ?? themePalettes[0]!;
}

/**
 * Применяет палитру к документу: устанавливает CSS-переменные на :root
 * и Quasar CSS vars (primary, secondary, accent, dark, dark-page).
 */
function applyTheme(theme: ThemePalette): void {
  if (typeof document === 'undefined') {
    return;
  }

  const root = document.documentElement;

  // Производные цвета, вычисляемые из палитры
  const panelShadow = theme.panelShadow.replace(/rgba\(([^)]+),\s*0?\.\d+\)/, 'rgba($1, 0.02)');
  const mutedColor = isDarkTheme(theme)
    ? mixHexColors(theme.textMain, theme.panelBg, 0.72)
    : theme.textMuted;
  const shellFrameBg = hexToRgba(mixHexColors(theme.panelBg, theme.secondary, 0.76), 0.72);
  const shellFrameBorder = hexToRgba(mixHexColors(theme.secondary, theme.panelBg, 0.52), 0.6);
  const shellFrameShadow = theme.panelShadow.replace(/rgba\(([^)]+),\s*0?\.\d+\)/, 'rgba($1, 0.1)');
  const surfaceStrong = hexToRgba(mixHexColors(theme.panelBg, '#ffffff', 0.82), 0.92);
  const surfaceRaised = hexToRgba(mixHexColors(theme.panelBg, '#ffffff', 0.88), 0.82);
  const surfaceSoft = hexToRgba(mixHexColors(theme.panelBg, '#ffffff', 0.9), 0.68);
  const surfaceSubtle = hexToRgba(mixHexColors(theme.panelBg, theme.secondary, 0.86), 0.58);
  const accentSoft = hexToRgba(theme.primary, 0.12);
  const accentMuted = hexToRgba(theme.primary, 0.18);
  const accentLine = hexToRgba(theme.primary, 0.28);
  const lineSoft = hexToRgba(mixHexColors(theme.textMain, theme.panelBg, 0.32), 0.12);
  const lineStrong = hexToRgba(mixHexColors(theme.textMain, theme.panelBg, 0.38), 0.16);
  const darkOverlay = hexToRgba(theme.dark, 0.42);
  const pageGlow = hexToRgba(mixHexColors(theme.secondary, '#ffffff', 0.6), 0.65);
  const placeholderIcon = isDarkTheme(theme)
    ? hexToRgba(mixHexColors(theme.textMain, theme.panelBg, 0.55), 0.7)
    : hexToRgba(mixHexColors(theme.textMain, theme.panelBg, 0.7), 0.92);

  root.dataset.theme = theme.id;
  root.style.setProperty('--page-shell-bg', theme.pageShellBg);
  root.style.setProperty('--shell-grid-bg', theme.shellGridBg);
  root.style.setProperty('--panel-bg', theme.panelBg);
  root.style.setProperty('--panel-border', theme.panelBorder);
  root.style.setProperty('--panel-shadow', panelShadow);
  root.style.setProperty('--text-main', theme.textMain);
  root.style.setProperty('--text-muted', mutedColor);
  root.style.setProperty('--accent', theme.primary);
  root.style.setProperty('--accent-strong', theme.accentStrong);
  root.style.setProperty('--page-glow', pageGlow);
  root.style.setProperty('--shell-frame-bg', shellFrameBg);
  root.style.setProperty('--shell-frame-border', shellFrameBorder);
  root.style.setProperty('--shell-frame-shadow', shellFrameShadow);
  root.style.setProperty('--surface-strong', surfaceStrong);
  root.style.setProperty('--surface-raised', surfaceRaised);
  root.style.setProperty('--surface-soft', surfaceSoft);
  root.style.setProperty('--surface-subtle', surfaceSubtle);
  root.style.setProperty('--accent-soft', accentSoft);
  root.style.setProperty('--accent-muted', accentMuted);
  root.style.setProperty('--accent-line', accentLine);
  root.style.setProperty('--line-soft', lineSoft);
  root.style.setProperty('--line-strong', lineStrong);
  root.style.setProperty('--dark-overlay', darkOverlay);
  root.style.setProperty('--placeholder-icon', placeholderIcon);

  setCssVar('primary', theme.primary);
  setCssVar('secondary', theme.secondary);
  setCssVar('accent', theme.accent);
  setCssVar('dark', theme.dark);
  setCssVar('dark-page', theme.darkPage);
  setCssVar('info', theme.accent);
}

// --- Pinia стор ---

export const useThemeStore = defineStore('theme', () => {
  const appSettings = useAppSettingsStore();
  const activeThemeId = ref(themePalettes[0]!.id);
  const initialized = ref(false);

  const themes = computed(() => themePalettes);
  const activeTheme = computed(() => resolveTheme(activeThemeId.value));

  /** Загружает тему из настроек пользователя и применяет её. Вызывается один раз при старте. */
  async function initializeTheme(): Promise<void> {
    if (initialized.value) {
      return;
    }

    await appSettings.initialize();
    const theme = resolveTheme(appSettings.activeThemeId);

    activeThemeId.value = theme.id;
    applyTheme(theme);
    initialized.value = true;
  }

  /** Переключает тему и сохраняет выбор в настройках пользователя. */
  async function setTheme(themeId: string): Promise<void> {
    const theme = resolveTheme(themeId);

    activeThemeId.value = theme.id;
    applyTheme(theme);
    await appSettings.setActiveThemeId(theme.id);
  }

  return {
    activeTheme,
    activeThemeId,
    initializeTheme,
    setTheme,
    themes,
  };
});
