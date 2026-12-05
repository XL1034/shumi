import { closeMediaCache } from "./media-cache.js";
import { validId, validPlayback, type UploadRequest } from "./playback-uploads.js";
import { readMediaDirectory } from "../library/media-files.js";
import { join } from "node:path";
import type { FastifyInstance } from "fastify";
import type { FolderTrack } from "@shumi/shared";
import type { LibraryIndexService } from "../library/index.js";
import type { AuthContext } from "../server/auth.js";
import { getFolderTracksResponse, resolveFolderPath } from "../server/music-library.js";
import { MobileError, type PlaybackState } from "./repository.js";
import { mobileArtwork } from "./artwork.js";
import { mobileContent } from "./content.js";
import type { CollectionMutation } from "./sync.js";
import { describeResource } from "./manifest.js";
import type { AccessRevocation } from "./access.js";

export function registerMobileRoutes({ app, libraryIndex: library, auth }: { app: FastifyInstance; libraryIndex: LibraryIndexService; auth: AuthContext }) {
  app.register(async (api) => {
    const manifestJobs = new Set<Promise<void>>();
    let closing = false;
    api.addHook("onClose", async () => {
      closing = true;
      await Promise.allSettled(manifestJobs);
      await closeMediaCache(library);
    });
    api.setErrorHandler((error, request, reply) => {
      if (error instanceof MobileError) return reply.code(error.statusCode).send({ code: error.code, error: error.message, message: error.message, retryable: error.statusCode >= 500 || error.statusCode === 429, requestId: request.id, details: error.details });
      const status = (error as { statusCode?: number }).statusCode ?? 500;
      return reply.code(status).send({ code: status < 500 ? "INVALID_REQUEST" : "INTERNAL_ERROR", error: status < 500 ? "Invalid request" : "Mobile request failed", message: status < 500 ? "Invalid request" : "Mobile request failed", retryable: status >= 500 || status === 429, requestId: request.id });
    });
    const repo = library.mobile;
    api.get("/capabilities", async () => ({ serverInstanceId: repo.serverInstanceId, apiVersion: 1, minClientVersion: "0.1.0", configured: library.getUserCount() > 0,
      features: { mutations: true, contextSnapshots: true, devicePlayback: true, contentValidators: true, offlineManifests: true, sync: true, pagedSummaries: true, artwork: true },
      limits: { pageSize: 200, queueEntries: 100_000 } }));
    type SummaryQuery = { parent?: string; cursor?: string; limit?: string };
    api.get<{ Querystring: SummaryQuery }>("/folders", async (request) => {
      const { parent, cursor, limit } = request.query;
      const userId = auth.getAuthenticatedUser(request)!.id;
      if (cursor) {
        const { entries, ...page } = repo.summaries.page(userId, "folders", parent ?? "", cursor, Number(limit ?? 100));
        return { ...page, folders: entries };
      }
      const roots = library.getMusicRoots();
      let folders: { id: string; name: string }[];
      if (!parent) folders = roots.map((root) => ({ id: repo.identity("folder", root.path), name: root.label }));
      else {
        const canonical = await resolveFolderPath(repo.resolve("folder", parent), library);
        if (!canonical) throw new MobileError(404, "NOT_FOUND", "Folder unavailable");
        const entries = await readMediaDirectory(canonical, roots.map(root => root.path));
        folders = entries.filter((entry) => entry.isDirectory()).map((entry) => ({ id: repo.identity("folder", join(canonical, entry.name)), name: entry.name }));
      }
      folders.sort((a, b) => a.name.localeCompare(b.name, "en") || a.id.localeCompare(b.id, "en"));
      if (limit === undefined) return { folders }; // Compatibility with development clients before paged summaries.
      const { entries, ...page } = repo.summaries.create(userId, "folders", parent ?? "", folders, Number(limit));
      return { ...page, folders: entries };
    });
    api.get<{ Querystring: SummaryQuery }>("/collections", async (request) => {
      const { cursor, limit } = request.query;
      const userId = auth.getAuthenticatedUser(request)!.id;
      if (cursor) {
        const { entries, ...page } = repo.summaries.page(userId, "collections", "", cursor, Number(limit ?? 100));
        return { ...page, collections: entries };
      }
      const collections = library.mobileSync.summaries(userId).sort((a, b) => Number(b.systemKey === "favorites") - Number(a.systemKey === "favorites") || a.name.localeCompare(b.name, "en") || a.id - b.id);
      if (limit === undefined) return { collections };
      const { entries, ...page } = repo.summaries.create(userId, "collections", "", collections, Number(limit));
      return { ...page, collections: entries };
    });
    api.get<{ Params: { id: string }; Querystring: SummaryQuery }>("/collections/:id", async (request) => {
      const userId = auth.getAuthenticatedUser(request)!.id;
      const { cursor, limit } = request.query;
      if (cursor) {
        const { entries, metadata, ...page } = repo.summaries.page(userId, "collectionEntries", request.params.id, cursor, Number(limit ?? 100));
        return { ...page, collection: { ...metadata, tracks: entries } };
      }
      const collection = library.mobileSync.collection(userId, Number(request.params.id));
      if (limit === undefined) return { collection };
      const { tracks, ...header } = collection;
      const { entries, metadata, ...page } = repo.summaries.create(userId, "collectionEntries", request.params.id, tracks, Number(limit), header);
      return { ...page, collection: { ...metadata, tracks: entries } };
    });
    api.post<{ Body: CollectionMutation }>("/collections", { bodyLimit: 16 * 1024 * 1024 }, async (request) => library.mobileSync.mutateCollection(auth.getAuthenticatedUser(request)!.id, null, request.body));
    api.patch<{ Params: { id: string }; Body: CollectionMutation }>("/collections/:id", { bodyLimit: 16 * 1024 * 1024 }, async (request) => library.mobileSync.mutateCollection(auth.getAuthenticatedUser(request)!.id, Number(request.params.id), request.body));
    type CollectionEdit = Omit<CollectionMutation, "action">;
    api.delete<{ Params: { id: string }; Body: CollectionEdit }>("/collections/:id", async (request) =>
      library.mobileSync.mutateCollection(auth.getAuthenticatedUser(request)!.id, Number(request.params.id), { ...request.body, action: "delete" }));
    for (const [method, action] of [["POST", "add"], ["PATCH", "reorder"], ["DELETE", "remove"]] as const) {
      api.route<{ Params: { id: string }; Body: CollectionEdit }>({ method, url: "/collections/:id/entries", bodyLimit: 16 * 1024 * 1024,
        handler: async (request) => library.mobileSync.mutateCollection(auth.getAuthenticatedUser(request)!.id, Number(request.params.id), { ...request.body, action }) });
    }
    api.get("/favorites", async (request) => library.mobileSync.favorites(auth.getAuthenticatedUser(request)!.id));
    api.get<{ Params: { id: string } }>("/tracks/:id", async (request) => {
      library.mobileAccess.assertAccess(auth.getAuthenticatedUser(request)!.id, undefined, request.params.id);
      const track = library.getTrackByPath(repo.resolve("track", request.params.id));
      if (!track) throw new MobileError(410, "SOURCE_REMOVED", "Source no longer indexed; existing authorized snapshots remain usable");
      return { track: repo.track(track) };
    });
    api.put<{ Params: { trackId: string }; Body: { operationId: string; baseRevision: number; favorite: boolean } }>("/favorites/:trackId", async (request) => library.mobileSync.favorite(auth.getAuthenticatedUser(request)!.id, request.params.trackId, request.body));
    api.post<{ Body: { events: { eventId: string; trackId: string; eventTime: string }[] } }>("/history/events", async (request) => library.mobileSync.history(auth.getAuthenticatedUser(request)!.id, request.body?.events));
    api.get<{ Querystring: { cursor?: string } }>("/changes", async (request) => {
      const userId = auth.getAuthenticatedUser(request)!.id;
      const page = library.mobileSync.changes(userId, request.query.cursor);
      const access = library.mobileAccess.all(userId);
      return { ...page, changes: page.changes.map(change => change.kind === "access" ? { ...change, details: access.find(value => value.revision === change.revision) } : change) };
    });
    api.post<{ Body: { userId: number; scope: AccessRevocation["scope"]; reason: string; deviceId?: string; trackIds?: string[] } }>("/admin/access/revocations", async (request) => {
      if (!auth.getAuthenticatedUser(request)!.isAdmin) throw new MobileError(403, "ADMIN_REQUIRED", "Admin access required");
      const body = request.body;
      if (!body || !["device", "account", "tracks"].includes(body.scope) || !library.getUserById(body.userId)) throw new MobileError(400, "INVALID_REQUEST", "Existing user and supported scope required");
      if (body.scope === "tracks") for (const id of body.trackIds ?? []) repo.resolve("track", id);
      return library.mobileAccess.revoke(body.userId, body.scope, body.reason, body);
    });
    type ContextRequest = { type: string; ref?: string; query?: string; recursive?: boolean; trackIds?: string[] };
    async function contextSnapshot(userId: number, body: ContextRequest, binding?: string) {
      if (!body || typeof body.type !== "string" || (body.recursive !== undefined && typeof body.recursive !== "boolean")) throw new MobileError(400, "INVALID_REQUEST", "Context type is required");
      let tracks: FolderTrack[];
      switch (body.type) {
        case "folder": {
          if (typeof body.ref !== "string") throw new MobileError(400, "INVALID_REQUEST", "Folder ID required");
          const folderPath = await resolveFolderPath(repo.resolve("folder", body.ref), library);
          if (!folderPath) throw new MobileError(404, "NOT_FOUND", "Folder unavailable");
          const response = await getFolderTracksResponse(folderPath, library, body.recursive === true);
          if (!response) throw new MobileError(404, "NOT_FOUND", "Folder unavailable");
          if (response.unavailableFolders?.length) throw new MobileError(503, "UNAVAILABLE", "Folder snapshot is incomplete");
          tracks = response.tracks;
          break;
        }
        case "collection": {
          const collection = library.getCollection(userId, Number(body.ref));
          if (!collection) throw new MobileError(404, "NOT_FOUND", "Collection not found");
          tracks = collection.tracks;
          break;
        }
        case "search":
          if (typeof body.query !== "string" || body.query.length > 500) throw new MobileError(400, "INVALID_REQUEST", "Search query required");
          tracks = library.searchTracks(body.query, 100_001); break;
        case "recent": tracks = library.getRecentTracks(userId, 100_001); break;
        case "queue":
          if (!Array.isArray(body.trackIds) || body.trackIds.length > 100_000 || body.trackIds.some((id) => typeof id !== "string")) throw new MobileError(400, "INVALID_REQUEST", "Track IDs required");
          tracks = body.trackIds.map((id) => {
            const track = library.getTrackByPath(repo.resolve("track", id));
            if (!track) throw new MobileError(404, "NOT_FOUND", "Track unavailable");
            return track;
          }); break;
        default: throw new MobileError(400, "INVALID_REQUEST", "Unknown context type");
      }
      return repo.snapshot(userId, tracks, { binding, sortByName: body.type === "folder" });
    }
    api.post<{ Body: ContextRequest }>("/contexts/snapshots", { bodyLimit: 16 * 1024 * 1024 }, async (request, reply) => {
      const snapshot = await contextSnapshot(auth.getAuthenticatedUser(request)!.id, request.body);
      reply.code(201); return snapshot;
    });
    type ContextQuery = { parent?: string; query?: string; recursive?: string; cursor?: string; limit?: string };
    for (const [path, type] of [["/tracks", "folder"], ["/search", "search"], ["/recent", "recent"]] as const) {
      api.get<{ Querystring: ContextQuery }>(path, async (request) => {
        const { parent, query, recursive, cursor, limit = "100" } = request.query;
        if (recursive !== undefined && !["true", "false"].includes(recursive)) throw new MobileError(400, "INVALID_REQUEST", "recursive must be true or false");
        if (type === "folder" && !parent || type === "search" && typeof query !== "string") throw new MobileError(400, "INVALID_REQUEST", "Context filter required");
        const pageSize = Number(limit);
        if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > 200) throw new MobileError(400, "INVALID_REQUEST", "Page size must be 1–200");
        const body: ContextRequest = { type, ...(type === "folder" ? { ref: parent, recursive: recursive === "true" } : {}), ...(type === "search" ? { query } : {}) };
        const binding = JSON.stringify(body);
        const userId = auth.getAuthenticatedUser(request)!.id;
        if (cursor) return repo.contextPage(userId, binding, cursor, pageSize);
        const snapshot = await contextSnapshot(userId, body, binding);
        return repo.page(userId, snapshot.snapshotId, undefined, pageSize);
      });
    }
    api.get<{ Params: { id: string }; Querystring: { cursor?: string; limit?: string } }>("/contexts/snapshots/:id/entries", async (request) =>
      repo.page(auth.getAuthenticatedUser(request)!.id, request.params.id, request.query.cursor, request.query.limit === undefined ? 100 : Number(request.query.limit)));
    api.post<{ Body: { snapshotId: string } }>("/offline/manifests", async (request, reply) => {
      if (!validId(request.body?.snapshotId)) throw new MobileError(400, "INVALID_REQUEST", "Snapshot ID required");
      if (manifestJobs.size >= 2) throw new MobileError(429, "MANIFEST_BUSY", "Try again after current manifests complete");
      const userId = auth.getAuthenticatedUser(request)!.id;
      const { id, created } = repo.createManifest(userId, request.body.snapshotId);
      if (created) {
        const job = (async () => {
          type Descriptor = Awaited<ReturnType<typeof describeResource>> | { error: string; details?: Record<string, unknown> };
          const resources = new Map<string, Descriptor>();
          let bytes = 0;
          try {
            let cursor: string | undefined;
            do {
              const page = repo.page(userId, request.body.snapshotId, cursor);
              for (const entry of page.entries) {
                if (closing) throw new MobileError(503, "UNAVAILABLE", "Server stopping");
                let descriptor = resources.get(entry.trackId);
                if (!descriptor) {
                  try {
                    library.mobileAccess.assertAccess(userId, undefined, entry.trackId);
                    descriptor = await describeResource(library, entry.trackId);
                    bytes += descriptor.sizeBytes;
                  } catch (error) {
                    descriptor = { error: error instanceof MobileError ? error.code : "SOURCE_UNAVAILABLE", ...(error instanceof MobileError && error.details ? { details: error.details } : {}) };
                  }
                  resources.set(entry.trackId, descriptor);
                }
                repo.manifestEntry(id, entry.order, { ...entry, ...descriptor });
              }
              cursor = page.nextCursor ?? undefined;
            } while (cursor);
            repo.finishManifest(id, bytes);
          } catch (error) { repo.finishManifest(id, bytes, error instanceof MobileError ? error.code : "SOURCE_UNAVAILABLE"); }
        })();
        manifestJobs.add(job);
        void job.finally(() => manifestJobs.delete(job)).catch(() => {});
      }
      reply.code(202);
      return repo.manifest(userId, id);
    });
    api.get<{ Params: { id: string }; Querystring: { cursor?: string } }>("/offline/manifests/:id", async (request) => repo.manifest(auth.getAuthenticatedUser(request)!.id, request.params.id, request.query.cursor));
    api.post<{ Body: { deviceId: string; name: string } }>("/devices", async (request) => {
      const body = request.body;
      if (!body || body.deviceId === "web" || !validId(body.deviceId) || typeof body.name !== "string" || !body.name.trim() || body.name.length > 100) throw new MobileError(400, "INVALID_REQUEST", "Device ID and name required");
      library.mobileAccess.bind(request.cookies.shumi_session!, auth.getAuthenticatedUser(request)!.id, body.deviceId);
      return repo.registerDevice(auth.getAuthenticatedUser(request)!.id, body.deviceId, body.name);
    });
    function webPlayback(userId: number) {
      const source = library.getPlaybackSession(userId);
      const revision = repo.webRevision(userId);
      const queue = source.queue.map((track, index) => ({ entryId: `web_${revision}_${index}`, trackId: repo.track(track).trackId }));
      return { deviceId: "web", name: "Web", revision, state: { queue, currentEntryId: queue[source.currentIndex]?.entryId ?? null,
        positionMs: Math.round(source.currentTime * 1000), repeat: source.repeatMode, shuffle: source.isShuffleEnabled } };
    }
    api.get<{ Querystring: { summary?: string } }>("/devices", async (request) => {
      const userId = auth.getAuthenticatedUser(request)!.id;
      if (request.query.summary !== undefined && !["true", "false"].includes(request.query.summary)) throw new MobileError(400, "INVALID_REQUEST", "summary must be true or false");
      return { devices: request.query.summary === "true" ? repo.deviceSummaries(userId) : [...repo.devices(userId), webPlayback(userId)] };
    });
    api.get<{ Params: { id: string } }>("/devices/:id/playback", async (request) => {
      const userId = auth.getAuthenticatedUser(request)!.id;
      return request.params.id === "web" ? webPlayback(userId) : repo.playback(userId, request.params.id);
    });
    api.put<{ Params: { id: string }; Body: { operationId: string; baseRevision: number; state: PlaybackState } }>("/devices/:id/playback", async (request) => {
      const body = request.body;
      if (!body || !validId(body.operationId) || !Number.isSafeInteger(body.baseRevision) || body.baseRevision < 0 || !validPlayback(body.state)) throw new MobileError(400, "INVALID_REQUEST", "Invalid playback state");
      if (request.params.id === "web") throw new MobileError(403, "READ_ONLY_SESSION", "Web session can only be imported");
      for (const entry of body.state.queue) repo.resolve("track", entry.trackId);
      return repo.savePlayback(auth.getAuthenticatedUser(request)!.id, request.params.id, body.operationId, body.baseRevision, body.state);
    });
    api.patch<{ Params: { id: string }; Body: { operationId: string; baseRevision: number; state: Omit<PlaybackState, "queue"> } }>("/devices/:id/playback", async (request) => {
      const body = request.body;
      if (!body || !validId(body.operationId) || !Number.isSafeInteger(body.baseRevision) || body.baseRevision < 0 || !body.state || typeof body.state !== "object" || Array.isArray(body.state) || "queue" in body.state) throw new MobileError(400, "INVALID_REQUEST", "Invalid playback checkpoint");
      if (request.params.id === "web") throw new MobileError(403, "READ_ONLY_SESSION", "Web session can only be imported");
      return repo.patchPlayback(auth.getAuthenticatedUser(request)!.id, request.params.id, body.operationId, body.baseRevision, {
        currentEntryId: body.state.currentEntryId, positionMs: body.state.positionMs, repeat: body.state.repeat, shuffle: body.state.shuffle,
      });
    });
    api.post<{ Body: UploadRequest }>("/playback/uploads", async (request) => repo.beginUpload(auth.getAuthenticatedUser(request)!.id, request.body));
    api.put<{ Params: { id: string; index: string }; Body: { entries: PlaybackState["queue"] } }>("/playback/uploads/:id/chunks/:index", { bodyLimit: 1024 * 1024 }, async (request) => repo.putUploadChunk(auth.getAuthenticatedUser(request)!.id, request.params.id, Number(request.params.index), request.body?.entries));
    api.post<{ Params: { id: string } }>("/playback/uploads/:id/commit", async (request) => repo.commitUpload(auth.getAuthenticatedUser(request)!.id, request.params.id));
    api.get<{ Params: { id: string } }>("/tracks/:id/artwork", async (request, reply) => {
      library.mobileAccess.assertAccess(auth.getAuthenticatedUser(request)!.id, undefined, request.params.id);
      return mobileArtwork(library, request.params.id, request, reply);
    });
    api.get<{ Params: { id: string }; Querystring: { revision?: string } }>("/tracks/:id/content", async (request, reply) => {
      library.mobileAccess.assertAccess(auth.getAuthenticatedUser(request)!.id, undefined, request.params.id);
      return mobileContent(library, request.params.id, request.query.revision, request, reply);
    });
  }, { prefix: "/api/mobile/v1" });
}
