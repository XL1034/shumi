import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import type { FastifyReply, FastifyRequest } from "fastify";
import type { LibraryIndexService } from "../library/index.js";
import { ARTWORK_FILE_NAMES, openMedia, readOpenedMetadata } from "../library/media-files.js";

export const MAX_ARTWORK_BYTES = 2 * 1024 * 1024;
function imageType(bytes: Uint8Array): string | null {
  const data = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return "image/jpeg";
  if (data.length >= 8 && data.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return "image/png";
  if (data.length >= 12 && data.toString("ascii", 0, 4) === "RIFF" && data.toString("ascii", 8, 12) === "WEBP") return "image/webp";
  return null;
}

export async function mobileArtwork(library: LibraryIndexService, id: string, request: FastifyRequest, reply: FastifyReply) {
  const roots = library.getMusicRoots().map(root => root.path);
  const source = await openMedia(library.mobile.resolve("track", id), roots);
  reply.header("Cache-Control", "private, no-cache").header("X-Content-Type-Options", "nosniff");
  if (!source) return reply.code(204).send();
  let image: Uint8Array | undefined;
  try {
    const metadata = await readOpenedMetadata(source.handle, source.path);
    image = metadata.common.picture?.find(picture => picture.data.length <= MAX_ARTWORK_BYTES && imageType(picture.data))?.data;
  } catch { /* A broken tag does not prevent a folder cover or normal fallback. */ } finally { await source.handle.close(); }
  if (!image) for (const name of ARTWORK_FILE_NAMES) {
    const cover = await openMedia(join(dirname(source.path), name), roots, "cover");
    if (!cover) continue;
    const file = cover.handle;
    try {
      const stat = await file.stat();
      if (!stat.isFile() || stat.size > MAX_ARTWORK_BYTES) continue;
      const bytes = Buffer.alloc(stat.size + 1);
      let size = 0;
      while (size < bytes.length) {
        const read = await file.read(bytes, size, bytes.length - size, null);
        if (!read.bytesRead) break;
        size += read.bytesRead;
      }
      if (size > MAX_ARTWORK_BYTES || !imageType(bytes.subarray(0, size))) continue;
      image = bytes.subarray(0, size);
      break;
    } finally { await file.close(); }
  }
  if (!image) return reply.code(204).send();
  const etag = `"sha256:${createHash("sha256").update(image).digest("hex")}"`;
  reply.header("ETag", etag).type(imageType(image)!);
  if (request.headers["if-none-match"]?.split(",").some(value => value.trim().replace(/^W\//, "") === etag || value.trim() === "*")) return reply.code(304).send();
  return reply.header("Content-Length", image.length).send(Buffer.from(image));
}
