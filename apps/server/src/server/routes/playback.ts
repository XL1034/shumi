/**
 * Маршруты управления сессией воспроизведения.
 * Сохраняет и восстанавливает очередь воспроизведения пользователя.
 * Поддерживает разбиение на чанки для передачи больших очередей.
 */

import type { FastifyInstance, FastifyRequest } from "fastify";
import type { LibraryActionResponse, PlaybackSessionState } from "@shumi/shared";
import type { LibraryIndexService } from "../../library/index.js";
import type { AuthContext } from "../auth.js";
import type { PendingPlaybackSessionUpload, PlaybackSessionChunkBody } from "../types.js";

interface RegisterPlaybackRoutesOptions {
  app: FastifyInstance;
  libraryIndex: LibraryIndexService;
  auth: AuthContext;
}

/** Время жизни незавершённой chunked-загрузки в миллисекундах (5 минут). */
const PLAYBACK_SESSION_CHUNK_TTL_MS = 5 * 60 * 1000;

export function registerPlaybackRoutes({
  app,
  libraryIndex,
  auth,
}: RegisterPlaybackRoutesOptions): void {
  // Карта незавершённых chunked-загрузок: sessionId → состояние сборки
  const pendingUploads = new Map<string, PendingPlaybackSessionUpload>();

  /** Удаляет просроченные незавершённые загрузки. */
  function prunePendingUploads(): void {
    const threshold = Date.now() - PLAYBACK_SESSION_CHUNK_TTL_MS;
    for (const [sessionId, upload] of pendingUploads.entries()) {
      if (upload.updatedAt < threshold) {
        pendingUploads.delete(sessionId);
      }
    }
  }

  // Получить сессию воспроизведения
  app.get("/api/player/session", async (request): Promise<PlaybackSessionState> => {
    const user = auth.getAuthenticatedUser(request)!;
    return libraryIndex.getPlaybackSession(user.id);
  });

  // Сохранить сессию (полная замена)
  app.put(
    "/api/player/session",
    async (request: FastifyRequest<{ Body: PlaybackSessionState }>): Promise<LibraryActionResponse> => {
      const user = auth.getAuthenticatedUser(request)!;
      libraryIndex.savePlaybackSession(user.id, request.body);
      return { ok: true };
    },
  );

  // Сохранить сессию (альтернативный POST для совместимости)
  app.post(
    "/api/player/session",
    async (request: FastifyRequest<{ Body: PlaybackSessionState }>): Promise<LibraryActionResponse> => {
      const user = auth.getAuthenticatedUser(request)!;
      libraryIndex.savePlaybackSession(user.id, request.body);
      return { ok: true };
    },
  );

  /**
   * Chunked-загрузка сессии воспроизведения.
   * Используется когда очередь слишком большая для одного HTTP-запроса.
   * Клиент разбивает queue на чанки и отправляет по одному.
   * Когда все чанки получены — сессия сохраняется атомарно.
   */
  app.post(
    "/api/player/session/chunks",
    async (request: FastifyRequest, reply): Promise<LibraryActionResponse | { error: string }> => {
      prunePendingUploads();
      const user = auth.getAuthenticatedUser(request)!;
      const { sessionId, chunkIndex, totalChunks, state, queueChunk } =
        (request.body ?? {}) as PlaybackSessionChunkBody;

      if (typeof sessionId !== "string" || sessionId.trim().length === 0) {
        reply.code(400);
        return { error: "Body field 'sessionId' is required" };
      }
      if (!Number.isInteger(chunkIndex) || chunkIndex < 0) {
        reply.code(400);
        return { error: "Body field 'chunkIndex' must be a non-negative integer" };
      }
      if (!Number.isInteger(totalChunks) || totalChunks <= 0 || totalChunks > 1000) {
        reply.code(400);
        return { error: "Body field 'totalChunks' must be a positive integer" };
      }
      if (chunkIndex >= totalChunks) {
        reply.code(400);
        return { error: "Body field 'chunkIndex' must be smaller than 'totalChunks'" };
      }
      if (state === undefined || Array.isArray(queueChunk) === false) {
        reply.code(400);
        return { error: "Body fields 'state' and 'queueChunk' are required" };
      }
      if (queueChunk.length > 1000 || sessionId.length > 200) {
        reply.code(413);
        return { error: "Playback upload exceeds limits" };
      }

      const normalizedSessionId = `${user.id}:${sessionId.trim()}`;
      const existingUpload = pendingUploads.get(normalizedSessionId);
      if (!existingUpload && pendingUploads.size >= 100) {
        reply.code(429);
        return { error: "Too many pending playback uploads" };
      }
      const upload = existingUpload ?? {
        state,
        totalChunks,
        chunks: Array.from({ length: totalChunks }, () => null),
        updatedAt: Date.now(),
      };

      if (upload.totalChunks !== totalChunks) {
        reply.code(409);
        return { error: "Mismatched totalChunks for existing playback session upload" };
      }

      upload.state = state;
      upload.updatedAt = Date.now();
      upload.chunks[chunkIndex] = queueChunk;
      pendingUploads.set(normalizedSessionId, upload);

      // Если все чанки получены — собираем и сохраняем сессию
      if (upload.chunks.every((chunk) => chunk !== null)) {
        libraryIndex.savePlaybackSession(user.id, {
          ...upload.state,
          queue: upload.chunks.flatMap((chunk) => chunk ?? []),
        });
        pendingUploads.delete(normalizedSessionId);
      }

      return { ok: true };
    },
  );
}
