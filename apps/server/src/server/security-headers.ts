import type { FastifyInstance } from "fastify";
import type { LibraryIndexService } from "../library/index.js";
import { getServerSettings } from "./settings.js";

export function registerSecurityHeaders(
  app: FastifyInstance,
  libraryIndex: LibraryIndexService,
): void {
  app.addHook("onRequest", async (_request, reply) => {
    if (getServerSettings(libraryIndex).allowIframeEmbedding) {
      reply.header("Content-Security-Policy", "frame-ancestors *");
      return;
    }

    reply.header("X-Frame-Options", "SAMEORIGIN");
    reply.header("Content-Security-Policy", "frame-ancestors 'self'");
  });
}
