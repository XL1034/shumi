import type { FastifyInstance, FastifyRequest } from "fastify";
import type {
  AddTracksToCollectionRequest,
  CollectionResponse,
  CollectionsResponse,
  CreateCollectionRequest,
  LibraryActionResponse,
  RemoveCollectionRequest,
  RemoveTrackFromCollectionRequest,
  ReorderCollectionTrackRequest,
  UpdateCollectionRequest,
} from "@shumi/shared";
import type { LibraryIndexService } from "../../library/index.js";
import type { AuthContext } from "../auth.js";

interface RegisterCollectionRoutesOptions {
  app: FastifyInstance;
  libraryIndex: LibraryIndexService;
  auth: AuthContext;
}

export function registerCollectionRoutes({
  app,
  libraryIndex,
  auth,
}: RegisterCollectionRoutesOptions): void {
  app.get("/api/collections", async (request): Promise<CollectionsResponse> => {
    const user = auth.getAuthenticatedUser(request)!;
    return {
      collections: libraryIndex.getCollections(user.id),
    };
  });

  app.get(
    "/api/collections/:id",
    async (
      request: FastifyRequest<{ Params: { id: string } }>,
      reply,
    ): Promise<CollectionResponse | { error: string }> => {
      const user = auth.getAuthenticatedUser(request)!;
      const collectionId = Number.parseInt(request.params.id, 10);

      if (!Number.isInteger(collectionId) || collectionId <= 0) {
        reply.code(400);
        return { error: "Collection id must be a positive integer" };
      }

      const collection = libraryIndex.getCollection(user.id, collectionId);

      if (collection === null) {
        reply.code(404);
        return { error: "Collection not found" };
      }

      return { collection };
    },
  );

  app.post(
    "/api/collections",
    async (
      request: FastifyRequest<{ Body: CreateCollectionRequest }>,
      reply,
    ): Promise<CollectionResponse | { error: string }> => {
      const user = auth.getAuthenticatedUser(request)!;
      const name = request.body?.name?.trim();
      const tracks = Array.isArray(request.body?.tracks) ? request.body.tracks : [];

      if (name === undefined || name.length === 0) {
        reply.code(400);
        return { error: "Body field 'name' is required" };
      }

      return {
        collection: libraryIndex.createCollection(user.id, name, tracks),
      };
    },
  );

  app.post(
    "/api/collections/tracks",
    async (
      request: FastifyRequest<{ Body: AddTracksToCollectionRequest }>,
      reply,
    ): Promise<CollectionResponse | { error: string }> => {
      const user = auth.getAuthenticatedUser(request)!;
      const collectionId = request.body?.collectionId;
      const tracks = Array.isArray(request.body?.tracks) ? request.body.tracks : [];
      const insertionIndex = request.body?.insertionIndex;

      if (!Number.isInteger(collectionId) || collectionId <= 0) {
        reply.code(400);
        return { error: "Body field 'collectionId' must be a positive integer" };
      }

      if (tracks.length === 0) {
        reply.code(400);
        return { error: "Body field 'tracks' must contain at least one track" };
      }

      if (insertionIndex !== undefined && (!Number.isInteger(insertionIndex) || insertionIndex < 0)) {
        reply.code(400);
        return { error: "Body field 'insertionIndex' must be a non-negative integer" };
      }

      const collection = libraryIndex.addTracksToCollection(user.id, collectionId, tracks, insertionIndex);

      if (collection === null) {
        reply.code(404);
        return { error: "Collection not found" };
      }

      return { collection };
    },
  );

  app.delete(
    "/api/collections/tracks",
    async (
      request: FastifyRequest<{ Body: RemoveTrackFromCollectionRequest }>,
      reply,
    ): Promise<CollectionResponse | { error: string }> => {
      const user = auth.getAuthenticatedUser(request)!;
      const collectionId = request.body?.collectionId;
      const trackPath = request.body?.path?.trim();

      if (!Number.isInteger(collectionId) || collectionId <= 0) {
        reply.code(400);
        return { error: "Body field 'collectionId' must be a positive integer" };
      }

      if (trackPath === undefined || trackPath.length === 0) {
        reply.code(400);
        return { error: "Body field 'path' is required" };
      }

      const collection = libraryIndex.removeTrackFromCollection(user.id, collectionId, trackPath);

      if (collection === null) {
        reply.code(404);
        return { error: "Collection not found or cannot be updated" };
      }

      return { collection };
    },
  );

  app.patch(
    "/api/collections/tracks/order",
    async (
      request: FastifyRequest<{ Body: ReorderCollectionTrackRequest }>,
      reply,
    ): Promise<CollectionResponse | { error: string }> => {
      const user = auth.getAuthenticatedUser(request)!;
      const collectionId = request.body?.collectionId;
      const trackPath = request.body?.path?.trim();
      const insertionIndex = request.body?.insertionIndex;

      if (!Number.isInteger(collectionId) || collectionId <= 0) {
        reply.code(400);
        return { error: "Body field 'collectionId' must be a positive integer" };
      }

      if (trackPath === undefined || trackPath.length === 0) {
        reply.code(400);
        return { error: "Body field 'path' is required" };
      }

      if (!Number.isInteger(insertionIndex) || insertionIndex < 0) {
        reply.code(400);
        return { error: "Body field 'insertionIndex' must be a non-negative integer" };
      }

      const collection = libraryIndex.reorderCollectionTrack(
        user.id,
        collectionId,
        trackPath,
        insertionIndex,
      );

      if (collection === null) {
        reply.code(404);
        return { error: "Collection or track not found, or collection cannot be reordered" };
      }

      return { collection };
    },
  );

  app.patch(
    "/api/collections",
    async (
      request: FastifyRequest<{ Body: UpdateCollectionRequest }>,
      reply,
    ): Promise<CollectionResponse | { error: string }> => {
      const user = auth.getAuthenticatedUser(request)!;
      const collectionId = request.body?.id;
      const name = request.body?.name?.trim();

      if (!Number.isInteger(collectionId) || collectionId <= 0) {
        reply.code(400);
        return { error: "Body field 'id' must be a positive integer" };
      }

      if (name === undefined || name.length === 0) {
        reply.code(400);
        return { error: "Body field 'name' is required" };
      }

      const collection = libraryIndex.updateCollection(user.id, collectionId, name);

      if (collection === null) {
        reply.code(404);
        return { error: "Collection not found or cannot be updated" };
      }

      return { collection };
    },
  );

  app.delete(
    "/api/collections",
    async (
      request: FastifyRequest<{ Body: RemoveCollectionRequest }>,
      reply,
    ): Promise<LibraryActionResponse | { error: string }> => {
      const user = auth.getAuthenticatedUser(request)!;
      const collectionId = request.body?.id;

      if (!Number.isInteger(collectionId) || collectionId <= 0) {
        reply.code(400);
        return { error: "Body field 'id' must be a positive integer" };
      }

      const removed = libraryIndex.removeCollection(user.id, collectionId);

      if (!removed) {
        reply.code(404);
        return { error: "Collection not found or cannot be removed" };
      }

      return { ok: true };
    },
  );
}
