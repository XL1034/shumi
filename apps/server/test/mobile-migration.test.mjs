import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { initializeDatabase } from '../dist/library/db.js';
import { createUserRepository } from '../dist/library/user-repository.js';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { backupBeforeMobileMigration, recordMobileSchemaVersion } from '../dist/library/mobile-migration.js';

// Exercise SQLite/WAL recovery, not a mock of the backup SQL.
test('mobile upgrade snapshot restores committed WAL data and is skipped after a successful upgrade', async t => {
  const directory = await mkdtemp('/tmp/shumi-migration-');
  const db = new DatabaseSync(`${directory}/library.sqlite`);
  t.after(async () => { db.close(); await rm(directory, { recursive: true, force: true }); });
  db.exec("PRAGMA journal_mode=WAL; PRAGMA wal_autocheckpoint=0; CREATE TABLE app_state(key TEXT PRIMARY KEY,value TEXT); INSERT INTO app_state VALUES('queue','original');");
  const backup = await backupBeforeMobileMigration(db, directory);
  assert.ok(backup);
  assert.equal((await stat(backup)).mode & 0o777, 0o600);
  assert.equal((await stat(`${directory}/backups`)).mode & 0o777, 0o700);
  db.exec("BEGIN; CREATE TABLE mobile_fixture(id TEXT); UPDATE app_state SET value='changed' WHERE key='queue';");
  recordMobileSchemaVersion(db); db.exec('COMMIT');
  assert.equal(await backupBeforeMobileMigration(db, directory), null);
  const restored = new DatabaseSync(backup, { readOnly: true });
  try {
    assert.equal(restored.prepare("SELECT value FROM app_state WHERE key='queue'").get().value, 'original');
    assert.equal(restored.prepare("SELECT name FROM sqlite_master WHERE name='mobile_fixture'").get(), undefined);
    assert.equal(restored.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
  } finally { restored.close(); }
});

test('failed schema transaction leaves upgrade pending and newer schemas refuse downgrade', async t => {
  const directory = await mkdtemp('/tmp/shumi-migration-');
  const db = new DatabaseSync(`${directory}/library.sqlite`);
  t.after(async () => { db.close(); await rm(directory, { recursive: true, force: true }); });
  assert.equal(await backupBeforeMobileMigration(db, directory), null);
  db.exec('CREATE TABLE app_state(key TEXT PRIMARY KEY,value TEXT); BEGIN;');
  recordMobileSchemaVersion(db); db.exec('ROLLBACK');
  assert.ok(await backupBeforeMobileMigration(db, directory));
  db.exec("INSERT INTO app_state VALUES('mobile_schema_version','999')");
  await assert.rejects(backupBeforeMobileMigration(db, directory), /newer mobile schema/);
});

test('legacy schema initialization rolls back partial DDL after a migration failure', () => {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec('CREATE VIEW user_settings AS SELECT 1 AS user_id');
    assert.throws(() => initializeDatabase(db));
    assert.equal(db.prepare("SELECT name FROM sqlite_master WHERE name='app_state'").get(), undefined);
    assert.equal(db.prepare("SELECT type FROM sqlite_master WHERE name='user_settings'").get().type, 'view');
  } finally { db.close(); }
});

// Collection schema from c5e6f0e, before per-user ownership.
test('legacy migration preserves collection ids, favorites, ordered duplicates and rollback', () => {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(`CREATE TABLE IF NOT EXISTS collections (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      system_key TEXT UNIQUE,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS collection_tracks (
      collection_id INTEGER NOT NULL,
      position INTEGER NOT NULL,
      path TEXT NOT NULL,
      file_name TEXT NOT NULL,
      title TEXT NOT NULL,
      artist TEXT,
      album TEXT,
      genre TEXT,
      year INTEGER,
      duration_label TEXT,
      stream_path TEXT,
      artwork_path TEXT,
      start_offset_seconds REAL,
      end_offset_seconds REAL,
      PRIMARY KEY (collection_id, position),
      FOREIGN KEY (collection_id) REFERENCES collections(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_collection_tracks_collection_id ON collection_tracks(collection_id);
      INSERT INTO collections VALUES(3,'Favorites','favorites','t','t'),(9,'Mix',NULL,'t','t'),(13,'Empty',NULL,'t','t');
      INSERT INTO collection_tracks(collection_id,position,path,file_name,title) VALUES
        (3,0,'b','b','B'),(9,0,'a','a','A'),(9,1,'b','b','B'),(9,2,'a','a','A');
    `);
    const entries = () => db.prepare('SELECT * FROM collection_tracks ORDER BY collection_id,position').all();
    const before = entries();
    db.exec('CREATE VIEW user_settings AS SELECT 1 AS user_id');
    assert.throws(() => initializeDatabase(db));
    assert.deepEqual(entries(), before);
    db.exec('DROP VIEW user_settings');
    initializeDatabase(db);
    initializeDatabase(db);
    assert.deepEqual(entries(), before);
    assert.deepEqual(db.prepare('SELECT id FROM collections ORDER BY id').all().map(row => row.id), [3,9,13]);
    assert.equal(db.prepare("SELECT id FROM collections WHERE system_key='favorites' AND user_id IS NULL").get().id, 3);
    const users = createUserRepository(db);
    const owner = users.createUser('first', 'test-hash', 'salt', true);
    users.assignUnownedDataToUser(owner.id);
    initializeDatabase(db);
    assert.deepEqual(entries(), before);
    assert.equal(db.prepare('SELECT count(*) n FROM collections WHERE user_id=?').get(owner.id).n, 3);
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
    assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
  } finally { db.close(); }
});
