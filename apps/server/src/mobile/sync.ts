import { createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { createCollectionRepository } from "../library/collection-repository.js";
import type { createRecentRepository } from "../library/recent-repository.js";
import type { createTrackRepository } from "../library/track-repository.js";
import { MobileError, type createMobileRepository } from "./repository.js";

type Collections = ReturnType<typeof createCollectionRepository>;
export interface CollectionMutation {
  operationId: string; baseRevision: number; clientCollectionId?: string;
  action: "create" | "rename" | "delete" | "add" | "remove" | "reorder";
  name?: string; trackIds?: string[];
}

/** Versions/change journal live beside the legacy tables, so web writes participate too. */
export function createMobileSyncRepository(db: DatabaseSync, collections: Collections,
  recent: ReturnType<typeof createRecentRepository>, tracks: ReturnType<typeof createTrackRepository>,
  mobile: ReturnType<typeof createMobileRepository>) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS mobile_collection_versions (
      user_id INTEGER NOT NULL, collection_id INTEGER NOT NULL, revision INTEGER NOT NULL,
      deleted INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(user_id,collection_id));
    CREATE TABLE IF NOT EXISTS mobile_changes (
      sequence INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL,
      kind TEXT NOT NULL, entity_id TEXT NOT NULL, revision INTEGER NOT NULL, deleted INTEGER NOT NULL DEFAULT 0);
    CREATE INDEX IF NOT EXISTS mobile_changes_owner ON mobile_changes(user_id,sequence);
    CREATE TABLE IF NOT EXISTS mobile_history_events (
      user_id INTEGER NOT NULL, event_id TEXT NOT NULL, track_id TEXT NOT NULL,
      event_time TEXT NOT NULL, received_at TEXT NOT NULL, PRIMARY KEY(user_id,event_id));
    INSERT OR IGNORE INTO mobile_collection_versions(user_id,collection_id,revision)
      SELECT user_id,id,1 FROM collections;
    CREATE TRIGGER IF NOT EXISTS mobile_collection_created AFTER INSERT ON collections WHEN NEW.user_id IS NOT NULL BEGIN
      INSERT INTO mobile_collection_versions VALUES(NEW.user_id,NEW.id,1,0);
      INSERT INTO mobile_changes(user_id,kind,entity_id,revision) VALUES(NEW.user_id,'collection',NEW.id,1);
    END;
    CREATE TRIGGER IF NOT EXISTS mobile_collection_updated AFTER UPDATE ON collections WHEN NEW.user_id IS NOT NULL BEGIN
      INSERT INTO mobile_collection_versions VALUES(NEW.user_id,NEW.id,1,0)
        ON CONFLICT(user_id,collection_id) DO UPDATE SET revision=revision+1;
      INSERT INTO mobile_changes(user_id,kind,entity_id,revision)
        SELECT NEW.user_id,'collection',NEW.id,revision FROM mobile_collection_versions WHERE user_id=NEW.user_id AND collection_id=NEW.id;
    END;
    CREATE TRIGGER IF NOT EXISTS mobile_collection_deleted AFTER DELETE ON collections BEGIN
      UPDATE mobile_collection_versions SET revision=revision+1,deleted=1 WHERE user_id=OLD.user_id AND collection_id=OLD.id;
      INSERT INTO mobile_changes(user_id,kind,entity_id,revision,deleted)
        SELECT OLD.user_id,'collection',OLD.id,revision,1 FROM mobile_collection_versions WHERE user_id=OLD.user_id AND collection_id=OLD.id;
    END;
    CREATE TRIGGER IF NOT EXISTS mobile_collection_track_metadata AFTER UPDATE ON collection_tracks BEGIN
      UPDATE collections SET updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=NEW.collection_id;
    END;
    CREATE TRIGGER IF NOT EXISTS mobile_track_metadata AFTER UPDATE ON tracks
      WHEN NEW.title IS NOT OLD.title OR NEW.artist IS NOT OLD.artist OR NEW.album IS NOT OLD.album OR NEW.file_size IS NOT OLD.file_size OR NEW.mtime_ms IS NOT OLD.mtime_ms BEGIN
      INSERT INTO mobile_changes(user_id,kind,entity_id,revision)
        SELECT 0,'metadata',id,(SELECT COALESCE(MAX(sequence),0)+1 FROM mobile_changes)
          FROM mobile_identities WHERE kind='track' AND path=NEW.path;
    END;
    CREATE TRIGGER IF NOT EXISTS mobile_track_removed AFTER DELETE ON tracks BEGIN
      INSERT INTO mobile_changes(user_id,kind,entity_id,revision,deleted)
        SELECT 0,'metadata',id,(SELECT COALESCE(MAX(sequence),0)+1 FROM mobile_changes),1
          FROM mobile_identities WHERE kind='track' AND path=OLD.path;
    END;
    CREATE TRIGGER IF NOT EXISTS mobile_track_restored AFTER INSERT ON tracks BEGIN
      INSERT INTO mobile_changes(user_id,kind,entity_id,revision)
        SELECT 0,'metadata',id,(SELECT COALESCE(MAX(sequence),0)+1 FROM mobile_changes)
          FROM mobile_identities WHERE kind='track' AND path=NEW.path;
    END;
    CREATE TRIGGER IF NOT EXISTS mobile_history_created AFTER INSERT ON play_history WHEN NEW.user_id IS NOT NULL BEGIN
      INSERT INTO mobile_changes(user_id,kind,entity_id,revision) VALUES(NEW.user_id,'history',NEW.id,1);
    END;
  `);
  function version(userId: number, id: number) {
    return db.prepare("SELECT revision,deleted FROM mobile_collection_versions WHERE user_id=? AND collection_id=?").get(userId, id) as { revision: number; deleted: number } | undefined;
  }
  function collection(userId: number, id: number) {
    const value = collections.getCollection(userId, id);
    if (!value) throw new MobileError(404, "COLLECTION_DELETED", "Collection no longer exists", { currentRevision: version(userId, id)?.revision ?? 0 });
    return { ...value, revision: version(userId, id)?.revision ?? 1,
      tracks: value.tracks.map((track) => ({ ...mobile.track(track), entryId: mobile.track(track).trackId })) };
  }
  function summaries(userId: number) {
    collections.getFavoriteTrackPaths(userId);
    return collections.getCollections(userId).map((value) => ({ ...value, revision: version(userId, value.id)?.revision ?? 1 }));
  }
  function resolveTrack(id: string) {
    const track = tracks.getTrackByPath(mobile.resolve("track", id));
    if (!track) throw new MobileError(404, "TRACK_UNAVAILABLE", "Track is no longer indexed");
    return track;
  }
  function operation<T>(userId: number, id: string, payload: unknown, run: () => T): T {
    if (typeof id !== "string" || !id || id.length > 200) throw new MobileError(400, "INVALID_REQUEST", "Operation ID required");
    const hash = createHash("sha256").update(JSON.stringify(payload)).digest("hex");
    db.exec("SAVEPOINT mobile_mutation");
    try {
      const prior = db.prepare("SELECT payload_hash,result FROM mobile_operations WHERE user_id=? AND id=?").get(userId, id) as { payload_hash: string; result: string } | undefined;
      if (prior && prior.payload_hash !== hash) throw new MobileError(409, "OPERATION_REUSED", "Operation ID belongs to a different request");
      const result = prior ? JSON.parse(prior.result) as T : run();
      if (!prior) db.prepare("INSERT INTO mobile_operations VALUES(?,?,?,?)").run(userId, id, hash, JSON.stringify(result));
      db.exec("RELEASE mobile_mutation");
      return result;
    } catch (error) { db.exec("ROLLBACK TO mobile_mutation; RELEASE mobile_mutation"); throw error; }
  }
  function mutateCollection(userId: number, id: number | null, body: CollectionMutation) {
    if (!body || !Number.isSafeInteger(body.baseRevision) || body.baseRevision < 0 ||
      !["create", "rename", "delete", "add", "remove", "reorder"].includes(body.action) ||
      (body.trackIds !== undefined && (!Array.isArray(body.trackIds) || body.trackIds.length > 100_000 || body.trackIds.some((id) => typeof id !== "string"))) ||
      (["create", "rename"].includes(body.action) && (typeof body.name !== "string" || !body.name.trim() || body.name.length > 200))) {
      throw new MobileError(400, "INVALID_REQUEST", "Invalid collection mutation");
    }
    return operation(userId, body.operationId, { kind: "collection", id, body }, () => {
      if (body.action === "create") {
        if (id !== null || body.baseRevision !== 0 || typeof body.clientCollectionId !== "string" || !body.clientCollectionId || body.clientCollectionId.length > 200) throw new MobileError(400, "INVALID_REQUEST", "Client collection ID required");
        const created = collections.createCollection(userId, body.name!, [...new Set(body.trackIds ?? [])].map(resolveTrack));
        return { collection: collection(userId, created.id), clientCollectionId: body.clientCollectionId, deleted: false };
      }
      if (id === null) throw new MobileError(400, "INVALID_REQUEST", "Collection ID required");
      const current = collection(userId, id);
      if (current.systemKey) throw new MobileError(403, "SYSTEM_COLLECTION", "Use favorite operations for Favorites");
      const ids = [...new Set(body.trackIds ?? [])];
      const independentAdd = body.baseRevision < current.revision && body.action === "add" && ids.length > 0 && ids.every((id) => !current.tracks.some((track) => track.trackId === id));
      if (body.baseRevision !== current.revision && !independentAdd) throw new MobileError(409, "REVISION_CONFLICT", "Collection changed", { currentRevision: current.revision, collection: current });
      switch (body.action) {
        case "rename": collections.updateCollection(userId, id, body.name!); break;
        case "delete": collections.removeCollection(userId, id); break;
        case "add": collections.addTracksToCollection(userId, id, ids.map(resolveTrack), current.tracks.length); break;
        case "remove":
          for (const trackId of ids) collections.removeTrackFromCollection(userId, id, mobile.resolve("track", trackId));
          break;
        case "reorder": {
          if (ids.length !== current.tracks.length || ids.some((id) => !current.tracks.some((track) => track.trackId === id))) throw new MobileError(400, "INVALID_REQUEST", "Reorder must contain every entry exactly once");
          // Legacy insertion deduplicates by path, so prepending the complete permutation replaces the order.
          collections.addTracksToCollection(userId, id, ids.map(resolveTrack), 0);
          break;
        }
      }
      return { collection: body.action === "delete" ? null : collection(userId, id),
        revision: version(userId, id)!.revision, deleted: body.action === "delete" };
    });
  }
  function favorites(userId: number) {
    const paths = collections.getFavoriteTrackPaths(userId);
    const id = summaries(userId).find((value) => value.systemKey === "favorites")!.id;
    return { revision: version(userId, id)!.revision, trackIds: paths.map((path) => mobile.identity("track", path)) };
  }
  function favorite(userId: number, trackId: string, body: { operationId: string; baseRevision: number; favorite: boolean }) {
    if (!body || typeof body.favorite !== "boolean" || !Number.isSafeInteger(body.baseRevision) || body.baseRevision < 0) throw new MobileError(400, "INVALID_REQUEST", "Favorite state and revision required");
    return operation(userId, body.operationId, { kind: "favorite", trackId, body }, () => {
      const current = favorites(userId);
      if (current.revision !== body.baseRevision) throw new MobileError(409, "REVISION_CONFLICT", "Favorites changed", { currentRevision: current.revision, favorite: current.trackIds.includes(trackId), trackIds: current.trackIds });
      if (body.favorite) collections.addFavorite(userId, resolveTrack(trackId));
      else collections.removeFavorite(userId, mobile.resolve("track", trackId));
      return favorites(userId);
    });
  }
  function history(userId: number, events: { eventId: string; trackId: string; eventTime: string }[]) {
    if (!Array.isArray(events) || events.length > 200 || events.some((event) => !event || typeof event.eventId !== "string" || !event.eventId || event.eventId.length > 200 || typeof event.trackId !== "string" || typeof event.eventTime !== "string" || !Number.isFinite(Date.parse(event.eventTime)))) throw new MobileError(400, "INVALID_REQUEST", "Invalid history batch");
    return { acknowledgements: events.map((event) => operation(userId, event.eventId, { kind: "history", event }, () => {
      const track = resolveTrack(event.trackId);
      const received = new Date().toISOString();
      db.prepare("INSERT INTO mobile_history_events VALUES(?,?,?,?,?)").run(userId, event.eventId, event.trackId, event.eventTime, received);
      recent.addHistoryEntry(userId, track, undefined, event.eventTime);
      return { eventId: event.eventId, receivedAt: received };
    })) };
  }
  function changes(userId: number, cursor: string = "0") {
    if (!/^\d+$/.test(cursor) || !Number.isSafeInteger(Number(cursor))) throw new MobileError(400, "INVALID_CURSOR", "Invalid changes cursor");
    const entries = db.prepare("SELECT sequence,kind,entity_id AS entityId,revision,deleted FROM mobile_changes WHERE user_id IN (0,?) AND sequence>? ORDER BY sequence LIMIT 200").all(userId, Number(cursor)) as unknown as { sequence: number; kind: string; entityId: string; revision: number; deleted: number }[];
    return { changes: entries, cursor: String(entries.at(-1)?.sequence ?? cursor), hasMore: entries.length === 200 };
  }
  return { collection, summaries, mutateCollection, favorites, favorite, history, changes };
}
