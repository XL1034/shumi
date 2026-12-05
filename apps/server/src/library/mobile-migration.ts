import { chmod, mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

// Bump when a future mobile schema upgrade requires another recovery snapshot.
const MOBILE_SCHEMA_VERSION = 1;
const VERSION_KEY = "mobile_schema_version";

/** Snapshot the complete database before changing an existing installation's schema. */
export async function backupBeforeMobileMigration(db: DatabaseSync, dataDirectory: string): Promise<string | null> {
  const hasState = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='app_state'").get();
  const saved = hasState ? db.prepare("SELECT value FROM app_state WHERE key=?").get(VERSION_KEY) as { value: string } | undefined : undefined;
  const version = Number(saved?.value ?? 0);
  if (!Number.isInteger(version) || version > MOBILE_SCHEMA_VERSION) throw new Error("Database uses a newer mobile schema; restore a compatible backup before downgrading");
  if (version === MOBILE_SCHEMA_VERSION || !db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' LIMIT 1").get()) return null;
  const directory = join(dataDirectory, "backups");
  await mkdir(directory, { recursive: true, mode: 0o700 });
  await chmod(directory, 0o700);
  const path = join(directory, `library-before-mobile-v${MOBILE_SCHEMA_VERSION}-${Date.now()}-${randomUUID()}.sqlite`);
  try {
    // SQLite copies a consistent view, including committed WAL data; copying only the main file does not.
    db.prepare("VACUUM INTO ?").run(path);
    await chmod(path, 0o600);
    return path;
  } catch (error) {
    await rm(path, { force: true });
    throw new Error("Cannot create the database recovery snapshot; migration was not started", { cause: error });
  }
}

/** Call inside the schema transaction, after all its migrations have succeeded. */
export function recordMobileSchemaVersion(db: DatabaseSync): void {
  db.prepare("INSERT INTO app_state(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(VERSION_KEY, String(MOBILE_SCHEMA_VERSION));
}
