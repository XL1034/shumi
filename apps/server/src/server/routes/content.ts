/**
 * Маршруты контента библиотеки.
 * Избранное, лирика, история прослушивания, поиск, дерево папок.
 */

import type { FastifyInstance, FastifyRequest } from "fastify";
import type {
  AddFavoriteRequest,
  AddHistoryEntryRequest,
  FavoriteTracksResponse,
  FolderTracksResponse,
  FolderTreeResponse,
  LibraryActionResponse,
  LyricsResponse,
  RecentTracksResponse,
  RefreshLyricsRequest,
  RemoveFavoriteRequest,
  SearchTracksResponse,
  UpdateTrackTagsRequest,
  UpdateTrackTagsResponse,
} from "@shumi/shared";
import type { LibraryIndexService } from "../../library/index.js";
import type { AuthContext } from "../auth.js";
import { getFolderTracksResponse, getFolderTreeResponse } from "../music-library.js";
import { resolveLyrics } from "../lyrics-service.js";
import { resolveFolderTopTracks } from "../folder-top-tracks-service.js";
import { resolvePersonalTopCelebration } from "../../library/recent-repository.js";
import { canWriteTrackTags, TrackTagUpdateFailure, updateTrackTags } from "../track-tags.js";

interface RegisterContentRoutesOptions {
  app: FastifyInstance;
  libraryIndex: LibraryIndexService;
  auth: AuthContext;
}

export function registerContentRoutes({
  app,
  libraryIndex,
  auth,
}: RegisterContentRoutesOptions): void {
  // --- Избранное ---

  app.get("/api/favorites", async (request): Promise<FavoriteTracksResponse> => {
    const user = auth.getAuthenticatedUser(request)!;
    return { paths: libraryIndex.getFavoriteTrackPaths(user.id) };
  });

  app.post(
    "/api/favorites",
    async (
      request: FastifyRequest<{ Body: AddFavoriteRequest }>,
      reply,
    ): Promise<LibraryActionResponse | { error: string }> => {
      const user = auth.getAuthenticatedUser(request)!;
      const track = request.body?.track;

      if (track === undefined || typeof track.path !== "string" || track.path.length === 0) {
        reply.code(400);
        return { error: "Body field 'track' is required" };
      }

      libraryIndex.addFavorite(user.id, track);
      return { ok: true };
    },
  );

  app.delete(
    "/api/favorites",
    async (
      request: FastifyRequest<{ Body: RemoveFavoriteRequest }>,
      reply,
    ): Promise<LibraryActionResponse | { error: string }> => {
      const user = auth.getAuthenticatedUser(request)!;
      const trackPath = request.body?.path?.trim();

      if (trackPath === undefined || trackPath.length === 0) {
        reply.code(400);
        return { error: "Body field 'path' is required" };
      }

      libraryIndex.removeFavorite(user.id, trackPath);
      return { ok: true };
    },
  );

  // --- Лирика ---

  app.get(
    "/api/lyrics",
    async (
      request: FastifyRequest<{ Querystring: { path?: string } }>,
      reply,
    ): Promise<LyricsResponse | { error: string }> => {
      const user = auth.getAuthenticatedUser(request);

      if (user === null) {
        reply.code(401);
        return { error: "Authentication required" };
      }

      const trackPath = request.query.path?.trim();

      if (trackPath === undefined || trackPath.length === 0) {
        reply.code(400);
        return { error: "Query parameter 'path' is required" };
      }

      const response = await resolveLyrics(trackPath, libraryIndex);

      if (response.status === "error" && response.error === "Track is not indexed") {
        reply.code(404);
      }

      return response;
    },
  );

  app.post(
    "/api/lyrics/refresh",
    async (
      request: FastifyRequest<{ Body: RefreshLyricsRequest }>,
      reply,
    ): Promise<LyricsResponse | { error: string }> => {
      const user = auth.getAuthenticatedUser(request);

      if (user === null) {
        reply.code(401);
        return { error: "Authentication required" };
      }

      const trackPath = request.body?.path?.trim();

      if (trackPath === undefined || trackPath.length === 0) {
        reply.code(400);
        return { error: "Body field 'path' is required" };
      }

      const response = await resolveLyrics(trackPath, libraryIndex, { forceRefresh: true });

      if (response.status === "error" && response.error === "Track is not indexed") {
        reply.code(404);
      }

      return response;
    },
  );

  // --- История и недавно воспроизведённые ---

  app.get(
    "/api/recent",
    async (request: FastifyRequest<{ Querystring: { limit?: string } }>): Promise<RecentTracksResponse> => {
      const user = auth.getAuthenticatedUser(request)!;
      const parsedLimit =
        request.query.limit !== undefined ? Number.parseInt(request.query.limit, 10) : undefined;
      return { tracks: libraryIndex.getRecentTracks(user.id, parsedLimit) };
    },
  );

  app.post(
    "/api/history",
    async (
      request: FastifyRequest<{ Body: AddHistoryEntryRequest }>,
      reply,
    ): Promise<(LibraryActionResponse & { personalScore: number; celebrationStrength: number }) | { error: string }> => {
      const user = auth.getAuthenticatedUser(request)!;
      const track = request.body?.track;

      if (track === undefined || typeof track.path !== "string" || track.path.length === 0) {
        reply.code(400);
        return { error: "Body field 'track' is required" };
      }

      const previousStanding = libraryIndex.getPersonalTopStanding(user.id, track.path);
      libraryIndex.addHistoryEntry(user.id, track, request.body?.contextLabel);
      const nextStanding = libraryIndex.getPersonalTopStanding(user.id, track.path);
      return {
        ok: true,
        personalScore: nextStanding?.score ?? 0,
        celebrationStrength: resolvePersonalTopCelebration(previousStanding, nextStanding),
      };
    },
  );

  // --- Поиск ---

  app.get(
    "/api/search",
    async (
      request: FastifyRequest<{ Querystring: { query?: string; limit?: string } }>,
    ): Promise<SearchTracksResponse> => {
      const query = request.query.query?.trim() ?? "";
      const parsedLimit =
        request.query.limit !== undefined ? Number.parseInt(request.query.limit, 10) : undefined;
      return { query, tracks: libraryIndex.searchTracks(query, parsedLimit) };
    },
  );

  // --- Редактирование тегов ---

  app.get<{ Querystring: { path?: string } }>("/api/tracks/tags", async (request, reply) => {
    if (!auth.requireAdmin(request, reply)) return reply;
    try {
      return { writable: await canWriteTrackTags(typeof request.query.path === "string" ? request.query.path : "", libraryIndex) };
    } catch (error) {
      if (!(error instanceof TrackTagUpdateFailure)) throw error;
      return reply.code(error.reason === "Track not found" || error.reason === "Track is not indexed" ? 404 : 400).send({ error: error.reason });
    }
  });

  app.patch(
    "/api/tracks/tags",
    async (
      request: FastifyRequest<{ Body: UpdateTrackTagsRequest }>,
      reply,
    ): Promise<UpdateTrackTagsResponse | { error: string }> => {
      const user = auth.requireAdmin(request, reply);

      if (user === null) {
        return { error: "Admin access required" };
      }

      try {
        return await updateTrackTags(request.body ?? {}, libraryIndex);
      } catch (error) {
        if (error instanceof TrackTagUpdateFailure) {
          if (error.reason === "Track not found" || error.reason === "Track is not indexed") {
            reply.code(404);
          } else if (error.reason === "Track is read-only") {
            reply.code(403);
          } else if (error.reason === "Failed to write tags") {
            reply.code(500);
          } else {
            reply.code(400);
          }

          return { error: error.reason };
        }

        throw error;
      }
    },
  );

  // --- Дерево папок и треки ---

  app.get("/api/folders/tree", async (): Promise<FolderTreeResponse> =>
    getFolderTreeResponse(libraryIndex),
  );

  app.get(
    "/api/folders/tracks",
    async (request: FastifyRequest, reply): Promise<FolderTracksResponse | { error: string }> => {
      const query = request.query as {
        path?: string;
        recursive?: string | boolean;
        indexedOnly?: string | boolean;
      };

      const folderPath = query.path;
      const recursive = query.recursive === true || query.recursive === "true";
      const indexedOnly = query.indexedOnly === true || query.indexedOnly === "true";

      if (folderPath === undefined || folderPath.length === 0) {
        reply.code(400);
        return { error: "Query parameter 'path' is required" };
      }

      const response = await getFolderTracksResponse(folderPath, libraryIndex, recursive, indexedOnly);

      if (response === null) {
        reply.code(404);
        return { error: "Folder not found" };
      }

      return response;
    },
  );

  app.get(
    "/api/folders/top-tracks",
    async (request: FastifyRequest<{ Querystring: { path?: string } }>, reply) => {
      const user = auth.getAuthenticatedUser(request)!;
      const folderPath = request.query.path?.trim();
      if (!folderPath) {
        reply.code(400);
        return { error: "Query parameter 'path' is required" };
      }
      const response = await resolveFolderTopTracks(user.id, folderPath, libraryIndex);
      if (response === null) {
        reply.code(404);
        return { error: "Folder not found" };
      }
      return response;
    },
  );
}
