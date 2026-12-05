/**
 * Парсер CUE-листов.
 * Читает .cue-файл и создаёт виртуальные треки с временны́ми смещениями
 * для поддержки многодорожечных образов (один файл — много треков).
 */

import { FolderUnavailableError, openMedia, readOpenedMetadata } from "./media-files.js";
import type { FileHandle } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import type { FolderTrack } from "@shumi/shared";

interface CueRawTrack {
  number: number;
  title: string | null;
  performer: string | null;
  filePath: string | null;
  index01Seconds: number | null;
}

interface CueFileMetadata {
  album: string | null;
  performer: string | null;
  genre: string | null;
  year: number | null;
}

interface AudioMetadataCacheEntry {
  album: string | null;
  artist: string | null;
  genre: string | null;
  year: number | null;
  durationSeconds: number | null;
}

export interface CueParseResult {
  tracks: FolderTrack[];
  referencedAudioPaths: Set<string>;
}

function unquoteCueValue(value: string): string {
  const trimmed = value.trim();

  if (trimmed.startsWith("\"") && trimmed.endsWith("\"") && trimmed.length >= 2) {
    return trimmed.slice(1, -1);
  }

  return trimmed;
}

function parseCueTimecode(value: string): number | null {
  const match = /^(\d{1,3}):(\d{2}):(\d{2})$/.exec(value.trim());

  if (match === null) {
    return null;
  }

  const minutes = Number.parseInt(match[1] ?? "0", 10);
  const seconds = Number.parseInt(match[2] ?? "0", 10);
  const frames = Number.parseInt(match[3] ?? "0", 10);

  if (![minutes, seconds, frames].every(Number.isFinite)) {
    return null;
  }

  return minutes * 60 + seconds + (frames / 75);
}

function normalizeCueText(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }

  const normalized = value.trim();
  return normalized.length > 0 ? normalized : null;
}

function firstCueText(values: readonly string[] | undefined): string | null {
  if (!Array.isArray(values)) {
    return null;
  }

  for (const value of values) {
    const normalized = normalizeCueText(value);

    if (normalized !== null) {
      return normalized;
    }
  }

  return null;
}

async function readAudioMetadata(trackPath: string, handle: FileHandle): Promise<AudioMetadataCacheEntry> {
  try {
    const metadata = await readOpenedMetadata(handle, trackPath);

    return {
      album: normalizeCueText(metadata.common.album),
      artist: normalizeCueText(metadata.common.artist),
      genre: firstCueText(metadata.common.genre),
      year:
        metadata.common.year ??
        (typeof metadata.common.date === "string" ? Number.parseInt(metadata.common.date.slice(0, 4), 10) : null) ??
        null,
      durationSeconds: Number.isFinite(metadata.format.duration) ? metadata.format.duration ?? null : null
    };
  } catch {
    return {
      album: null,
      artist: null,
      genre: null,
      year: null,
      durationSeconds: null
    };
  }
}

function formatDurationLabel(durationInSeconds: number | null): string | null {
  if (durationInSeconds === null || !Number.isFinite(durationInSeconds)) {
    return null;
  }

  const totalSeconds = Math.max(0, Math.round(durationInSeconds));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;

  return `${minutes}:${seconds.toString().padStart(2, "0")}`;
}

export async function parseCueSheet(cuePath: string, fileName: string, roots: string[]): Promise<CueParseResult> {
  const cue = await openMedia(cuePath, roots, "cue");
  if (!cue) throw new FolderUnavailableError("Cue sheet unavailable");
  let cueText: string;
  try { cueText = await cue.handle.readFile("utf8"); } finally { await cue.handle.close(); }
  const lines = cueText.split(/\r?\n/);
  const cueDir = dirname(cuePath);
  const cueFileMetadata: CueFileMetadata = {
    album: null,
    performer: null,
    genre: null,
    year: null
  };
  const rawTracks: CueRawTrack[] = [];
  let currentFilePath: string | null = null;
  let currentTrack: CueRawTrack | null = null;

  for (const rawLine of lines) {
    const line = rawLine.trim();

    if (line.length === 0) {
      continue;
    }

    const fileMatch = /^FILE\s+(.+?)\s+\w+$/i.exec(line);

    if (fileMatch !== null) {
      currentFilePath = resolve(cueDir, unquoteCueValue(fileMatch[1] ?? ""));
      continue;
    }

    const trackMatch = /^TRACK\s+(\d{1,3})\s+\w+$/i.exec(line);

    if (trackMatch !== null) {
      currentTrack = {
        number: Number.parseInt(trackMatch[1] ?? "0", 10),
        title: null,
        performer: null,
        filePath: currentFilePath,
        index01Seconds: null
      };
      rawTracks.push(currentTrack);
      continue;
    }

    const titleMatch = /^TITLE\s+(.+)$/i.exec(line);

    if (titleMatch !== null) {
      const title = normalizeCueText(unquoteCueValue(titleMatch[1] ?? ""));

      if (currentTrack !== null) {
        currentTrack.title = title;
      } else {
        cueFileMetadata.album = title;
      }

      continue;
    }

    const performerMatch = /^PERFORMER\s+(.+)$/i.exec(line);

    if (performerMatch !== null) {
      const performer = normalizeCueText(unquoteCueValue(performerMatch[1] ?? ""));

      if (currentTrack !== null) {
        currentTrack.performer = performer;
      } else {
        cueFileMetadata.performer = performer;
      }

      continue;
    }

    const remGenreMatch = /^REM\s+GENRE\s+(.+)$/i.exec(line);

    if (remGenreMatch !== null) {
      cueFileMetadata.genre = normalizeCueText(unquoteCueValue(remGenreMatch[1] ?? ""));
      continue;
    }

    const remDateMatch = /^REM\s+DATE\s+(.+)$/i.exec(line);

    if (remDateMatch !== null) {
      const rawYear = unquoteCueValue(remDateMatch[1] ?? "");
      const parsedYear = Number.parseInt(rawYear.slice(0, 4), 10);
      cueFileMetadata.year = Number.isFinite(parsedYear) ? parsedYear : null;
      continue;
    }

    const indexMatch = /^INDEX\s+01\s+(\d{1,3}:\d{2}:\d{2})$/i.exec(line);

    if (indexMatch !== null && currentTrack !== null) {
      currentTrack.index01Seconds = parseCueTimecode(indexMatch[1] ?? "");
    }
  }

  const referencedAudioPaths = new Set<string>();
  const audioMetadataCache = new Map<string, AudioMetadataCacheEntry>();
  const normalizedTracks = rawTracks.filter((track) => track.filePath !== null && track.index01Seconds !== null);
  const groupedTracks = new Map<string, CueRawTrack[]>();

  for (const track of normalizedTracks) {
    const resolvedFilePath = resolve(track.filePath ?? "");
    referencedAudioPaths.add(resolvedFilePath);
    const bucket = groupedTracks.get(resolvedFilePath) ?? [];
    bucket.push(track);
    groupedTracks.set(resolvedFilePath, bucket);
  }

  for (const [audioPath] of groupedTracks) {
    const source = await openMedia(audioPath, roots);
    if (!source) { groupedTracks.delete(audioPath); referencedAudioPaths.delete(audioPath); continue; }
    try { audioMetadataCache.set(audioPath, await readAudioMetadata(source.path, source.handle)); }
    finally { await source.handle.close(); }
  }

  const tracks: FolderTrack[] = [];

  for (const [audioPath, fileTracks] of groupedTracks) {
    const audioMetadata = audioMetadataCache.get(audioPath) ?? {
      album: null,
      artist: null,
      genre: null,
      year: null,
      durationSeconds: null
    };

    fileTracks.sort((left, right) => left.number - right.number);

    for (let index = 0; index < fileTracks.length; index += 1) {
      const rawTrack = fileTracks[index]!;
      const nextTrack = fileTracks[index + 1] ?? null;
      const startOffsetSeconds = rawTrack.index01Seconds ?? 0;
      const endOffsetSeconds = nextTrack?.index01Seconds ?? audioMetadata.durationSeconds ?? null;
      const durationSeconds =
        endOffsetSeconds !== null && endOffsetSeconds > startOffsetSeconds
          ? endOffsetSeconds - startOffsetSeconds
          : null;
      const title = rawTrack.title ?? `${basename(audioPath)} ${String(rawTrack.number).padStart(2, "0")}`;
      const name = `${String(rawTrack.number).padStart(2, "0")} ${title}`;

      tracks.push({
        name,
        path: `${cuePath}#${String(rawTrack.number).padStart(2, "0")}`,
        title,
        artist: rawTrack.performer ?? cueFileMetadata.performer ?? audioMetadata.artist,
        album: cueFileMetadata.album ?? audioMetadata.album,
        genre: cueFileMetadata.genre ?? audioMetadata.genre,
        year: cueFileMetadata.year ?? audioMetadata.year,
        durationLabel: formatDurationLabel(durationSeconds),
        streamPath: audioPath,
        artworkPath: audioPath,
        startOffsetSeconds,
        endOffsetSeconds
      });
    }
  }

  return {
    tracks,
    referencedAudioPaths
  };
}
