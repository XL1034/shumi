import { createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { MobileError } from "./repository.js";

export interface AccessRevocation {
  serverInstanceId: string; userId: number; scope: "session" | "device" | "account" | "tracks";
  deviceId?: string; trackIds?: string[]; revision: number; revokedAt: string; reason: string;
}
const hash = (token: string) => createHash("sha256").update(token).digest("hex");
export function createMobileAccess(db: DatabaseSync, serverInstanceId: string) {
  db.exec(`CREATE TABLE IF NOT EXISTS mobile_access_revocations (
    revision INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, scope TEXT NOT NULL, data TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS mobile_access_owner ON mobile_access_revocations(user_id,revision);
    CREATE TABLE IF NOT EXISTS revoked_session_tombstones (token_hash TEXT PRIMARY KEY, data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS mobile_session_devices (token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL, device_id TEXT NOT NULL);`);
  function all(userId: number): AccessRevocation[] {
    return db.prepare("SELECT data FROM mobile_access_revocations WHERE user_id=? ORDER BY revision").all(userId).map(row => JSON.parse(row.data as string) as AccessRevocation);
  }
  function revoked(token: string): AccessRevocation | undefined {
    const row = db.prepare("SELECT data FROM revoked_session_tombstones WHERE token_hash=?").get(hash(token));
    return row ? JSON.parse(row.data as string) as AccessRevocation : undefined;
  }
  function deny(value: AccessRevocation): never { throw new MobileError(403, "ACCESS_REVOKED", "Access explicitly revoked", value as unknown as Record<string, unknown>); }
  function assertAccess(userId: number, deviceId?: string, trackId?: string) {
    const match = all(userId).reverse().find(value => value.scope === "account" || (value.scope === "device" && value.deviceId === deviceId) || (value.scope === "tracks" && trackId !== undefined && value.trackIds?.includes(trackId)));
    if (match) deny(match);
  }
  function revoke(userId: number, scope: AccessRevocation["scope"], reason: string, options: { token?: string; deviceId?: string; trackIds?: string[] } = {}) {
    if (!Number.isSafeInteger(userId) || userId <= 0 || !["session", "device", "account", "tracks"].includes(scope) || typeof reason !== "string" || !reason.trim() || reason.length > 300
      || (scope === "session" && !options.token) || (scope === "device" && (typeof options.deviceId !== "string" || !options.deviceId || options.deviceId.length > 200))
      || (scope === "tracks" && (!Array.isArray(options.trackIds) || !options.trackIds.length || options.trackIds.length > 1000 || options.trackIds.some(id => typeof id !== "string" || !id || id.length > 200))))
      throw new MobileError(400, "INVALID_REQUEST", "Revocation scope and identifiers required");
    db.exec("SAVEPOINT mobile_revoke");
    try {
      const result = db.prepare("INSERT INTO mobile_access_revocations(user_id,scope,data) VALUES(?,?,'{}')").run(userId, scope);
      const value: AccessRevocation = { serverInstanceId, userId, scope, revision: Number(result.lastInsertRowid), revokedAt: new Date().toISOString(), reason,
        ...(scope === "device" ? { deviceId: options.deviceId! } : {}), ...(scope === "tracks" ? { trackIds: [...new Set(options.trackIds!)] } : {}) };
      const data = JSON.stringify(value);
      db.prepare("UPDATE mobile_access_revocations SET data=? WHERE revision=?").run(data, value.revision);
      if (scope !== "session") db.prepare("INSERT INTO mobile_changes(user_id,kind,entity_id,revision,deleted) VALUES(?,'access',?,?,1)").run(userId, String(value.revision), value.revision);
      const sessions = db.prepare("SELECT session_id FROM auth_sessions WHERE user_id=?").all(userId) as { session_id: string }[];
      for (const { session_id: token } of sessions) {
        const binding = db.prepare("SELECT device_id FROM mobile_session_devices WHERE token_hash=?").get(hash(token));
        if (scope === "account" || (scope === "session" && token === options.token) || (scope === "device" && binding?.device_id === options.deviceId)) {
          db.prepare("INSERT OR REPLACE INTO revoked_session_tombstones VALUES(?,?)").run(hash(token), data);
          db.prepare("DELETE FROM auth_sessions WHERE session_id=?").run(token);
        }
      }
      // Previously ended credentials must also learn a later account/device revocation.
      if (scope === "account" || scope === "device") {
        const prior = db.prepare("SELECT token_hash,data FROM revoked_session_tombstones").all();
        for (const row of prior) {
          const old = JSON.parse(row.data as string) as AccessRevocation;
          const binding = db.prepare("SELECT device_id FROM mobile_session_devices WHERE token_hash=?").get(row.token_hash!);
          if (old.userId === userId && (scope === "account" || (old.scope !== "account" && binding?.device_id === options.deviceId)))
            db.prepare("UPDATE revoked_session_tombstones SET data=? WHERE token_hash=?").run(data, row.token_hash!);
        }
      }
      db.exec("RELEASE mobile_revoke"); return value;
    } catch (error) { db.exec("ROLLBACK TO mobile_revoke; RELEASE mobile_revoke"); throw error; }
  }
  function revokeSession(token: string, reason: string) {
    const session = db.prepare("SELECT user_id FROM auth_sessions WHERE session_id=?").get(token);
    if (session) return revoke(session.user_id as number, "session", reason, { token });
    return revoked(token);
  }
  return { all, revoked, revoke, revokeSession, assertAccess,
    revokeUserSessions(userId: number, reason: string) {
      db.exec("SAVEPOINT mobile_revoke_sessions");
      try {
        for (const row of db.prepare("SELECT session_id FROM auth_sessions WHERE user_id=?").all(userId)) revokeSession(row.session_id as string, reason);
        db.exec("RELEASE mobile_revoke_sessions");
      } catch (error) { db.exec("ROLLBACK TO mobile_revoke_sessions; RELEASE mobile_revoke_sessions"); throw error; }
    },
    bind(token: string, userId: number, deviceId: string) {
      assertAccess(userId, deviceId);
      const key = hash(token);
      const existing = db.prepare("SELECT device_id FROM mobile_session_devices WHERE token_hash=?").get(key);
      if (existing && existing.device_id !== deviceId) throw new MobileError(409, "DEVICE_BINDING_CONFLICT", "Session already belongs to another device");
      db.prepare("INSERT OR IGNORE INTO mobile_session_devices VALUES(?,?,?)").run(key, userId, deviceId);
    },
    assertSession(token: string, userId: number) {
      const value = revoked(token); if (value) deny(value);
      const binding = db.prepare("SELECT device_id FROM mobile_session_devices WHERE token_hash=?").get(hash(token));
      assertAccess(userId, binding?.device_id as string | undefined);
    },
  };
}
