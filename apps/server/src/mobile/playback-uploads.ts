import { createHash, randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { MobileError, type PlaybackState } from "./repository.js";

export function validId(value: unknown): value is string { return typeof value === "string" && /^[a-zA-Z0-9_-]{1,100}$/.test(value); }
export function validPlayback(state: PlaybackState | undefined): boolean {
  if (!state || !Array.isArray(state.queue) || state.queue.length > 100_000 || !Number.isFinite(state.positionMs) || state.positionMs < 0 || !["off", "all", "one"].includes(state.repeat) || typeof state.shuffle !== "boolean") return false;
  const ids = new Set<string>();
  for (const entry of state.queue) {
    if (!entry || !validId(entry.entryId) || !validId(entry.trackId) || ids.has(entry.entryId)) return false;
    ids.add(entry.entryId);
  }
  return state.currentEntryId === null ? state.queue.length === 0 : ids.has(state.currentEntryId);
}
interface Upload {
  id: string; user_id: number; device_id: string; operation_id: string; base_revision: number;
  header: string; total_chunks: number; total_entries: number; expires_at: number; result: string | null;
}
export interface UploadRequest {
  deviceId: string; operationId: string; baseRevision: number;
  state: Omit<PlaybackState, "queue">; totalChunks: number; totalEntries: number;
}
export function createPlaybackUploads(db: DatabaseSync, repo: {
  playback(userId: number, id: string): unknown;
  resolve(kind: "track", id: string): string;
  savePlayback(userId: number, id: string, operationId: string, revision: number, state: PlaybackState): { revision: number };
}) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS mobile_playback_uploads (
      id TEXT PRIMARY KEY, user_id INTEGER NOT NULL, device_id TEXT NOT NULL,
      operation_id TEXT NOT NULL, base_revision INTEGER NOT NULL, header TEXT NOT NULL,
      total_chunks INTEGER NOT NULL, total_entries INTEGER NOT NULL, expires_at INTEGER NOT NULL, result TEXT,
      UNIQUE(user_id,operation_id));
    CREATE TABLE IF NOT EXISTS mobile_playback_chunks (
      upload_id TEXT NOT NULL, chunk_index INTEGER NOT NULL, payload_hash TEXT NOT NULL,
      data TEXT NOT NULL, entry_count INTEGER NOT NULL, PRIMARY KEY(upload_id,chunk_index));
  `);
  function sweep() {
    db.prepare("DELETE FROM mobile_playback_uploads WHERE expires_at<?").run(Date.now());
    db.exec("DELETE FROM mobile_playback_chunks WHERE upload_id NOT IN (SELECT id FROM mobile_playback_uploads)");
  }
  function owned(userId: number, id: string): Upload {
    sweep();
    const row = db.prepare("SELECT * FROM mobile_playback_uploads WHERE user_id=? AND id=?").get(userId, id) as unknown as Upload | undefined;
    if (!row) throw new MobileError(404, "UPLOAD_EXPIRED", "Upload missing or expired; restart staging");
    db.prepare("UPDATE mobile_playback_uploads SET expires_at=? WHERE id=?").run(Date.now() + 30 * 60_000, id);
    return row;
  }
  function beginUpload(userId: number, body: UploadRequest) {
    const state = body?.state;
    if (!body || !validId(body.deviceId) || body.deviceId === "web" || !validId(body.operationId) || !Number.isSafeInteger(body.baseRevision) || body.baseRevision < 0 ||
      !Number.isInteger(body.totalChunks) || body.totalChunks < 1 || body.totalChunks > 200 || !Number.isInteger(body.totalEntries) || body.totalEntries < 0 || body.totalEntries > 100_000 ||
      !state || !Number.isFinite(state.positionMs) || state.positionMs < 0 || !["off", "all", "one"].includes(state.repeat) || typeof state.shuffle !== "boolean" || !(state.currentEntryId === null || validId(state.currentEntryId))) throw new MobileError(400, "INVALID_REQUEST", "Invalid upload header or limits");
    repo.playback(userId, body.deviceId);
    sweep();
    const header = JSON.stringify({ currentEntryId: state.currentEntryId, positionMs: state.positionMs, repeat: state.repeat, shuffle: state.shuffle });
    const existing = db.prepare("SELECT * FROM mobile_playback_uploads WHERE user_id=? AND operation_id=?").get(userId, body.operationId) as unknown as Upload | undefined;
    if (existing) {
      if (existing.device_id !== body.deviceId || existing.base_revision !== body.baseRevision || existing.header !== header || existing.total_chunks !== body.totalChunks || existing.total_entries !== body.totalEntries) throw new MobileError(409, "OPERATION_REUSED", "Upload header differs");
      owned(userId, existing.id); return { uploadId: existing.id };
    }
    const count = db.prepare("SELECT COUNT(*) AS total,SUM(CASE WHEN user_id=? THEN 1 ELSE 0 END) AS own FROM mobile_playback_uploads WHERE result IS NULL").get(userId) as { total: number; own: number };
    if (count.total >= 20 || count.own >= 3) throw new MobileError(429, "RATE_LIMITED", "Too many unfinished uploads");
    const id = randomUUID();
    db.prepare("INSERT INTO mobile_playback_uploads VALUES(?,?,?,?,?,?,?,?,?,NULL)").run(id, userId, body.deviceId, body.operationId, body.baseRevision, header, body.totalChunks, body.totalEntries, Date.now() + 30 * 60_000);
    return { uploadId: id };
  }
  function putUploadChunk(userId: number, id: string, index: number, entries: PlaybackState["queue"]) {
    const row = owned(userId, id);
    if (!Number.isInteger(index) || index < 0 || index >= row.total_chunks || !Array.isArray(entries) || entries.some((e) => !e || !validId(e.entryId) || !validId(e.trackId))) throw new MobileError(400, "INVALID_REQUEST", "Invalid chunk");
    const normalized = entries.map((e) => ({ entryId: e.entryId, trackId: e.trackId }));
    const data = JSON.stringify(normalized);
    if (Buffer.byteLength(data) > 1024 * 1024) throw new MobileError(413, "LIMIT_EXCEEDED", "Chunk exceeds 1 MiB");
    const hash = createHash("sha256").update(data).digest("hex");
    const prior = db.prepare("SELECT payload_hash FROM mobile_playback_chunks WHERE upload_id=? AND chunk_index=?").get(id, index) as { payload_hash: string } | undefined;
    if (prior) {
      if (prior.payload_hash !== hash) throw new MobileError(409, "CHUNK_CONFLICT", "Chunk was already uploaded with different entries");
      return { ok: true };
    }
    const total = (db.prepare("SELECT COALESCE(SUM(entry_count),0) AS n FROM mobile_playback_chunks WHERE upload_id=?").get(id) as { n: number }).n;
    if (total + entries.length > row.total_entries) throw new MobileError(413, "LIMIT_EXCEEDED", "Upload exceeds declared queue size");
    db.prepare("INSERT INTO mobile_playback_chunks VALUES(?,?,?,?,?)").run(id, index, hash, data, normalized.length);
    return { ok: true };
  }
  function commitUpload(userId: number, id: string) {
    const row = owned(userId, id);
    if (row.result !== null) return JSON.parse(row.result) as { revision: number };
    const chunks = db.prepare("SELECT data FROM mobile_playback_chunks WHERE upload_id=? ORDER BY chunk_index").all(id) as { data: string }[];
    const queue = chunks.flatMap((chunk) => JSON.parse(chunk.data) as PlaybackState["queue"]);
    const header = JSON.parse(row.header) as Omit<PlaybackState, "queue">;
    const state = { queue, currentEntryId: header.currentEntryId, positionMs: header.positionMs, repeat: header.repeat, shuffle: header.shuffle };
    if (chunks.length !== row.total_chunks || queue.length !== row.total_entries) throw new MobileError(409, "UPLOAD_INCOMPLETE", "Not every chunk is present");
    if (!validPlayback(state)) throw new MobileError(400, "INVALID_REQUEST", "Queue entries or current entry are invalid");
    for (const entry of queue) repo.resolve("track", entry.trackId);
    // savePlayback performs CAS, mutation and permanent dedup in one transaction.
    const result = repo.savePlayback(userId, row.device_id, row.operation_id, row.base_revision, state);
    db.prepare("UPDATE mobile_playback_uploads SET result=? WHERE id=?").run(JSON.stringify(result), id);
    db.prepare("UPDATE mobile_playback_chunks SET data='[]' WHERE upload_id=?").run(id);
    return result;
  }
  return { beginUpload, putUploadChunk, commitUpload };
}
