import { createSummaryPages } from "./summary-pages.js";
import { createPlaybackUploads, validPlayback } from "./playback-uploads.js";
import { randomUUID, createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { FolderTrack } from "@shumi/shared";

export class MobileError extends Error {
  constructor(public statusCode: number, public code: string, message: string, public details?: Record<string, unknown>) { super(message); }
}
export interface MobileTrack {
  trackId: string;
  title: string;
  artist: string | null;
  album: string | null;
  name: string;
  path: string;
  durationLabel: string | null;
  supported: boolean;
}
export interface SnapshotEntry extends MobileTrack { entryId: string; order: number }
export interface PlaybackState {
  queue: { entryId: string; trackId: string }[];
  currentEntryId: string | null;
  positionMs: number;
  repeat: "off" | "all" | "one";
  shuffle: boolean;
}
const emptyPlayback: PlaybackState = { queue: [], currentEntryId: null, positionMs: 0, repeat: "off", shuffle: false };

export function createMobileRepository(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS mobile_identities (id TEXT PRIMARY KEY, kind TEXT NOT NULL, path TEXT NOT NULL, UNIQUE(kind,path));
    CREATE TABLE IF NOT EXISTS mobile_snapshots (id TEXT PRIMARY KEY, user_id INTEGER NOT NULL, count INTEGER NOT NULL, created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS mobile_expired_snapshots (id TEXT PRIMARY KEY, user_id INTEGER NOT NULL, expired_at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS mobile_snapshot_owner ON mobile_snapshots(user_id,created_at);
    CREATE TABLE IF NOT EXISTS mobile_context_bindings (snapshot_id TEXT PRIMARY KEY, binding TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS mobile_entries (snapshot_id TEXT NOT NULL, position INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY(snapshot_id,position));
    CREATE TABLE IF NOT EXISTS mobile_devices (user_id INTEGER NOT NULL, id TEXT NOT NULL, name TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 0, state TEXT NOT NULL, PRIMARY KEY(user_id,id));
    CREATE TABLE IF NOT EXISTS mobile_web_revisions (user_id INTEGER PRIMARY KEY, revision INTEGER NOT NULL);
    INSERT OR IGNORE INTO mobile_web_revisions SELECT user_id,1 FROM user_playback_sessions;
    CREATE TRIGGER IF NOT EXISTS mobile_web_created AFTER INSERT ON user_playback_sessions BEGIN
      INSERT INTO mobile_web_revisions VALUES(NEW.user_id,1) ON CONFLICT(user_id) DO UPDATE SET revision=revision+1;
    END;
    CREATE TRIGGER IF NOT EXISTS mobile_web_updated AFTER UPDATE ON user_playback_sessions BEGIN
      INSERT INTO mobile_web_revisions VALUES(NEW.user_id,1) ON CONFLICT(user_id) DO UPDATE SET revision=revision+1;
    END;
    CREATE TABLE IF NOT EXISTS mobile_operations (user_id INTEGER NOT NULL, id TEXT NOT NULL, payload_hash TEXT NOT NULL, result TEXT NOT NULL, PRIMARY KEY(user_id,id));
    CREATE TABLE IF NOT EXISTS mobile_manifests (id TEXT PRIMARY KEY, user_id INTEGER NOT NULL, snapshot_id TEXT NOT NULL, status TEXT NOT NULL, error TEXT, unique_bytes INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS mobile_manifest_entries (manifest_id TEXT NOT NULL, position INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY(manifest_id,position));
  `);
  db.prepare("UPDATE mobile_manifests SET status='failed',error='SERVER_RESTARTED' WHERE status='building'").run();
  const existingInstance = db.prepare("SELECT value FROM app_state WHERE key = 'server_instance_id'").get() as { value: string } | undefined;
  const serverInstanceId = existingInstance?.value ?? randomUUID();
  if (!existingInstance) db.prepare("INSERT INTO app_state(key,value) VALUES ('server_instance_id',?)").run(serverInstanceId);

  function transaction<T>(fn: () => T): T {
    db.exec("BEGIN IMMEDIATE");
    try { const result = fn(); db.exec("COMMIT"); return result; }
    catch (error) { db.exec("ROLLBACK"); throw error; }
  }
  function identity(kind: "track" | "folder", path: string): string {
    const row = db.prepare("SELECT id FROM mobile_identities WHERE kind=? AND path=?").get(kind, path) as { id: string } | undefined;
    if (row) return row.id;
    const id = `${kind[0]}_${randomUUID()}`;
    db.prepare("INSERT INTO mobile_identities(id,kind,path) VALUES (?,?,?)").run(id, kind, path);
    return id;
  }
  function resolve(kind: "track" | "folder", id: string): string {
    const row = db.prepare("SELECT path FROM mobile_identities WHERE kind=? AND id=?").get(kind, id) as { path: string } | undefined;
    if (!row) throw new MobileError(404, "NOT_FOUND", "Resource not found");
    return row.path;
  }
  function track(track: FolderTrack): MobileTrack {
    return { trackId: identity("track", track.path), title: track.title || track.name,
      name: track.name, path: track.path, artist: track.artist, album: track.album, durationLabel: track.durationLabel,
      supported: track.startOffsetSeconds == null && track.endOffsetSeconds == null && !track.path.includes(".cue/") };
  }
  function snapshot(userId: number, tracks: FolderTrack[], options: { binding?: string; sortByName?: boolean } = {}) {
    if (tracks.length > 100_000) throw new MobileError(413, "CONTEXT_TOO_LARGE", "Context exceeds 100000 entries");
    return transaction(() => {
      db.prepare("DELETE FROM mobile_expired_snapshots WHERE expired_at < ?").run(Date.now() - 30 * 86400_000);
      const expired = db.prepare("SELECT id,user_id FROM mobile_snapshots WHERE created_at < ? AND id NOT IN (SELECT snapshot_id FROM mobile_manifests WHERE status='building')").all(Date.now() - 7 * 86400_000) as { id: string; user_id: number }[];
      const retained = db.prepare("SELECT id,user_id FROM mobile_snapshots WHERE user_id=? AND id NOT IN (SELECT snapshot_id FROM mobile_manifests WHERE status='building') ORDER BY created_at DESC,rowid DESC LIMIT -1 OFFSET 99").all(userId) as { id: string; user_id: number }[];
      for (const { id, user_id } of [...expired, ...retained]) {
        db.prepare("INSERT OR IGNORE INTO mobile_expired_snapshots VALUES (?,?,?)").run(id, user_id, Date.now());
        db.prepare("DELETE FROM mobile_manifest_entries WHERE manifest_id IN (SELECT id FROM mobile_manifests WHERE snapshot_id=?)").run(id);
        db.prepare("DELETE FROM mobile_manifests WHERE snapshot_id=?").run(id);
        db.prepare("DELETE FROM mobile_entries WHERE snapshot_id=?").run(id);
        db.prepare("DELETE FROM mobile_context_bindings WHERE snapshot_id=?").run(id);
        db.prepare("DELETE FROM mobile_snapshots WHERE id=?").run(id);
      }
      const id = randomUUID();
      db.prepare("INSERT INTO mobile_snapshots VALUES (?,?,?,?)").run(id, userId, tracks.length, Date.now());
      if (options.binding !== undefined) db.prepare("INSERT INTO mobile_context_bindings VALUES (?,?)").run(id, options.binding);
      const entries = tracks.map(track);
      if (options.sortByName) entries.sort((a, b) => a.name.localeCompare(b.name, "en") || a.trackId.localeCompare(b.trackId, "en"));
      const insert = db.prepare("INSERT INTO mobile_entries VALUES (?,?,?)");
      entries.forEach((item, order) => insert.run(id, order, JSON.stringify({ ...item, entryId: randomUUID(), order })));
      return page(userId, id);
    });
  }
  function page(userId: number, id: string, cursor?: string, limit = 100) {
    const row = db.prepare("SELECT count,created_at FROM mobile_snapshots WHERE id=? AND user_id=?").get(id, userId) as { count: number; created_at: number } | undefined;
    if (!row) {
      if (db.prepare("SELECT 1 FROM mobile_expired_snapshots WHERE id=? AND user_id=?").get(id, userId))
        throw new MobileError(410, "SNAPSHOT_EXPIRED", "Create a new context snapshot");
      throw new MobileError(404, "NOT_FOUND", "Snapshot not found");
    }
    if (Date.now() - row.created_at > 7 * 86400_000) throw new MobileError(410, "SNAPSHOT_EXPIRED", "Create a new context snapshot");
    let offset = 0;
    if (cursor) {
      const decoded = Buffer.from(cursor, "base64url").toString();
      const [snapshotId, rawOffset] = decoded.split(":");
      offset = Number(rawOffset);
      if (snapshotId !== id || !/^\d+$/.test(rawOffset ?? "") || !Number.isSafeInteger(offset) || offset < 0 || offset > row.count)
        throw new MobileError(400, "INVALID_CURSOR", "Cursor does not belong to this snapshot");
    }
    if (!Number.isInteger(limit) || limit < 1 || limit > 200) throw new MobileError(400, "INVALID_REQUEST", "Page size must be 1–200");
    const entries = db.prepare("SELECT data FROM mobile_entries WHERE snapshot_id=? AND position>=? ORDER BY position LIMIT ?").all(id, offset, limit)
      .map((entry) => JSON.parse(entry.data as string) as SnapshotEntry);
    const next = offset + entries.length;
    return { snapshotId: id, revision: id, entryCount: row.count, entries,
      nextCursor: next < row.count ? Buffer.from(`${id}:${next}`).toString("base64url") : null };
  }
  function registerDevice(userId: number, id: string, name: string) {
    db.prepare("INSERT INTO mobile_devices(user_id,id,name,state) VALUES (?,?,?,?) ON CONFLICT(user_id,id) DO UPDATE SET name=excluded.name")
      .run(userId, id, name, JSON.stringify(emptyPlayback));
    return playback(userId, id);
  }
  function playback(userId: number, id: string) {
    const row = db.prepare("SELECT revision,state,name FROM mobile_devices WHERE user_id=? AND id=?").get(userId, id) as { revision: number; state: string; name: string } | undefined;
    if (!row) throw new MobileError(404, "NOT_FOUND", "Device not found");
    return { deviceId: id, name: row.name, revision: row.revision, state: JSON.parse(row.state) as PlaybackState };
  }
  function savePlayback(userId: number, id: string, operationId: string, baseRevision: number, state: PlaybackState, payload: unknown = { id, baseRevision, state }) {
    const payloadHash = createHash("sha256").update(JSON.stringify(payload)).digest("hex");
    return transaction(() => {
      const prior = db.prepare("SELECT payload_hash,result FROM mobile_operations WHERE user_id=? AND id=?").get(userId, operationId) as { payload_hash: string; result: string } | undefined;
      if (prior) {
        if (prior.payload_hash !== payloadHash) throw new MobileError(409, "OPERATION_REUSED", "Operation ID already has another payload");
        return JSON.parse(prior.result) as { revision: number };
      }
      const current = playback(userId, id);
      if (current.revision !== baseRevision) throw new MobileError(409, "REVISION_CONFLICT", "Device playback changed; reload before replacing", { currentRevision: current.revision });
      if (!validPlayback(state)) throw new MobileError(400, "INVALID_REQUEST", "Invalid playback state");
      const result = { revision: baseRevision + 1 };
      db.prepare("UPDATE mobile_devices SET state=?,revision=? WHERE user_id=? AND id=?").run(JSON.stringify(state), result.revision, userId, id);
      db.prepare("INSERT INTO mobile_operations VALUES (?,?,?,?)").run(userId, operationId, payloadHash, JSON.stringify(result));
      return result;
    });
  }
  return { summaries: createSummaryPages(db), ...createPlaybackUploads(db, { playback, savePlayback, resolve }), serverInstanceId,
    patchPlayback(userId: number, id: string, operationId: string, baseRevision: number, patch: Omit<PlaybackState, "queue">) {
      return savePlayback(userId, id, operationId, baseRevision, { ...playback(userId, id).state, ...patch }, { id, baseRevision, patch });
    },
    webRevision(userId: number) { return (db.prepare("SELECT revision FROM mobile_web_revisions WHERE user_id=?").get(userId) as { revision: number } | undefined)?.revision ?? 0; },
    identity, resolve, track, snapshot, page, registerDevice, playback, savePlayback,
    contextPage(userId: number, binding: string, cursor: string, limit: number) {
      const decoded = Buffer.from(cursor, "base64url").toString();
      if (!/^[a-f0-9-]{36}:\d+$/.test(decoded)) throw new MobileError(400, "INVALID_CURSOR", "Invalid context cursor");
      const id = decoded.split(":")[0]!;
      const result = page(userId, id, cursor, limit);
      const source = db.prepare("SELECT binding FROM mobile_context_bindings WHERE snapshot_id=?").get(id) as { binding: string } | undefined;
      if (source?.binding !== binding) throw new MobileError(400, "INVALID_CURSOR", "Cursor belongs to another context or filter");
      return result;
    },
    createManifest(userId: number, snapshotId: string) {
      page(userId, snapshotId);
      const existing = db.prepare("SELECT id FROM mobile_manifests WHERE user_id=? AND snapshot_id=? AND status IN ('building','ready')").get(userId, snapshotId) as { id: string } | undefined;
      if (existing) return { id: existing.id, created: false };
      const id = randomUUID();
      db.prepare("INSERT INTO mobile_manifests(id,user_id,snapshot_id,status) VALUES (?,?,?,'building')").run(id, userId, snapshotId);
      return { id, created: true };
    },
    manifestEntry(id: string, order: number, data: unknown) { db.prepare("INSERT INTO mobile_manifest_entries VALUES (?,?,?)").run(id, order, JSON.stringify(data)); },
    finishManifest(id: string, uniqueBytes: number, error: string | null = null) { db.prepare("UPDATE mobile_manifests SET status=?,unique_bytes=?,error=? WHERE id=?").run(error ? "failed" : "ready", uniqueBytes, error, id); },
    manifest(userId: number, id: string, cursor?: string) {
      const row = db.prepare("SELECT snapshot_id,status,error,unique_bytes FROM mobile_manifests WHERE user_id=? AND id=?").get(userId, id) as { snapshot_id: string; status: string; error: string | null; unique_bytes: number } | undefined;
      if (!row) throw new MobileError(404, "NOT_FOUND", "Manifest not found");
      const context = page(userId, row.snapshot_id, cursor);
      const offset = context.entries[0]?.order ?? 0;
      const entries = row.status === "ready" ? db.prepare("SELECT data FROM mobile_manifest_entries WHERE manifest_id=? AND position>=? ORDER BY position LIMIT 100").all(id, offset).map((entry) => JSON.parse(entry.data as string)) : [];
      return { manifestId: id, snapshotId: row.snapshot_id, contextRevision: row.snapshot_id, status: row.status, error: row.error,
        entryCount: context.entryCount, uniqueBytes: row.unique_bytes, entries, nextCursor: row.status === "ready" ? context.nextCursor : null };
    },
    deviceSummaries(userId: number) {
      const devices = db.prepare("SELECT id AS deviceId,name,revision,json_array_length(state,'$.queue') AS entryCount FROM mobile_devices WHERE user_id=? ORDER BY id").all(userId) as { deviceId: string; name: string; revision: number; entryCount: number }[];
      const web = db.prepare("SELECT json_array_length(value,'$.queue') AS entryCount FROM user_playback_sessions WHERE user_id=?").get(userId) as { entryCount: number } | undefined;
      const revision = (db.prepare("SELECT revision FROM mobile_web_revisions WHERE user_id=?").get(userId) as { revision: number } | undefined)?.revision ?? 0;
      return [...devices, { deviceId: "web", name: "Web", revision, entryCount: web?.entryCount ?? 0 }];
    },
    devices(userId: number) {
      return (db.prepare("SELECT id FROM mobile_devices WHERE user_id=? ORDER BY id").all(userId) as { id: string }[]).map(({ id }) => playback(userId, id));
    } };
}
