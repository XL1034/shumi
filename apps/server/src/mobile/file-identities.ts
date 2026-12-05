import type { BigIntStats } from "node:fs";
import { stat } from "node:fs/promises";
import { basename, dirname } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import type { PlaybackSessionState } from "@shumi/shared";
import type { createMobileRepository } from "./repository.js";

/** Only a unique file-system identity and a missing old path prove a move. */
export function createFileIdentities(db: DatabaseSync, mobile: ReturnType<typeof createMobileRepository>) {
  db.exec(`CREATE TABLE IF NOT EXISTS mobile_file_identities (
    id TEXT PRIMARY KEY, signature TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS mobile_file_signature ON mobile_file_identities(signature);`);
  return async function rememberFile(path: string, info: BigIntStats): Promise<boolean> {
    if (info.ino <= 0n || info.birthtimeNs <= 0n) {
      // The change-feed trigger still needs a path identity on filesystems without a move signature.
      mobile.identity("track", path);
      return false;
    }
    const signature = [info.dev, info.ino, info.birthtimeNs].join(":");
    const candidates = db.prepare(`SELECT i.id,i.path FROM mobile_file_identities f
      JOIN mobile_identities i ON i.id=f.id WHERE f.signature=?`).all(signature) as { id: string; path: string }[];
    const existing = db.prepare("SELECT id FROM mobile_identities WHERE kind='track' AND path=?").get(path);
    let moved = false;
    if (!existing && candidates.length === 1 && candidates[0]!.path !== path && info.nlink === 1n) {
      const prior = candidates[0]!;
      let missing = false;
      try { await stat(prior.path); } catch (error) { missing = (error as NodeJS.ErrnoException).code === "ENOENT"; }
      // Another scan may have registered the destination while stat was pending.
      if (missing && !db.prepare("SELECT 1 FROM mobile_identities WHERE kind='track' AND path=?").get(path)
        && db.prepare("SELECT 1 FROM mobile_identities WHERE id=? AND path=?").get(prior.id, prior.path)) {
        db.exec("SAVEPOINT mobile_file_move");
        try {
          db.prepare("UPDATE mobile_identities SET path=? WHERE id=?").run(path, prior.id);
          db.prepare("UPDATE tracks SET path=?,parent_path=?,file_name=? WHERE path=?").run(path, dirname(path), basename(path), prior.path);
          for (const table of ["collection_tracks", "play_history"]) {
            db.prepare(`UPDATE ${table} SET path=?,file_name=?,stream_path=CASE WHEN stream_path=? THEN ? ELSE stream_path END WHERE path=?`)
              .run(path, basename(path), prior.path, path, prior.path);
          }
          const sessions = db.prepare("SELECT user_id,value FROM user_playback_sessions").all() as { user_id: number; value: string }[];
          for (const session of sessions) {
            const value = JSON.parse(session.value) as PlaybackSessionState;
            let changed = false;
            for (const track of value.queue) {
              if (track.path !== prior.path) continue;
              track.path = path; track.name = basename(path);
              if (track.streamPath === prior.path) track.streamPath = path;
              changed = true;
            }
            if (changed) db.prepare("UPDATE user_playback_sessions SET value=?,updated_at=? WHERE user_id=?")
              .run(JSON.stringify(value), new Date().toISOString(), session.user_id);
          }
          db.prepare(`INSERT INTO mobile_changes(user_id,kind,entity_id,revision)
            SELECT 0,'metadata',?,COALESCE(MAX(sequence),0)+1 FROM mobile_changes`).run(prior.id);
          db.exec("RELEASE mobile_file_move"); moved = true;
        } catch (error) { db.exec("ROLLBACK TO mobile_file_move; RELEASE mobile_file_move"); throw error; }
      }
    }
    db.prepare("INSERT INTO mobile_file_identities VALUES(?,?) ON CONFLICT(id) DO UPDATE SET signature=excluded.signature")
      .run(mobile.identity("track", path), signature);
    return moved;
  };
}
