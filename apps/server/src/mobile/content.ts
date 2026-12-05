import { singleByteRange } from "../server/byte-range.js";
import { open } from "node:fs/promises";
import type { FastifyReply, FastifyRequest } from "fastify";
import type { LibraryIndexService } from "../library/index.js";
import { MobileError } from "./repository.js";
import { frozenResource } from "./media-cache.js";

export function byteRange(header: string, size: number): { start: number; end: number } | null {
  return singleByteRange(header, size) ?? null;
}

export async function mobileContent(library: LibraryIndexService, id: string, revision: string | undefined, request: FastifyRequest, reply: FastifyReply) {
  const resource = await frozenResource(library, id);
  let streaming = false;
  try {
    if (revision && revision !== resource.contentRevision) throw new MobileError(410, "CONTENT_REVISION_GONE", "Requested audio revision is no longer available");
    const etag = `"${resource.contentRevision}"`;
    const size = resource.size;
    reply.header("ETag", etag).header("Accept-Ranges", "bytes").header("Cache-Control", "private, no-cache")
      .header("X-Content-SHA256", resource.sha256).header("X-Content-Type-Options", "nosniff").type(resource.mimeType);
    let range: { start: number; end: number } | undefined;
    if (request.headers.range && (!request.headers["if-range"] || request.headers["if-range"] === etag)) {
      const parsed = byteRange(request.headers.range, size);
      if (!parsed) { reply.header("Content-Range", `bytes */${size}`); return reply.code(416).send(); }
      range = parsed; reply.code(206).header("Content-Range", `bytes ${range.start}-${range.end}/${size}`);
    }
    reply.header("Content-Length", range ? range.end - range.start + 1 : size);
    if (request.method === "HEAD") {
      reply.hijack(); reply.raw.statusCode = reply.statusCode;
      for (const [name, value] of Object.entries(reply.getHeaders())) if (value !== undefined) reply.raw.setHeader(name, value);
      reply.raw.end(); return reply;
    }
    const reader = await open(resource.path, "r");
    const stream = reader.createReadStream(range);
    stream.once("close", resource.release);
    streaming = true;
    return reply.send(stream);
  } finally { if (!streaming) resource.release(); }
}
