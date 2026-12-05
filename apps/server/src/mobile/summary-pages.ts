import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { MobileError } from "./repository.js";

type Kind = "folders" | "collections" | "collectionEntries";
const TTL = 86400_000;
export function createSummaryPages(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS mobile_summary_snapshots(id TEXT PRIMARY KEY,user_id INTEGER NOT NULL,kind TEXT NOT NULL,ref TEXT NOT NULL,count INTEGER NOT NULL,created_at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS mobile_summary_owner ON mobile_summary_snapshots(user_id,created_at);
    CREATE TABLE IF NOT EXISTS mobile_summary_entries(snapshot_id TEXT NOT NULL,position INTEGER NOT NULL,data TEXT NOT NULL,PRIMARY KEY(snapshot_id,position));
    CREATE TABLE IF NOT EXISTS mobile_summary_metadata(snapshot_id TEXT PRIMARY KEY,data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS mobile_summary_expired(id TEXT PRIMARY KEY,user_id INTEGER NOT NULL,kind TEXT NOT NULL,ref TEXT NOT NULL,expired_at INTEGER NOT NULL);
  `);
  function page<T>(userId: number, kind: Kind, ref: string, cursor: string, limit: number) {
    if (!Number.isInteger(limit) || limit < 1 || limit > 200) throw new MobileError(400, "INVALID_REQUEST", "Page size must be 1–200");
    const match = /^([a-f0-9-]{36}):(\d+)$/.exec(Buffer.from(cursor, "base64url").toString());
    if (!match || !Number.isSafeInteger(Number(match[2]))) throw new MobileError(400, "INVALID_CURSOR", "Invalid summary cursor");
    const id = match[1]; const offset = Number(match[2]);
    const snapshot = db.prepare("SELECT count,created_at FROM mobile_summary_snapshots WHERE id=? AND user_id=? AND kind=? AND ref=?").get(id, userId, kind, ref) as { count: number; created_at: number } | undefined;
    if (!snapshot) {
      if (db.prepare("SELECT 1 FROM mobile_summary_expired WHERE id=? AND user_id=? AND kind=? AND ref=?").get(id, userId, kind, ref)) throw new MobileError(410, "SNAPSHOT_EXPIRED", "Reload the list");
      throw new MobileError(404, "NOT_FOUND", "Summary snapshot not found");
    }
    if (Date.now() - snapshot.created_at > TTL) throw new MobileError(410, "SNAPSHOT_EXPIRED", "Reload the list");
    if (offset > snapshot.count) throw new MobileError(400, "INVALID_CURSOR", "Cursor exceeds the list");
    const entries = db.prepare("SELECT data FROM mobile_summary_entries WHERE snapshot_id=? AND position>=? ORDER BY position LIMIT ?").all(id, offset, limit).map(row => JSON.parse(row.data as string) as T);
    const metadata = db.prepare("SELECT data FROM mobile_summary_metadata WHERE snapshot_id=?").get(id);
    const next = offset + entries.length;
    return { snapshotId: id, revision: id, entryCount: snapshot.count, entries, ...(metadata ? { metadata: JSON.parse(metadata.data as string) as Record<string, unknown> } : {}), nextCursor: next < snapshot.count ? Buffer.from(`${id}:${next}`).toString("base64url") : null };
  }
  function create<T>(userId: number, kind: Kind, ref: string, entries: T[], limit: number, metadata?: Record<string, unknown>) {
    if (entries.length > 100_000) throw new MobileError(413, "CONTEXT_TOO_LARGE", "List exceeds 100000 entries");
    db.exec("BEGIN IMMEDIATE");
    try {
      const now = Date.now();
      const old = db.prepare("SELECT id,user_id,kind,ref FROM mobile_summary_snapshots WHERE created_at<? OR id IN (SELECT id FROM mobile_summary_snapshots WHERE user_id=? ORDER BY created_at DESC,rowid DESC LIMIT -1 OFFSET 49)").all(now - TTL, userId);
      for (const row of old) {
        db.prepare("INSERT OR IGNORE INTO mobile_summary_expired VALUES(?,?,?,?,?)").run(row.id, row.user_id, row.kind, row.ref, now);
        db.prepare("DELETE FROM mobile_summary_entries WHERE snapshot_id=?").run(row.id);
        db.prepare("DELETE FROM mobile_summary_metadata WHERE snapshot_id=?").run(row.id);
        db.prepare("DELETE FROM mobile_summary_snapshots WHERE id=?").run(row.id);
      }
      db.prepare("DELETE FROM mobile_summary_expired WHERE expired_at<?").run(now - 30 * TTL);
      const id = randomUUID();
      db.prepare("INSERT INTO mobile_summary_snapshots VALUES(?,?,?,?,?,?)").run(id, userId, kind, ref, entries.length, now);
      if (metadata) db.prepare("INSERT INTO mobile_summary_metadata VALUES(?,?)").run(id, JSON.stringify(metadata));
      const insert = db.prepare("INSERT INTO mobile_summary_entries VALUES(?,?,?)");
      entries.forEach((entry, index) => insert.run(id, index, JSON.stringify(entry)));
      const result = page<T>(userId, kind, ref, Buffer.from(`${id}:0`).toString("base64url"), limit);
      db.exec("COMMIT"); return result;
    } catch (error) { db.exec("ROLLBACK"); throw error; }
  }
  return { create, page };
}
