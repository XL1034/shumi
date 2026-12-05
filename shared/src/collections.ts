/** Типы коллекций (плейлистов) и запросов к ним. */

import type { FolderTrack } from "./library.js";

export interface CollectionSummary {
  id: number;
  name: string;
  trackCount: number;
  updatedAt: string;
  systemKey: string | null;
}

export interface CollectionDetails {
  id: number;
  name: string;
  trackCount: number;
  updatedAt: string;
  systemKey: string | null;
  tracks: FolderTrack[];
}

export interface CollectionsResponse {
  collections: CollectionSummary[];
}

export interface CollectionResponse {
  collection: CollectionDetails;
}

export interface CreateCollectionRequest {
  name: string;
  tracks: FolderTrack[];
}

export interface AddTracksToCollectionRequest {
  collectionId: number;
  tracks: FolderTrack[];
  insertionIndex?: number;
}

export interface UpdateCollectionRequest {
  id: number;
  name: string;
}

export interface RemoveCollectionRequest {
  id: number;
}

export interface RemoveTrackFromCollectionRequest {
  collectionId: number;
  path: string;
}

export interface ReorderCollectionTrackRequest {
  collectionId: number;
  path: string;
  insertionIndex: number;
}

export interface FavoriteTracksResponse {
  paths: string[];
}

export interface AddFavoriteRequest {
  track: FolderTrack;
}

export interface RemoveFavoriteRequest {
  path: string;
}
