/**
 * Чтение метаданных аудиофайлов.
 * Извлекает теги (title, artist, album, genre, year, duration),
 * определяет путь к обложке и формирует объект FolderTrack.
 */

import { FolderUnavailableError, openMedia, readOpenedMetadata } from "./media-files.js";
import type { FolderTrack } from "@shumi/shared";
import type { TrackRow } from "./contracts.js";

const WINDOWS_1251_DECODER = new TextDecoder("windows-1251");
const MOJIBAKE_CYRILLIC_PATTERN = /[ÀÁÂÃÄÅ¨ÆÇÈÉÊËÌÍÎÏÐÑÒÓÔÕÖ×ØÙÚÛÜÝÞßàáâãäå¸æçèéêëìíîïðñòóôõö÷øùúûüýþÿ]/;
const CYRILLIC_PATTERN = /[А-Яа-яЁё]/g;

export function createTrackTitle(fileName: string): string {
  const withoutExtension = fileName.replace(/\.[^.]+$/, "");
  return withoutExtension.replace(/[_-]+/g, " ").trim();
}

export function formatDurationLabel(durationInSeconds: number | null | undefined): string | null {
  if (durationInSeconds === null || durationInSeconds === undefined || !Number.isFinite(durationInSeconds)) {
    return null;
  }

  const totalSeconds = Math.max(0, Math.round(durationInSeconds));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;

  return `${minutes}:${seconds.toString().padStart(2, "0")}`;
}

export function normalizeMetadataText(value: unknown): string | null {
  if (typeof value === "string") {
    const normalized = value.trim();
    return normalized.length > 0 ? normalized : null;
  }

  if (typeof value === "number" || typeof value === "boolean" || typeof value === "bigint") {
    return String(value);
  }

  return null;
}

export function getFirstMetadataText(values: readonly unknown[] | unknown): string | null {
  if (Array.isArray(values)) {
    for (const value of values) {
      const normalized = normalizeMetadataText(value);

      if (normalized !== null) {
        return normalized;
      }
    }

    return null;
  }

  return normalizeMetadataText(values);
}

function countCyrillic(value: string): number {
  return value.match(CYRILLIC_PATTERN)?.length ?? 0;
}

export function decodeWindows1251Mojibake(value: string | null): string | null {
  if (value === null || !MOJIBAKE_CYRILLIC_PATTERN.test(value)) {
    return value;
  }

  const bytes = Uint8Array.from([...value], (char) => char.charCodeAt(0));
  const decoded = WINDOWS_1251_DECODER.decode(bytes).trim();

  if (decoded.length === 0) {
    return value;
  }

  const originalCyrillicCount = countCyrillic(value);
  const decodedCyrillicCount = countCyrillic(decoded);

  if (decodedCyrillicCount < 2 || decodedCyrillicCount <= originalCyrillicCount) {
    return value;
  }

  return decoded;
}

function applyDecodedText(value: string | null): { value: string | null; rawValue: string | null; changed: boolean } {
  const decodedValue = decodeWindows1251Mojibake(value);

  if (decodedValue === value) {
    return { value, rawValue: null, changed: false };
  }

  return { value: decodedValue, rawValue: value, changed: true };
}

export function applyMetadataEncodingOverlay(track: FolderTrack): FolderTrack {
  const title = applyDecodedText(track.title);
  const artist = applyDecodedText(track.artist);
  const album = applyDecodedText(track.album);
  const genre = applyDecodedText(track.genre);
  const hasEncodingIssue = title.changed || artist.changed || album.changed || genre.changed;

  if (!hasEncodingIssue) {
    return track;
  }

  const normalizedTrack: FolderTrack = {
    ...track,
    title: title.value ?? track.title,
    artist: artist.value,
    album: album.value,
    genre: genre.value,
    metadataEncodingIssue: true,
  };

  if (title.changed) normalizedTrack.rawTitle = title.rawValue;
  if (artist.changed) normalizedTrack.rawArtist = artist.rawValue;
  if (album.changed) normalizedTrack.rawAlbum = album.rawValue;
  if (genre.changed) normalizedTrack.rawGenre = genre.rawValue;

  return normalizedTrack;
}

export function mapTrackRow(row: TrackRow): FolderTrack {
  return applyMetadataEncodingOverlay({
    name: row.file_name,
    path: row.path,
    title: row.title,
    artist: row.artist,
    album: row.album,
    genre: row.genre,
    year: row.year,
    durationLabel: row.duration_label,
    streamPath: row.stream_path,
    artworkPath: row.artwork_path,
    startOffsetSeconds: row.start_offset_seconds,
    endOffsetSeconds: row.end_offset_seconds,
  });
}

export async function readTrackMetadata(trackPath: string, fileName: string, roots: string[]): Promise<FolderTrack> {
  const fallbackTitle = createTrackTitle(fileName);

  const source = await openMedia(trackPath, roots);
  if (!source) throw new FolderUnavailableError("Track unavailable");
  try {
    const metadata = await readOpenedMetadata(source.handle, source.path);

    return {
      name: fileName,
      path: trackPath,
      title: getFirstMetadataText(metadata.common.title) || fallbackTitle,
      artist: getFirstMetadataText(metadata.common.artist),
      album: getFirstMetadataText(metadata.common.album),
      genre: getFirstMetadataText(metadata.common.genre),
      year:
        metadata.common.year ??
        (typeof metadata.common.date === "string"
          ? Number.parseInt(metadata.common.date.slice(0, 4), 10)
          : null) ??
        null,
      durationLabel: formatDurationLabel(metadata.format.duration),
      streamPath: null,
      artworkPath: null,
      startOffsetSeconds: null,
      endOffsetSeconds: null,
    };
  } catch (error) {
    console.warn(`Failed to read metadata for ${trackPath}`, error);

    return {
      name: fileName,
      path: trackPath,
      title: fallbackTitle,
      artist: null,
      album: null,
      genre: null,
      year: null,
      durationLabel: null,
      streamPath: null,
      artworkPath: null,
      startOffsetSeconds: null,
      endOffsetSeconds: null,
    };
  } finally { await source.handle.close(); }
}
