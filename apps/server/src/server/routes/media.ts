/**
 * Маршруты медиа-стриминга.
 * Стриминг аудиофайлов с поддержкой Range-запросов и раздача обложек альбомов.
 */

import type { FastifyInstance, FastifyRequest } from "fastify";
import type { LibraryIndexService } from "../../library/index.js";
import type { AuthContext } from "../auth.js";
import { sendArtwork, streamTrack } from "../media.js";

interface RegisterMediaRoutesOptions {
  app: FastifyInstance;
  libraryIndex: LibraryIndexService;
  auth: AuthContext;
}

export function registerMediaRoutes({
  app,
  libraryIndex,
  auth,
}: RegisterMediaRoutesOptions): void {
  /**
   * Стриминг аудиофайла.
   * Поддерживает HTTP 206 Partial Content для позиционирования и буферизации.
   */
  app.get(
    "/api/stream/file",
    async (request: FastifyRequest<{ Querystring: { path?: string } }>, reply) => {
      const trackPath = request.query.path;

      if (trackPath === undefined || trackPath.length === 0) {
        reply.code(400);
        return { error: "Query parameter 'path' is required" };
      }

      return streamTrack(trackPath, libraryIndex, request.headers.range, reply);
    },
  );

  /**
   * Раздача обложки альбома по пути трека.
   * Ищет изображение в папке файла или во встроенных метаданных.
   */
  app.get(
    "/api/artwork/file",
    async (request: FastifyRequest<{ Querystring: { path?: string } }>, reply) => {
      const trackPath = request.query.path;

      if (trackPath === undefined || trackPath.length === 0) {
        reply.code(400);
        return { error: "Query parameter 'path' is required" };
      }

      return sendArtwork(trackPath, libraryIndex, reply);
    },
  );
}
