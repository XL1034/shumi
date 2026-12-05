import { APP_VERSION } from "@shumi/shared";
import type { ArtistTopTrackCacheItem } from "../library/contracts.js";

const DEEZER_API_URL = "https://api.deezer.com";
const REQUEST_TIMEOUT_MS = 8000;
const ARTIST_CANDIDATE_LIMIT = 5;
const CHART_LIMIT = 50;

interface DeezerArtist {
  id?: unknown;
  name?: unknown;
  nb_fan?: unknown;
}

interface DeezerTrack {
  id?: unknown;
  title?: unknown;
  artist?: { name?: unknown } | null;
}

interface DeezerListResponse<T> {
  data?: T[];
  error?: { message?: unknown };
}

export interface DeezerArtistChart {
  artistId: number;
  artistName: string;
  fanCount: number;
  tracks: ArtistTopTrackCacheItem[];
}

async function requestList<T>(path: string): Promise<T[]> {
  const response = await fetch(`${DEEZER_API_URL}${path}`, {
    headers: {
      Accept: "application/json",
      "User-Agent": `shumi/${APP_VERSION}`,
    },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`Deezer request failed with status ${response.status}`);
  const payload = await response.json() as DeezerListResponse<T>;
  if (payload.error !== undefined) {
    throw new Error(`Deezer request failed: ${String(payload.error.message ?? "unknown error")}`);
  }
  return Array.isArray(payload.data) ? payload.data : [];
}

export async function fetchDeezerArtistCharts(artistName: string): Promise<DeezerArtistChart[]> {
  const query = new URLSearchParams({ q: artistName, limit: String(ARTIST_CANDIDATE_LIMIT) });
  const artists = await requestList<DeezerArtist>(`/search/artist?${query.toString()}`);
  const candidates = artists.flatMap((artist) => {
    const id = typeof artist.id === "number" ? artist.id : Number(artist.id);
    const name = typeof artist.name === "string" ? artist.name.trim() : "";
    const fanCount = typeof artist.nb_fan === "number" ? artist.nb_fan : Number(artist.nb_fan);
    return Number.isSafeInteger(id) && name.length > 0
      ? [{ artistId: id, artistName: name, fanCount: Number.isFinite(fanCount) ? fanCount : 0 }]
      : [];
  });

  return Promise.all(candidates.map(async (artist) => {
    const tracks = await requestList<DeezerTrack>(`/artist/${artist.artistId}/top?limit=${CHART_LIMIT}`);
    return {
      ...artist,
      tracks: tracks.flatMap((track) => {
        const title = typeof track.title === "string" ? track.title.trim() : "";
        if (title.length === 0) return [];
        const creditedArtist = track.artist?.name;
        return [{
          title,
          artistName: typeof creditedArtist === "string" ? creditedArtist.trim() : artist.artistName,
          recordingMbid: null,
        }];
      }),
    };
  }));
}
