import type { FolderTopTracksReason, FolderTopTracksResponse, FolderTrack, MusicRoot } from "@shumi/shared";
import { basename, isAbsolute, relative, sep } from "node:path";
import type { ArtistTopTracksCacheEntry, LibraryIndexService } from "../library/index.js";
import { fetchDeezerArtistCharts, type DeezerArtistChart } from "../popularity/deezer.js";
import { getServerSettings } from "./settings.js";
import { getFolderTracksResponse, resolveFolderPath } from "./music-library.js";

const TOP_TRACKS_LIMIT = 10;
const READY_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MISSING_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const ERROR_CACHE_TTL_MS = 15 * 60 * 1000;

function normalizeText(value: string | null | undefined): string {
  return (value ?? "")
    .normalize("NFKC")
    .toLocaleLowerCase()
    .replace(/[\u2018\u2019']/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

function titleSimilarity(left: string, right: string): number {
  const normalizedLeft = normalizeText(left);
  const normalizedRight = normalizeText(right);
  if (normalizedLeft.length === 0 || normalizedRight.length === 0) return 0;
  if (normalizedLeft === normalizedRight) return 1;
  if (normalizedLeft.includes(normalizedRight) || normalizedRight.includes(normalizedLeft)) return 0.94;
  const leftTokens = new Set(normalizedLeft.split(/\s+/));
  const rightTokens = new Set(normalizedRight.split(/\s+/));
  const intersection = [...leftTokens].filter((token) => rightTokens.has(token)).length;
  const union = new Set([...leftTokens, ...rightTokens]).size;
  return union === 0 ? 0 : intersection / union;
}

export function resolveMusicRootArtistFolder(
  folderPath: string,
  musicRoots: MusicRoot[],
  tracks: FolderTrack[],
): string | null {
  for (const root of musicRoots) {
    const relativePath = relative(root.path, folderPath);
    if (
      relativePath.length === 0
      || relativePath === ".."
      || relativePath.startsWith(`..${sep}`)
      || isAbsolute(relativePath)
    ) {
      continue;
    }

    const isDirectChild = !relativePath.includes(sep);
    const descendantBranches = new Set<string>();
    for (const track of tracks) {
      const relativeTrackPath = relative(folderPath, track.path);
      if (
        relativeTrackPath.length === 0
        || relativeTrackPath === ".."
        || relativeTrackPath.startsWith(`..${sep}`)
        || isAbsolute(relativeTrackPath)
      ) {
        continue;
      }
      const segments = relativeTrackPath.split(sep);
      if (segments.length > 1 && segments[0]) descendantBranches.add(segments[0]);
    }

    if (!isDirectChild && descendantBranches.size < 2) return null;

    const folderName = basename(folderPath).trim();
    return folderName.length > 0 ? folderName : null;
  }

  return null;
}

export function isMusicRootFolder(folderPath: string, musicRoots: MusicRoot[]): boolean {
  return musicRoots.some((root) => relative(root.path, folderPath).length === 0);
}

function isFresh(entry: ArtistTopTracksCacheEntry): boolean {
  const expiresAt = new Date(entry.expiresAt).getTime();
  return Number.isFinite(expiresAt) && expiresAt > Date.now();
}

function cacheEntry(
  artistKey: string,
  artistName: string,
  status: ArtistTopTracksCacheEntry["status"],
  ttlMs: number,
  values: Partial<ArtistTopTracksCacheEntry> = {},
): ArtistTopTracksCacheEntry {
  const now = new Date();
  return {
    artistKey,
    artistName,
    artistMbid: values.artistMbid ?? null,
    status,
    tracks: values.tracks ?? [],
    fetchedAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + ttlMs).toISOString(),
    error: values.error ?? null,
  };
}

export function selectDeezerArtistChart(
  candidates: DeezerArtistChart[],
  localTracks: FolderTrack[],
): DeezerArtistChart | null {
  const ranked = candidates.map((candidate) => ({
    candidate,
    localMatchCount: matchExternalTopTracks(
      { ...cacheEntry("", candidate.artistName, "ready", 0), tracks: candidate.tracks },
      localTracks,
    ).length,
  })).sort((left, right) => (
    right.localMatchCount - left.localMatchCount
    || right.candidate.fanCount - left.candidate.fanCount
  ));
  return ranked[0]?.candidate ?? null;
}

async function loadExternalChart(
  artistName: string,
  localTracks: FolderTrack[],
  libraryIndex: LibraryIndexService,
): Promise<ArtistTopTracksCacheEntry> {
  const artistKey = `deezer:${normalizeText(artistName)}`;
  const cached = libraryIndex.getArtistTopTracksCache(artistKey);
  if (cached !== null && cached.status !== "error" && isFresh(cached)) return cached;

  try {
    const candidates = await fetchDeezerArtistCharts(artistName);
    if (candidates.length === 0) {
      return libraryIndex.saveArtistTopTracksCache(
        cacheEntry(artistKey, artistName, "missing", MISSING_CACHE_TTL_MS),
      );
    }
    const artist = selectDeezerArtistChart(candidates, localTracks);
    if (artist === null) {
      return libraryIndex.saveArtistTopTracksCache(
        cacheEntry(artistKey, artistName, "missing", MISSING_CACHE_TTL_MS),
      );
    }
    const tracks = artist.tracks;
    return libraryIndex.saveArtistTopTracksCache(cacheEntry(
      artistKey,
      artist.artistName,
      tracks.length > 0 ? "ready" : "missing",
      tracks.length > 0 ? READY_CACHE_TTL_MS : MISSING_CACHE_TTL_MS,
      { artistMbid: `deezer:${artist.artistId}`, tracks },
    ));
  } catch (error) {
    console.warn(`Failed to load external top tracks for ${artistName}:`, error);
    return libraryIndex.saveArtistTopTracksCache(cacheEntry(
      artistKey,
      artistName,
      "error",
      ERROR_CACHE_TTL_MS,
      { error: error instanceof Error ? error.message : String(error) },
    ));
  }
}

export function matchExternalTopTracks(
  chart: ArtistTopTracksCacheEntry,
  localTracks: FolderTrack[],
): FolderTrack[] {
  const available = [...localTracks].sort((left, right) => left.path.localeCompare(right.path));
  const usedPaths = new Set<string>();
  const matches: FolderTrack[] = [];

  for (const rankedTrack of chart.tracks) {
    let bestMatch: FolderTrack | null = null;
    let bestScore = 0;
    for (const localTrack of available) {
      if (usedPaths.has(localTrack.path)) continue;
      const fileTitle = localTrack.name.replace(/\.[^.]+$/, "").replace(/^\s*\d+\s*[-_.]\s*/, "");
      const titleScore = Math.max(
        titleSimilarity(localTrack.title, rankedTrack.title),
        titleSimilarity(fileTitle, rankedTrack.title),
      );
      if (titleScore >= 0.8 && titleScore > bestScore) {
        bestMatch = localTrack;
        bestScore = titleScore;
      }
    }
    if (bestMatch !== null) {
      usedPaths.add(bestMatch.path);
      matches.push(bestMatch);
      if (matches.length === TOP_TRACKS_LIMIT) break;
    }
  }

  return matches;
}

function emptyResponse(
  folderPath: string,
  status: FolderTopTracksResponse["status"],
  artistName: string | null = null,
  reason: FolderTopTracksReason | null = null,
): FolderTopTracksResponse {
  return { folderPath, status, source: null, artistName, tracks: [], reason };
}

export async function resolveFolderTopTracks(
  userId: number,
  folderPath: string,
  libraryIndex: LibraryIndexService,
): Promise<FolderTopTracksResponse | null> {
  if (!getServerSettings(libraryIndex).folderTopTracksEnabled) {
    return emptyResponse(folderPath, "disabled");
  }

  const resolvedFolderPath = await resolveFolderPath(folderPath, libraryIndex);
  if (resolvedFolderPath === null) return null;

  const musicRoots = libraryIndex.getMusicRoots();
  if (isMusicRootFolder(resolvedFolderPath, musicRoots)) {
    const personalTracks = libraryIndex.getTopPlayedTracks(userId, resolvedFolderPath, TOP_TRACKS_LIMIT);
    if (personalTracks.length > 0) {
      return {
        folderPath: resolvedFolderPath,
        status: "ready",
        source: "history",
        artistName: null,
        tracks: personalTracks,
        reason: null,
      };
    }
    return emptyResponse(resolvedFolderPath, "unavailable", null, "no-history");
  }

  const folder = await getFolderTracksResponse(folderPath, libraryIndex, true);
  if (folder === null) return null;

  const artistName = resolveMusicRootArtistFolder(
    folder.folderPath,
    musicRoots,
    folder.tracks,
  );
  if (artistName === null) {
    return emptyResponse(folder.folderPath, "insufficient", null, "not-artist-folder");
  }

  const chart = await loadExternalChart(artistName, folder.tracks, libraryIndex);
  if (chart.status === "ready") {
    const matches = matchExternalTopTracks(chart, folder.tracks);
    if (matches.length > 0) {
      return {
        folderPath: folder.folderPath,
        status: "ready",
        source: "deezer",
        artistName: chart.artistName,
        tracks: matches,
        reason: null,
      };
    }

    console.info("Folder top tracks: external chart has no local matches", {
      folderPath: folder.folderPath,
      artistName: chart.artistName,
      chartTracks: chart.tracks.length,
      localTracks: folder.tracks.length,
    });
    return emptyResponse(folder.folderPath, "insufficient", chart.artistName, "no-local-matches");
  }

  const personalTracks = libraryIndex.getTopPlayedTracks(userId, folder.folderPath, TOP_TRACKS_LIMIT);
  if (personalTracks.length > 0) {
    return {
      folderPath: folder.folderPath,
      status: "ready",
      source: "history",
      artistName,
      tracks: personalTracks,
      reason: null,
    };
  }

  const reason = chart.status === "error"
    ? "provider-error"
    : chart.status === "missing"
      ? "artist-not-found"
      : "no-history";
  console.info("Folder top tracks unavailable", {
    folderPath: folder.folderPath,
    artistName,
    chartStatus: chart.status,
    error: chart.error,
    reason,
  });
  return emptyResponse(folder.folderPath, "unavailable", artistName, reason);
}
