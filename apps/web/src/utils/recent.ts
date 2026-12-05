import type { RecentTrack } from '@shumi/shared';

export const RECENT_HISTORY_UPDATED_EVENT = 'shumi:recent-history-updated';
export const RECENT_SLICE_IDS = ['all', 'today', 'yesterday', 'last7', 'last30'] as const;

export type RecentSliceId = (typeof RECENT_SLICE_IDS)[number];

export function dedupeRecentTracks(tracks: RecentTrack[]): RecentTrack[] {
  const seenPaths = new Set<string>();
  const deduped: RecentTrack[] = [];

  for (const track of tracks) {
    if (seenPaths.has(track.path)) {
      continue;
    }

    seenPaths.add(track.path);
    deduped.push(track);
  }

  return deduped;
}

function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

export function isRecentSliceId(value: string): value is RecentSliceId {
  return RECENT_SLICE_IDS.includes(value as RecentSliceId);
}

export function filterRecentTracksBySlice(
  tracks: RecentTrack[],
  sliceId: RecentSliceId,
  now = new Date(),
): RecentTrack[] {
  if (sliceId === 'all') {
    return tracks;
  }

  const todayStart = startOfDay(now);
  const yesterdayStart = new Date(todayStart);
  yesterdayStart.setDate(yesterdayStart.getDate() - 1);
  const last7Start = new Date(todayStart);
  last7Start.setDate(last7Start.getDate() - 6);
  const last30Start = new Date(todayStart);
  last30Start.setDate(last30Start.getDate() - 29);

  return tracks.filter((track) => {
    const playedAt = new Date(track.playedAt);

    if (Number.isNaN(playedAt.getTime())) {
      return false;
    }

    if (sliceId === 'today') {
      return playedAt >= todayStart;
    }

    if (sliceId === 'yesterday') {
      return playedAt >= yesterdayStart && playedAt < todayStart;
    }

    if (sliceId === 'last7') {
      return playedAt >= last7Start;
    }

    return playedAt >= last30Start;
  });
}

export function notifyRecentHistoryUpdated(): void {
  if (typeof window === 'undefined') {
    return;
  }

  window.dispatchEvent(new Event(RECENT_HISTORY_UPDATED_EVENT));
}
