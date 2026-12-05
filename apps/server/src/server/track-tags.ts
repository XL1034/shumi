import { access, constants } from "node:fs/promises";
import { basename, extname } from "node:path";
import NodeID3 from "node-id3";
import { readFlacTags, writeFlacTags, type FlacTagMap } from "flac-tagger";
import type { FolderTrack, UpdateTrackTagsRequest, UpdateTrackTagsResponse } from "@shumi/shared";
import type { LibraryIndexService } from "../library/index.js";
import { readTrackMetadata } from "../library/track-metadata.js";
import { openMedia } from "../library/media-files.js";

export type TrackTagUpdateError =
  | "Track path is required"
  | "Title is required"
  | "Invalid year"
  | "Track not found"
  | "Track is not indexed"
  | "Cue tracks cannot be edited"
  | "Unsupported audio format"
  | "Track is read-only"
  | "Failed to write tags";

export class TrackTagUpdateFailure extends Error {
  constructor(public readonly reason: TrackTagUpdateError) {
    super(reason);
  }
}

type EditableTrackTags = Pick<FolderTrack, "title" | "artist" | "album" | "genre" | "year">;

function normalizeOptionalText(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : null;
}

function normalizeYear(value: unknown): number | null {
  if (value === null || value === undefined || value === "") {
    return null;
  }

  const parsed = typeof value === "number" ? value : Number.parseInt(String(value), 10);

  if (!Number.isInteger(parsed) || parsed < 0 || parsed > 9999) {
    throw new TrackTagUpdateFailure("Invalid year");
  }

  return parsed;
}

function normalizeTrackTags(request: Partial<UpdateTrackTagsRequest>): EditableTrackTags {
  const title = normalizeOptionalText(request.title);

  if (title === null) {
    throw new TrackTagUpdateFailure("Title is required");
  }

  return {
    title,
    artist: normalizeOptionalText(request.artist),
    album: normalizeOptionalText(request.album),
    genre: normalizeOptionalText(request.genre),
    year: normalizeYear(request.year),
  };
}

function assignFlacTag(tagMap: FlacTagMap, key: string, value: string | number | null): void {
  if (value === null) {
    delete tagMap[key];
    delete tagMap[key.toLowerCase()];
    return;
  }

  tagMap[key] = String(value);
  delete tagMap[key.toLowerCase()];
}

async function writeMp3Tags(filePath: string, tags: EditableTrackTags): Promise<void> {
  const payload = {
    title: tags.title,
    artist: tags.artist ?? "",
    album: tags.album ?? "",
    genre: tags.genre ?? "",
    year: tags.year === null ? "" : String(tags.year),
  };
  const success = NodeID3.update(payload, filePath) || NodeID3.write(payload, filePath);

  if (success instanceof Error) throw success;
  if (success !== true) {
    throw new TrackTagUpdateFailure("Failed to write tags");
  }
}

async function writeFlacCommentTags(filePath: string, tags: EditableTrackTags): Promise<void> {
  const existingTags = await readFlacTags(filePath);
  const tagMap: FlacTagMap = { ...existingTags.tagMap };

  assignFlacTag(tagMap, "TITLE", tags.title);
  assignFlacTag(tagMap, "ARTIST", tags.artist);
  assignFlacTag(tagMap, "ALBUM", tags.album);
  assignFlacTag(tagMap, "GENRE", tags.genre);
  assignFlacTag(tagMap, "DATE", tags.year);

  await writeFlacTags({ ...existingTags, tagMap }, filePath);
}

function denied(error: unknown): boolean {
  return ["EACCES", "EROFS", "EPERM"].includes((error as NodeJS.ErrnoException)?.code ?? "");
}

async function editableSource(requestedPath: string, libraryIndex: LibraryIndexService) {
  if (requestedPath.length === 0) {
    throw new TrackTagUpdateFailure("Track path is required");
  }

  if (requestedPath.includes("#")) {
    throw new TrackTagUpdateFailure("Cue tracks cannot be edited");
  }

  const existingTrack = libraryIndex.getTrackByPath(requestedPath);

  if (existingTrack === null) {
    throw new TrackTagUpdateFailure("Track is not indexed");
  }

  if (existingTrack.streamPath !== null && existingTrack.streamPath !== undefined) {
    throw new TrackTagUpdateFailure("Cue tracks cannot be edited");
  }

  const roots = libraryIndex.getMusicRoots().map(root => root.path);
  const source = await openMedia(requestedPath, roots);
  if (!source) throw new TrackTagUpdateFailure("Track not found");

  const extension = extname(source.path).toLowerCase();
  const writerPath = process.platform === "linux" ? `/proc/self/fd/${source.handle.fd}` : source.path;
  if (extension !== ".mp3" && extension !== ".flac") {
    await source.handle.close();
    throw new TrackTagUpdateFailure("Unsupported audio format");
  }
  return { source, roots, writerPath, extension };
}

export async function canWriteTrackTags(path: string, libraryIndex: LibraryIndexService): Promise<boolean> {
  const { source, writerPath } = await editableSource(path, libraryIndex);
  try {
    await access(writerPath, constants.W_OK);
    return true;
  } catch (error) {
    if (denied(error)) return false;
    throw error;
  } finally { await source.handle.close(); }
}

export async function updateTrackTags(
  request: Partial<UpdateTrackTagsRequest>,
  libraryIndex: LibraryIndexService,
): Promise<UpdateTrackTagsResponse> {
  const requestedPath = typeof request.path === "string" ? request.path.trim() : "";

  const tags = normalizeTrackTags(request);
  const { source, roots, writerPath, extension } = await editableSource(requestedPath, libraryIndex);
  try {
    if (extension === ".mp3") {
      await writeMp3Tags(writerPath, tags);
    } else {
      await writeFlacCommentTags(writerPath, tags);
    }
    const trackStats = await source.handle.stat();
    const updatedTrack = await readTrackMetadata(requestedPath, basename(requestedPath), roots);
    return {
      track: libraryIndex.updateTrackTags(updatedTrack, {
        fileSize: trackStats.size,
        mtimeMs: trackStats.mtimeMs,
      }),
    };
  } catch (error) {
    if (denied(error)) throw new TrackTagUpdateFailure("Track is read-only");
    if (error instanceof TrackTagUpdateFailure) {
      throw error;
    }

    console.warn(`Failed to write tags for ${requestedPath}`, error);
    throw new TrackTagUpdateFailure("Failed to write tags");
  } finally { await source.handle.close(); }
}
