/**
 * Маршруты администрирования.
 * Управление корнями музыкальной библиотеки, ресканированием,
 * мониторинг активных сессий и слушателей.
 */

import { stat } from "node:fs/promises";
import { resolve as resolvePath } from "node:path";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type {
  AddMusicRootRequest,
  LibraryActionResponse,
  LibraryRescanStatus,
  MusicRootsResponse,
  RemoveMusicRootRequest,
  RescanLibraryRequest,
  UpdateMusicRootRequest,
} from "@shumi/shared";
import type { LibraryIndexService } from "../../library/index.js";
import type { AuthContext } from "../auth.js";
import { getMusicRootsResponse, pathExists } from "../music-library.js";
import type { AdminAuthSessionResponse, AdminPlaybackStatusResponse } from "../types.js";

interface RegisterAdminRoutesOptions {
  app: FastifyInstance;
  libraryIndex: LibraryIndexService;
  auth: AuthContext;
}

export function registerAdminRoutes({
  app,
  libraryIndex,
  auth,
}: RegisterAdminRoutesOptions): void {
  // --- Мониторинг сессий и слушателей ---

  app.get(
    "/api/admin/sessions",
    async (request, reply): Promise<AdminAuthSessionResponse | { error: string }> => {
      const currentUser = auth.requireAdmin(request, reply);
      if (currentUser === null) return { error: "Admin access required" };

      auth.pruneAuthSessions();
      const sessions = libraryIndex.listActiveAuthSessions(Date.now());
      const currentSessionId = request.cookies.shumi_session;

      // Добавляем текущую сессию в начало списка, если её там нет
      if (typeof currentSessionId === "string" && currentSessionId.length > 0) {
        const currentSession = libraryIndex.getAuthSession(currentSessionId);

        if (
          currentSession !== null &&
          currentSession.expiresAt > Date.now() &&
          !sessions.some((session) => session.sessionId === currentSession.sessionId)
        ) {
          sessions.unshift({
            sessionId: currentSession.sessionId,
            userId: currentSession.userId,
            username: currentUser.username,
            isAdmin: currentUser.isAdmin,
            sessionVersion: currentSession.sessionVersion,
            expiresAt: currentSession.expiresAt,
            updatedAt: new Date().toISOString(),
          });
        }
      }

      return { sessions };
    },
  );

  app.get(
    "/api/admin/listeners",
    async (request, reply): Promise<AdminPlaybackStatusResponse | { error: string }> => {
      if (auth.requireAdmin(request, reply) === null) {
        return { error: "Admin access required" };
      }
      return { listeners: libraryIndex.listAdminPlaybackStatuses() };
    },
  );

  // --- Управление корнями музыкальной библиотеки ---

  app.get("/api/music-roots", async (): Promise<MusicRootsResponse> =>
    getMusicRootsResponse(libraryIndex),
  );

  app.post(
    "/api/music-roots",
    async (
      request: FastifyRequest<{ Body: AddMusicRootRequest }>,
      reply,
    ): Promise<MusicRootsResponse | LibraryActionResponse | { error: string }> => {
      if (auth.requireAdmin(request, reply) === null) return reply as never;

      const candidatePath = request.body?.path?.trim();

      if (candidatePath === undefined || candidatePath.length === 0) {
        reply.code(400);
        return { error: "Body field 'path' is required" };
      }

      const normalizedPath = resolvePath(candidatePath);

      if (!(await pathExists(normalizedPath))) {
        reply.code(404);
        return { error: "Directory not found" };
      }

      const stats = await stat(normalizedPath);

      if (!stats.isDirectory()) {
        reply.code(400);
        return { error: "Path must be a directory" };
      }

      libraryIndex.addMusicRoot(normalizedPath, request.body?.label);
      libraryIndex.rescanRoot(normalizedPath);
      return getMusicRootsResponse(libraryIndex);
    },
  );

  app.patch(
    "/api/music-roots",
    async (
      request: FastifyRequest<{ Body: UpdateMusicRootRequest }>,
      reply,
    ): Promise<MusicRootsResponse | { error: string }> => {
      if (auth.requireAdmin(request, reply) === null) return reply as never;

      const candidatePath = request.body?.path?.trim();
      const label = request.body?.label?.trim();

      if (candidatePath === undefined || candidatePath.length === 0) {
        reply.code(400);
        return { error: "Body field 'path' is required" };
      }

      if (label === undefined || label.length === 0) {
        reply.code(400);
        return { error: "Body field 'label' is required" };
      }

      libraryIndex.updateMusicRoot(candidatePath, label);
      return getMusicRootsResponse(libraryIndex);
    },
  );

  app.delete(
    "/api/music-roots",
    async (
      request: FastifyRequest<{ Body: RemoveMusicRootRequest }>,
      reply,
    ): Promise<MusicRootsResponse | { error: string }> => {
      if (auth.requireAdmin(request, reply) === null) return reply as never;

      const candidatePath = request.body?.path?.trim();

      if (candidatePath === undefined || candidatePath.length === 0) {
        reply.code(400);
        return { error: "Body field 'path' is required" };
      }

      libraryIndex.removeMusicRoot(candidatePath);
      return getMusicRootsResponse(libraryIndex);
    },
  );

  // --- Ресканирование библиотеки ---

  app.post(
    "/api/library/rescan",
    async (
      request: FastifyRequest<{ Body: RescanLibraryRequest }>,
      reply,
    ): Promise<LibraryActionResponse | { error: string }> => {
      if (auth.requireAdmin(request, reply) === null) return reply as never;

      const candidatePath = request.body?.path?.trim();

      if (candidatePath === undefined || candidatePath.length === 0) {
        libraryIndex.rescanAllRoots();
        return { ok: true };
      }

      const normalizedPath = resolvePath(candidatePath);
      const roots = libraryIndex.getMusicRoots();
      const isConfiguredRoot = roots.some((root) => root.path === normalizedPath);

      if (!isConfiguredRoot) {
        reply.code(404);
        return { error: "Music source not found" };
      }

      libraryIndex.rescanRoot(normalizedPath);
      return { ok: true };
    },
  );

  app.get(
    "/api/library/rescan/status",
    async (): Promise<LibraryRescanStatus> => libraryIndex.getRescanStatus(),
  );

  app.post(
    "/api/library/rescan/stop",
    async (request, reply): Promise<LibraryActionResponse | { error: string }> => {
      if (auth.requireAdmin(request, reply) === null) return reply as never;
      libraryIndex.stopRescan();
      return { ok: true };
    },
  );
}
