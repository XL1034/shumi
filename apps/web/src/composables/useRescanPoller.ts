/**
 * Composable для опроса статуса ресканирования библиотеки.
 * Управляет состоянием rescanStatus и обеспечивает дедупликацию параллельных запросов:
 * несколько вызовов waitForRescanToFinish делят один и тот же Promise.
 */

import { ref } from 'vue';
import type { LibraryRescanStatus } from '@shumi/shared';
import { api } from 'boot/axios';

export function useRescanPoller() {
  const rescanStatus = ref<LibraryRescanStatus | null>(null);
  // Хранит активный Promise опроса, чтобы не запускать несколько параллельных циклов
  let pollPromise: Promise<LibraryRescanStatus> | null = null;

  /** Разово запрашивает статус ресканирования и обновляет rescanStatus. */
  async function fetchRescanStatus(): Promise<LibraryRescanStatus> {
    const response = await api.get<LibraryRescanStatus>('/library/rescan/status');
    rescanStatus.value = response.data;
    return response.data;
  }

  /**
   * Ожидает завершения активного ресканирования, опрашивая сервер каждую секунду.
   * Если вызов уже идёт — возвращает существующий Promise (дедупликация).
   */
  async function waitForRescanToFinish(): Promise<LibraryRescanStatus> {
    if (pollPromise !== null) {
      return pollPromise;
    }

    pollPromise = (async () => {
      let currentStatus = await fetchRescanStatus();

      while (currentStatus.active) {
        await new Promise((resolve) => window.setTimeout(resolve, 1000));
        currentStatus = await fetchRescanStatus();
      }

      return currentStatus;
    })();

    try {
      return await pollPromise;
    } finally {
      pollPromise = null;
    }
  }

  /**
   * Проверяет текущий статус и, если ресканирование активно,
   * ждёт его завершения. Иначе возвращает текущий статус сразу.
   */
  async function syncRescanState(): Promise<LibraryRescanStatus> {
    const currentStatus = await fetchRescanStatus();

    if (currentStatus.active) {
      return waitForRescanToFinish();
    }

    return currentStatus;
  }

  return {
    rescanStatus,
    fetchRescanStatus,
    waitForRescanToFinish,
    syncRescanState,
  };
}
