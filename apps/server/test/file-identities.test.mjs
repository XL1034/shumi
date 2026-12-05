import assert from 'node:assert/strict';
import test from 'node:test';
import { createScanner } from "../dist/library/scanner.js";
import { getFolderTreeResponse } from "../dist/server/music-library.js";
import { DatabaseSync } from 'node:sqlite';
import { mkdtemp, writeFile, stat, mkdir, rename, link, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { initializeDatabase } from '../dist/library/db.js';
import { createMobileRepository } from '../dist/mobile/repository.js';
import { createMobileSyncRepository } from '../dist/mobile/sync.js';
import { createFileIdentities } from '../dist/mobile/file-identities.js';
import { createCollectionRepository } from '../dist/library/collection-repository.js';
import { createRecentRepository } from '../dist/library/recent-repository.js';
import { createTrackRepository } from '../dist/library/track-repository.js';
import { createUserRepository } from '../dist/library/user-repository.js';
import { createSettingsRepository } from '../dist/library/settings-repository.js';
import { createDefaultPlaybackSession } from '../dist/library/defaults.js';

async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), 'shumi-identities-'));
  const db = new DatabaseSync(':memory:'); initializeDatabase(db);
  t.after(async () => { db.close(); await rm(dir, { recursive: true, force: true }); });
  const tracks = createTrackRepository(db), collections = createCollectionRepository(db), recent = createRecentRepository(db);
  const mobile = createMobileRepository(db), sync = createMobileSyncRepository(db, collections, recent, tracks, mobile);
  const remember = createFileIdentities(db, mobile);
  const user = createUserRepository(db).createUser('test', 'hash', 'salt', false).id;
  const source = join(dir, 'old.mp3'); await writeFile(source, 'same audio');
  db.prepare('INSERT INTO tracks(path,parent_path,file_name,title,file_size,mtime_ms,indexed_at) VALUES(?,?,?,?,?,?,?)').run(source, dir, 'old.mp3', 'Title', 10, 1, 'now');
  await remember(source, await stat(source, { bigint: true }));
  return { dir, db, tracks, collections, recent, mobile, sync, remember, user, source };
}

test('confirmed rename preserves mobile ID, collection, history and duplicate web queue entries', async t => {
  const { dir, db, tracks, collections, recent, mobile, sync, remember, user, source } = await fixture(t);
  if ((await stat(source, { bigint: true })).birthtimeNs <= 0n) return t.skip("Filesystem does not report creation time; moves conservatively receive new IDs");
  const track = tracks.getTrackByPath(source), id = mobile.track(track).trackId;
  const collection = sync.mutateCollection(user, null, { action: 'create', clientCollectionId: 'local-keep', name: 'Keep', operationId: 'create', baseRevision: 0, trackIds: [id] }).collection;
  recent.addHistoryEntry(user, track, 'Test');
  const settings = createSettingsRepository(db);
  settings.savePlaybackSession(user, { ...createDefaultPlaybackSession(), queue: [track, track], currentIndex: 1, currentTime: 12 });
  const destination = join(dir, 'new.mp3'); await rename(source, destination);
  assert.equal(await remember(destination, await stat(destination, { bigint: true })), true);
  assert.equal(mobile.resolve('track', id), destination);
  assert.equal(mobile.track(tracks.getTrackByPath(destination)).trackId, id);
  assert.equal(collections.getCollection(user, collection.id).tracks[0].path, destination);
  assert.equal(recent.getRecentTracks(user)[0].path, destination);
  const web = settings.getPlaybackSession(user);
  assert.deepEqual(web.queue.map(t => t.path), [destination, destination]);
  assert.equal(web.currentIndex, 1); assert.equal(web.currentTime, 12);
  assert.equal(sync.changes(user).changes.at(-1).entityId, id);
  assert.equal(sync.changes(user).changes.at(-1).deleted, 0);
});

test('hardlinks and equal metadata never merge independent identities', async t => {
  const { dir, source, remember, mobile } = await fixture(t);
  const original = mobile.identity('track', source);
  const alias = join(dir, 'alias.mp3'); await link(source, alias);
  assert.equal(await remember(alias, await stat(alias, { bigint: true })), false);
  assert.notEqual(mobile.identity('track', alias), original);
  const unrelated = join(dir, 'unrelated.mp3'); await writeFile(unrelated, 'same audio');
  assert.equal(await remember(unrelated, await stat(unrelated, { bigint: true })), false);
  assert.notEqual(mobile.identity('track', unrelated), original);
  await rm(source);
  const destination = join(dir, 'moved.mp3'); await rename(alias, destination);
  assert.equal(await remember(destination, await stat(destination, { bigint: true })), false, 'ambiguous previous links are not guessed');
});

test('rename still preserves ID after the old folder was removed from the index first', async t => {
  const { dir, db, source, remember, mobile, sync, user } = await fixture(t);
  if ((await stat(source, { bigint: true })).birthtimeNs <= 0n) return t.skip("Filesystem does not report creation time; moves conservatively receive new IDs");
  const id = mobile.identity('track', source);
  const destination = join(dir, 'moved.mp3'); await rename(source, destination);
  db.prepare('DELETE FROM tracks WHERE path=?').run(source);
  assert.equal(sync.changes(user).changes.at(-1).deleted, 1);
  assert.equal(await remember(destination, await stat(destination, { bigint: true })), true);
  assert.equal(mobile.resolve('track', id), destination);
  assert.equal(sync.changes(user).changes.at(-1).deleted, 0);
});

test('64-bit inode identities preserve precision, while unknown creation time never proves a move', async t => {
  const { dir, source, remember, mobile } = await fixture(t);
  const id = mobile.identity('track', source);
  const stats = { ...await stat(source, { bigint: true }), ino: 2n ** 63n + 17n, birthtimeNs: 1234567890123456789n };
  await remember(source, stats);
  const destination = join(dir, 'large-inode.mp3'); await rename(source, destination);
  assert.equal(await remember(destination, stats), true);
  assert.equal(mobile.identity('track', destination), id);
  const unknown = join(dir, 'unknown-time.mp3'); await rename(destination, unknown);
  assert.equal(await remember(unknown, { ...stats, birthtimeNs: 0n }), false);
  assert.notEqual(mobile.identity('track', unknown), id);
});

async function scan(scanner) {
  scanner.rescanAllRoots();
  while (scanner.getRescanStatus().active) await new Promise(resolve => setTimeout(resolve, 2));
  return scanner.getRescanStatus().phase;
}

test('repeated full scans preserve the sync cursor; removal and restoration use the original ID', async t => {
  const { dir, db, tracks, remember, mobile, sync, user, source } = await fixture(t);
  const scanner = createScanner(db, { getMusicRoots: () => [{ path: dir }], getTracksByFolder: tracks.getTracksByFolder, rememberFile: remember });
  assert.equal(await scan(scanner), 'completed');
  const id = mobile.identity('track', source);
  const cursor = sync.changes(user).cursor;
  assert.equal(await scan(scanner), 'completed');
  assert.deepEqual(sync.changes(user, cursor).changes, []);
  await rm(source);
  assert.equal(await scan(scanner), 'completed');
  await writeFile(source, 'restored');
  assert.equal(await scan(scanner), 'completed');
  assert.deepEqual(sync.changes(user, cursor).changes.map(c => [c.entityId, c.deleted]), [[id, 1], [id, 0]]);
});

test('missing root preserves its index and cursor while another root continues to reconcile', async t => {
  const { dir, db, tracks, remember, sync, user, source } = await fixture(t);
  const other = await mkdtemp(join(tmpdir(), 'shumi-second-'));
  t.after(() => rm(other, { recursive: true, force: true }));
  const roots = [{ path: dir }, { path: other }];
  const scanner = createScanner(db, { getMusicRoots: () => roots, getTracksByFolder: tracks.getTracksByFolder, rememberFile: remember });
  assert.equal(await scan(scanner), 'completed');
  const cursor = sync.changes(user).cursor;
  await rename(dir, dir + '-offline');
  try {
    await writeFile(join(other, 'added.mp3'), 'another');
    const tree = await getFolderTreeResponse({ getMusicRoots: () => roots });
    assert.equal(tree.roots[0].unavailable, true);
    assert.ok(!tree.roots[1].unavailable);
    assert.equal(await scan(scanner), 'partial');
    assert.ok(tracks.getTrackByPath(source));
    assert.deepEqual(sync.changes(user, cursor).changes.map(c => c.deleted), [0]);
  } finally { await rename(dir + '-offline', dir); }
  assert.equal(await scan(scanner), 'completed');
});

test('loss of a listed subtree during a scan and cancellation preserve confirmed tracks', async t => {
  const { dir, db, tracks, remember, sync, user } = await fixture(t);
  const child = join(dir, 'child');
  await mkdir(child);
  const file = join(child, 'child.mp3');
  await writeFile(file, 'fixture');
  let action;
  const scanner = createScanner(db, {
    getMusicRoots: () => [{ path: dir }], getTracksByFolder: tracks.getTracksByFolder,
    async rememberFile(path, info) {
      if (action) { const run = action; action = undefined; await run(); }
      return remember(path, info);
    },
  });
  assert.equal(await scan(scanner), 'completed');
  const cursor = sync.changes(user).cursor;
  action = () => rename(child, child + '-away');
  assert.equal(await scan(scanner), 'partial');
  assert.ok(tracks.getTrackByPath(file));
  await rename(child + '-away', child);
  action = () => scanner.stopRescan();
  assert.equal(await scan(scanner), 'stopped');
  assert.equal(await scan(scanner), 'completed');
  assert.deepEqual(sync.changes(user, cursor).changes, []);
});

test('a newly indexed file without birth time still appears in the change feed', async t => {
  const { dir, db, tracks, remember, sync, user } = await fixture(t);
  const path = join(dir, 'new.mp3');
  await writeFile(path, 'fixture');
  const scanner = createScanner(db, {
    getMusicRoots: () => [{ path: dir }], getTracksByFolder: tracks.getTracksByFolder,
    rememberFile: (path, info) => remember(path, { ...info, birthtimeNs: 0n }),
  });
  assert.equal(await scan(scanner), 'completed');
  const { id } = db.prepare("SELECT id FROM mobile_identities WHERE path=?").get(path);
  assert.ok(sync.changes(user).changes.some(c => c.entityId === id && !c.deleted));
});
