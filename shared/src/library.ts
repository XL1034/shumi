/** Типы музыкальной библиотеки: треки, папки, дерево каталогов, поиск. */

export type PlayContextType =
  | "folder"
  | "collection"
  | "search"
  | "album"
  | "artist"
  | "genre"
  | "queue";

export interface FolderNode {
  name: string;
  path: string;
  children: FolderNode[];
  hasChildren: boolean;
  truncated: boolean;
  unavailable?: boolean;
}

export interface FolderTreeResponse {
  roots: FolderNode[];
}

export interface MusicRoot {
  path: string;
  label: string;
}

export interface MusicRootsResponse {
  roots: MusicRoot[];
}

export interface AddMusicRootRequest {
  path: string;
  label?: string;
}

export interface RemoveMusicRootRequest {
  path: string;
}

export interface UpdateMusicRootRequest {
  path: string;
  label: string;
}

export interface RescanLibraryRequest {
  path?: string;
}

export interface LibraryActionResponse {
  ok: boolean;
}

export type LibraryRescanPhase =
  | "idle"
  | "counting"
  | "scanning"
  | "partial"
  | "completed"
  | "failed"
  | "stopped";

export interface LibraryRescanStatus {
  active: boolean;
  phase: LibraryRescanPhase;
  rootPaths: string[];
  foldersTotal: number | null;
  foldersScanned: number;
  tracksProcessed: number;
  currentPath: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  error: string | null;
}

export interface FolderTrack {
  name: string;
  path: string;
  title: string;
  artist: string | null;
  album: string | null;
  genre: string | null;
  year: number | null;
  durationLabel: string | null;
  streamPath?: string | null;
  artworkPath?: string | null;
  startOffsetSeconds?: number | null;
  endOffsetSeconds?: number | null;
  rawTitle?: string | null;
  rawArtist?: string | null;
  rawAlbum?: string | null;
  rawGenre?: string | null;
  metadataEncodingIssue?: boolean;
}

export interface FolderTracksResponse {
  unavailableFolders?: string[];
  folderPath: string;
  tracks: FolderTrack[];
}

export interface FolderTracksQuery {
  path: string;
  recursive?: boolean;
  indexedOnly?: boolean;
}

export type FolderTopTracksStatus = "ready" | "disabled" | "insufficient" | "unavailable";
export type FolderTopTracksSource = "deezer" | "history";
export type FolderTopTracksReason =
  | "not-artist-folder"
  | "artist-not-found"
  | "provider-error"
  | "no-local-matches"
  | "no-history";

export interface FolderTopTracksResponse {
  folderPath: string;
  status: FolderTopTracksStatus;
  source: FolderTopTracksSource | null;
  artistName: string | null;
  tracks: FolderTrack[];
  reason: FolderTopTracksReason | null;
}

export interface SearchTracksResponse {
  query: string;
  tracks: FolderTrack[];
}

export interface UpdateTrackTagsRequest {
  path: string;
  title: string;
  artist: string | null;
  album: string | null;
  genre: string | null;
  year: number | null;
}

export interface UpdateTrackTagsResponse {
  track: FolderTrack;
}
