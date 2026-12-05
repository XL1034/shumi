import type { FolderTrack } from "./library.js";

export const TRACK_SHARE_TTL_HOURS = [1, 3, 12, 24, 168] as const;

export type TrackShareTtlHours = (typeof TRACK_SHARE_TTL_HOURS)[number];

export interface CreateTrackShareRequest {
  trackPath: string;
  ttlHours: TrackShareTtlHours;
}

export interface CreateCollectionShareRequest {
  collectionId: number;
  ttlHours: TrackShareTtlHours;
}

export interface CreateFolderShareRequest {
  folderPath: string;
  ttlHours: TrackShareTtlHours;
}

export interface CreateTrackShareResponse {
  token: string;
  url: string;
  expiresAt: string;
}

export type CreateCollectionShareResponse = CreateTrackShareResponse;
export type CreateFolderShareResponse = CreateTrackShareResponse;

export interface PublicTrackShareResponse {
  appDisplayName: string;
  expiresAt: string;
  track: Omit<FolderTrack, "path" | "streamPath" | "artworkPath">;
  streamUrl: string;
  artworkUrl: string;
}

export interface PublicCollectionShareTrack {
  index: number;
  track: Omit<FolderTrack, "path" | "streamPath" | "artworkPath">;
  streamUrl: string;
  artworkUrl: string;
}

export interface PublicCollectionShareResponse {
  appDisplayName: string;
  expiresAt: string;
  collection: {
    name: string;
    trackCount: number;
    tracks: PublicCollectionShareTrack[];
  };
}
