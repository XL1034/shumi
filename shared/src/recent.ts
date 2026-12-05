/** Типы истории прослушивания. */

import type { FolderTrack } from "./library.js";

export interface RecentTrack extends FolderTrack {
  playedAt: string;
  contextLabel: string | null;
}

export interface RecentTracksResponse {
  tracks: RecentTrack[];
}

export interface AddHistoryEntryRequest {
  track: FolderTrack;
  contextLabel?: string;
}
