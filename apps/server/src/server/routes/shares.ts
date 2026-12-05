import type { FastifyInstance, FastifyRequest } from "fastify";
import { basename } from "node:path";
import {
  TRACK_SHARE_TTL_HOURS,
  type CreateCollectionShareRequest,
  type CreateCollectionShareResponse,
  type CreateTrackShareRequest,
  type CreateTrackShareResponse,
  type FolderTrack,
  type PublicCollectionShareResponse,
  type PublicTrackShareResponse,
} from "@shumi/shared";
import type {
  LibraryIndexService,
  PublicCollectionShareRecord,
  PublicFolderShareRecord,
  PublicTrackShareRecord,
} from "../../library/index.js";
import type { AuthContext } from "../auth.js";
import { sendArtwork, streamTrack } from "../media.js";
import { getFolderTracksResponse } from "../music-library.js";
import { getServerSettings } from "../settings.js";

interface RegisterShareRoutesOptions {
  app: FastifyInstance;
  libraryIndex: LibraryIndexService;
  auth: AuthContext;
}

interface CreateFolderShareRequest {
  folderPath: string;
  ttlHours: (typeof TRACK_SHARE_TTL_HOURS)[number];
}

function isAllowedTtlHours(value: unknown): value is (typeof TRACK_SHARE_TTL_HOURS)[number] {
  return TRACK_SHARE_TTL_HOURS.includes(value as (typeof TRACK_SHARE_TTL_HOURS)[number]);
}

function getRequestOrigin(request: FastifyRequest): string {
  const forwardedProto = request.headers["x-forwarded-proto"];
  const proto = typeof forwardedProto === "string"
    ? forwardedProto.split(",", 1)[0]?.trim() || "http"
    : "http";

  return `${proto}://${request.headers.host ?? "localhost"}`;
}

function getValidShare(
  libraryIndex: LibraryIndexService,
  token: string | undefined,
): PublicTrackShareRecord | "expired" | null {
  if (token === undefined || token.length === 0) {
    return null;
  }

  const share = libraryIndex.getTrackShare(token);

  if (share === null || share.revokedAt !== null) {
    return null;
  }

  if (Date.parse(share.expiresAt) <= Date.now()) {
    return "expired";
  }

  return share;
}

function getValidCollectionShare(
  libraryIndex: LibraryIndexService,
  token: string | undefined,
): PublicCollectionShareRecord | "expired" | null {
  if (token === undefined || token.length === 0) {
    return null;
  }

  const share = libraryIndex.getCollectionShare(token);

  if (share === null || share.revokedAt !== null) {
    return null;
  }

  if (Date.parse(share.expiresAt) <= Date.now()) {
    return "expired";
  }

  return share;
}

function getValidFolderShare(
  libraryIndex: LibraryIndexService,
  token: string | undefined,
): PublicFolderShareRecord | "expired" | null {
  if (token === undefined || token.length === 0) {
    return null;
  }

  const share = libraryIndex.getFolderShare(token);

  if (share === null || share.revokedAt !== null) {
    return null;
  }

  if (Date.parse(share.expiresAt) <= Date.now()) {
    return "expired";
  }

  return share;
}

function toPublicTrack(track: FolderTrack): Omit<FolderTrack, "path" | "streamPath" | "artworkPath"> {
  const { path: _path, streamPath: _streamPath, artworkPath: _artworkPath, ...publicTrack } = track;
  return publicTrack;
}

function getPublicCollectionTrack(
  libraryIndex: LibraryIndexService,
  share: PublicCollectionShareRecord,
  indexParam: string | undefined,
): FolderTrack | null {
  if (share.createdByUserId === null || indexParam === undefined) {
    return null;
  }

  const trackIndex = Number.parseInt(indexParam, 10);

  if (!Number.isInteger(trackIndex) || trackIndex < 0) {
    return null;
  }

  const collection = libraryIndex.getCollection(share.createdByUserId, share.collectionId);
  return collection?.tracks[trackIndex] ?? null;
}

async function getPublicFolderTrack(
  libraryIndex: LibraryIndexService,
  share: PublicFolderShareRecord,
  indexParam: string | undefined,
): Promise<FolderTrack | null> {
  if (indexParam === undefined) {
    return null;
  }

  const trackIndex = Number.parseInt(indexParam, 10);

  if (!Number.isInteger(trackIndex) || trackIndex < 0) {
    return null;
  }

  const response = await getFolderTracksResponse(share.folderPath, libraryIndex, true);
  return response?.tracks[trackIndex] ?? null;
}

export function registerShareRoutes({
  app,
  libraryIndex,
  auth,
}: RegisterShareRoutesOptions): void {
  app.post(
    "/api/share-links/track",
    async (
      request: FastifyRequest<{ Body: CreateTrackShareRequest }>,
      reply,
    ): Promise<CreateTrackShareResponse | { error: string }> => {
      const user = auth.getAuthenticatedUser(request);

      if (user === null) {
        reply.code(401);
        return { error: "Authentication required" };
      }

      const trackPath = request.body?.trackPath;
      const ttlHours = request.body?.ttlHours;

      if (typeof trackPath !== "string" || trackPath.length === 0) {
        reply.code(400);
        return { error: "trackPath is required" };
      }

      if (!isAllowedTtlHours(ttlHours)) {
        reply.code(400);
        return { error: "ttlHours must be one of 1, 3, 12, 24, 168" };
      }

      const track = libraryIndex.getTrackByPath(trackPath);

      if (track === null) {
        reply.code(404);
        return { error: "Track not found" };
      }

      const share = libraryIndex.createTrackShare(track.path, user.id, ttlHours);

      return {
        token: share.token,
        url: `${getRequestOrigin(request)}/s/t/${share.token}`,
        expiresAt: share.expiresAt,
      };
    },
  );

  app.post(
    "/api/share-links/collection",
    async (
      request: FastifyRequest<{ Body: CreateCollectionShareRequest }>,
      reply,
    ): Promise<CreateCollectionShareResponse | { error: string }> => {
      const user = auth.getAuthenticatedUser(request);

      if (user === null) {
        reply.code(401);
        return { error: "Authentication required" };
      }

      const collectionId = request.body?.collectionId;
      const ttlHours = request.body?.ttlHours;

      if (!Number.isInteger(collectionId) || collectionId <= 0) {
        reply.code(400);
        return { error: "collectionId must be a positive integer" };
      }

      if (!isAllowedTtlHours(ttlHours)) {
        reply.code(400);
        return { error: "ttlHours must be one of 1, 3, 12, 24, 168" };
      }

      const collection = libraryIndex.getCollection(user.id, collectionId);

      if (collection === null) {
        reply.code(404);
        return { error: "Collection not found" };
      }

      const share = libraryIndex.createCollectionShare(collection.id, user.id, ttlHours);

      return {
        token: share.token,
        url: `${getRequestOrigin(request)}/s/c/${share.token}`,
        expiresAt: share.expiresAt,
      };
    },
  );

  app.post(
    "/api/share-links/folder",
    async (
      request: FastifyRequest<{ Body: CreateFolderShareRequest }>,
      reply,
    ): Promise<CreateTrackShareResponse | { error: string }> => {
      const user = auth.getAuthenticatedUser(request);

      if (user === null) {
        reply.code(401);
        return { error: "Authentication required" };
      }

      const folderPath = request.body?.folderPath;
      const ttlHours = request.body?.ttlHours;

      if (typeof folderPath !== "string" || folderPath.length === 0) {
        reply.code(400);
        return { error: "folderPath is required" };
      }

      if (!isAllowedTtlHours(ttlHours)) {
        reply.code(400);
        return { error: "ttlHours must be one of 1, 3, 12, 24, 168" };
      }

      const folder = await getFolderTracksResponse(folderPath, libraryIndex, false, true);

      if (folder === null) {
        reply.code(404);
        return { error: "Folder not found" };
      }

      const share = libraryIndex.createFolderShare(folder.folderPath, user.id, ttlHours);

      return {
        token: share.token,
        url: `${getRequestOrigin(request)}/s/f/${share.token}`,
        expiresAt: share.expiresAt,
      };
    },
  );

  app.get(
    "/api/public-shares/tracks/:token",
    async (
      request: FastifyRequest<{ Params: { token?: string } }>,
      reply,
    ): Promise<PublicTrackShareResponse | { error: string }> => {
      const share = getValidShare(libraryIndex, request.params.token);

      if (share === null) {
        reply.code(404);
        return { error: "Share not found" };
      }

      if (share === "expired") {
        reply.code(410);
        return { error: "Share expired" };
      }

      const track = libraryIndex.getTrackByPath(share.trackPath);

      if (track === null) {
        reply.code(404);
        return { error: "Track not found" };
      }

      libraryIndex.recordTrackShareAccess(share.token);

      return {
        appDisplayName: getServerSettings(libraryIndex).appDisplayName,
        expiresAt: share.expiresAt,
        track: toPublicTrack(track),
        streamUrl: `/api/public-shares/tracks/${encodeURIComponent(share.token)}/stream`,
        artworkUrl: `/api/public-shares/tracks/${encodeURIComponent(share.token)}/artwork`,
      };
    },
  );

  app.get(
    "/api/public-shares/collections/:token",
    async (
      request: FastifyRequest<{ Params: { token?: string } }>,
      reply,
    ): Promise<PublicCollectionShareResponse | { error: string }> => {
      const share = getValidCollectionShare(libraryIndex, request.params.token);

      if (share === null) {
        reply.code(404);
        return { error: "Share not found" };
      }

      if (share === "expired") {
        reply.code(410);
        return { error: "Share expired" };
      }

      if (share.createdByUserId === null) {
        reply.code(404);
        return { error: "Share owner not found" };
      }

      const collection = libraryIndex.getCollection(share.createdByUserId, share.collectionId);

      if (collection === null) {
        reply.code(404);
        return { error: "Collection not found" };
      }

      libraryIndex.recordCollectionShareAccess(share.token);

      return {
        appDisplayName: getServerSettings(libraryIndex).appDisplayName,
        expiresAt: share.expiresAt,
        collection: {
          name: collection.name,
          trackCount: collection.tracks.length,
          tracks: collection.tracks.map((track, index) => ({
            index,
            track: toPublicTrack(track),
            streamUrl: `/api/public-shares/collections/${encodeURIComponent(share.token)}/tracks/${index}/stream`,
            artworkUrl: `/api/public-shares/collections/${encodeURIComponent(share.token)}/tracks/${index}/artwork`,
          })),
        },
      };
    },
  );

  app.get(
    "/api/public-shares/folders/:token",
    async (
      request: FastifyRequest<{ Params: { token?: string } }>,
      reply,
    ): Promise<PublicCollectionShareResponse | { error: string }> => {
      const share = getValidFolderShare(libraryIndex, request.params.token);

      if (share === null) {
        reply.code(404);
        return { error: "Share not found" };
      }

      if (share === "expired") {
        reply.code(410);
        return { error: "Share expired" };
      }

      const folder = await getFolderTracksResponse(share.folderPath, libraryIndex, true);

      if (folder === null) {
        reply.code(404);
        return { error: "Folder not found" };
      }

      libraryIndex.recordFolderShareAccess(share.token);

      const folderName = basename(folder.folderPath) || folder.folderPath;

      return {
        appDisplayName: getServerSettings(libraryIndex).appDisplayName,
        expiresAt: share.expiresAt,
        collection: {
          name: folderName,
          trackCount: folder.tracks.length,
          tracks: folder.tracks.map((track, index) => ({
            index,
            track: toPublicTrack(track),
            streamUrl: `/api/public-shares/folders/${encodeURIComponent(share.token)}/tracks/${index}/stream`,
            artworkUrl: `/api/public-shares/folders/${encodeURIComponent(share.token)}/tracks/${index}/artwork`,
          })),
        },
      };
    },
  );

  app.get(
    "/api/public-shares/collections/:token/tracks/:index/stream",
    async (request: FastifyRequest<{ Params: { token?: string; index?: string } }>, reply) => {
      const share = getValidCollectionShare(libraryIndex, request.params.token);

      if (share === null) {
        reply.code(404);
        return { error: "Share not found" };
      }

      if (share === "expired") {
        reply.code(410);
        return { error: "Share expired" };
      }

      const track = getPublicCollectionTrack(libraryIndex, share, request.params.index);

      if (track === null) {
        reply.code(404);
        return { error: "Track not found" };
      }

      return streamTrack(track.path, libraryIndex, request.headers.range, reply);
    },
  );

  app.get(
    "/api/public-shares/collections/:token/tracks/:index/artwork",
    async (request: FastifyRequest<{ Params: { token?: string; index?: string } }>, reply) => {
      const share = getValidCollectionShare(libraryIndex, request.params.token);

      if (share === null) {
        reply.code(404);
        return { error: "Share not found" };
      }

      if (share === "expired") {
        reply.code(410);
        return { error: "Share expired" };
      }

      const track = getPublicCollectionTrack(libraryIndex, share, request.params.index);

      if (track === null) {
        reply.code(404);
        return { error: "Track not found" };
      }

      return sendArtwork(track.path, libraryIndex, reply);
    },
  );

  app.get(
    "/api/public-shares/folders/:token/tracks/:index/stream",
    async (request: FastifyRequest<{ Params: { token?: string; index?: string } }>, reply) => {
      const share = getValidFolderShare(libraryIndex, request.params.token);

      if (share === null) {
        reply.code(404);
        return { error: "Share not found" };
      }

      if (share === "expired") {
        reply.code(410);
        return { error: "Share expired" };
      }

      const track = await getPublicFolderTrack(libraryIndex, share, request.params.index);

      if (track === null) {
        reply.code(404);
        return { error: "Track not found" };
      }

      return streamTrack(track.path, libraryIndex, request.headers.range, reply);
    },
  );

  app.get(
    "/api/public-shares/folders/:token/tracks/:index/artwork",
    async (request: FastifyRequest<{ Params: { token?: string; index?: string } }>, reply) => {
      const share = getValidFolderShare(libraryIndex, request.params.token);

      if (share === null) {
        reply.code(404);
        return { error: "Share not found" };
      }

      if (share === "expired") {
        reply.code(410);
        return { error: "Share expired" };
      }

      const track = await getPublicFolderTrack(libraryIndex, share, request.params.index);

      if (track === null) {
        reply.code(404);
        return { error: "Track not found" };
      }

      return sendArtwork(track.path, libraryIndex, reply);
    },
  );

  app.get(
    "/api/public-shares/tracks/:token/stream",
    async (request: FastifyRequest<{ Params: { token?: string } }>, reply) => {
      const share = getValidShare(libraryIndex, request.params.token);

      if (share === null) {
        reply.code(404);
        return { error: "Share not found" };
      }

      if (share === "expired") {
        reply.code(410);
        return { error: "Share expired" };
      }

      return streamTrack(share.trackPath, libraryIndex, request.headers.range, reply);
    },
  );

  app.get(
    "/api/public-shares/tracks/:token/artwork",
    async (request: FastifyRequest<{ Params: { token?: string } }>, reply) => {
      const share = getValidShare(libraryIndex, request.params.token);

      if (share === null) {
        reply.code(404);
        return { error: "Share not found" };
      }

      if (share === "expired") {
        reply.code(410);
        return { error: "Share expired" };
      }

      return sendArtwork(share.trackPath, libraryIndex, reply);
    },
  );
}
