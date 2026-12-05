/**
 * Утилиты стриминга медиафайлов.
 * Поддержка Range-запросов (HTTP 206 Partial Content) для аудио,
 * поиск и отдача обложек альбомов (embedded + файловые).
 */

import { dirname, extname, join } from "node:path";
import type { FastifyReply } from "fastify";
import type { LibraryIndexService } from "../library/index.js";
import { ARTWORK_FILE_NAMES, openMedia, readOpenedMetadata } from "../library/media-files.js";
import { singleByteRange } from "./byte-range.js";
import { playbackRoots } from "./music-library.js";

const MIME_TYPES: Record<string, string> = {
  ".flac": "audio/flac",
  ".m4a": "audio/mp4",
  ".mp3": "audio/mpeg",
  ".ogg": "audio/ogg",
  ".opus": "audio/ogg",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".wav": "audio/wav",
};

export async function streamTrack(
  trackPath: string,
  libraryIndex: LibraryIndexService,
  rangeHeader: string | undefined,
  reply: FastifyReply,
): Promise<FastifyReply | null> {
  const roots = playbackRoots(trackPath, libraryIndex);
  const source = await openMedia(trackPath, roots);

  if (!source) {
    reply.code(404);
    return reply.send({ error: "Track not found" });
  }

  const trackStats = await source.handle.stat();
  const fileSize = trackStats.size;
  const mimeType = MIME_TYPES[extname(source.path).toLowerCase()] ?? "application/octet-stream";

  reply.header("Accept-Ranges", "bytes");
  reply.type(mimeType);

  const range = rangeHeader && reply.request.method === "GET" && !reply.request.headers["if-range"]
    ? singleByteRange(rangeHeader, fileSize) : undefined;
  if (range === null) {
    await source.handle.close();
    return reply.code(416).header("Content-Range", `bytes */${fileSize}`).header("Content-Length", 0).send();
  }
  if (range === undefined) {
    reply.header("Content-Length", fileSize);
    return reply.send(source.handle.createReadStream());
  }
  const { start, end } = range;

  // HTTP 206 Partial Content — браузер запросил конкретный диапазон байт для перемотки
  reply.code(206);
  reply.header("Content-Range", `bytes ${start}-${end}/${fileSize}`);
  reply.header("Content-Length", end - start + 1);
  return reply.send(source.handle.createReadStream({ start, end }));
}

export async function sendArtwork(
  trackPath: string,
  libraryIndex: LibraryIndexService,
  reply: FastifyReply,
): Promise<FastifyReply | null> {
  const roots = playbackRoots(trackPath, libraryIndex);
  const source = await openMedia(trackPath, roots);

  if (!source) {
    reply.code(204);
    return reply.send();
  }

  try {
    const metadata = await readOpenedMetadata(source.handle, source.path);
    const picture = metadata.common.picture?.[0];

    if (picture !== undefined) {
      reply.type(picture.format || "image/jpeg");
      return reply.send(Buffer.from(picture.data));
    }
  } catch { /* Try the folder cover. */ } finally { await source.handle.close(); }

  const trackDirectory = dirname(source.path);

  for (const fileName of ARTWORK_FILE_NAMES) {
    const artworkPath = join(trackDirectory, fileName);

    const cover = await openMedia(artworkPath, roots, "cover");
    if (cover) {
      reply.type(MIME_TYPES[extname(artworkPath).toLowerCase()] ?? "application/octet-stream");
      return reply.send(cover.handle.createReadStream());
    }
  }

  reply.code(204);
  return reply.send();
}
