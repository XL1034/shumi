import assert from 'node:assert/strict';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { initializeDatabase } from '../dist/library/db.js';
import { createCollectionRepository } from '../dist/library/collection-repository.js';
import { createRecentRepository } from '../dist/library/recent-repository.js';
import { createTrackRepository } from '../dist/library/track-repository.js';
import { createUserRepository } from '../dist/library/user-repository.js';
import { createMobileRepository } from '../dist/mobile/repository.js';
import { createMobileSyncRepository } from '../dist/mobile/sync.js';

function setup(t) {
  const db = new DatabaseSync(':memory:'); initializeDatabase(db); t.after(() => db.close());
  const user = createUserRepository(db).createUser('test', 'hash', 'salt', false).id;
  const other = createUserRepository(db).createUser('other', 'hash', 'salt', false).id;
  const legacy = createCollectionRepository(db), recent = createRecentRepository(db), tracks = createTrackRepository(db), mobile = createMobileRepository(db);
  const sync = createMobileSyncRepository(db, legacy, recent, tracks, mobile);
  const ids = [1, 2, 3].map(n => {
    db.prepare('INSERT INTO tracks(path,parent_path,file_name,title,file_size,mtime_ms,indexed_at) VALUES(?,?,?,?,?,?,?)').run(`/music/${n}.mp3`, '/music', `${n}.mp3`, `Track ${n}`, 10, 1, '2026-01-01');
    return mobile.track(tracks.getTrackByPath(`/music/${n}.mp3`)).trackId;
  });
  const create = { action: 'create', operationId: 'create', clientCollectionId: 'local-id', baseRevision: 0, name: 'Local', trackIds: [ids[0], ids[0]] };
  return { db, user, other, legacy, recent, tracks, mobile, sync, ids, create };
}

test('collection creation is deduplicated across retries and repo restart; mapping survives later edits', t => {
  const { db, user, legacy, recent, tracks, mobile, sync, create } = setup(t);
  const first = sync.mutateCollection(user, null, create);
  assert.equal(first.collection.tracks.length, 1);
  const renamed = sync.mutateCollection(user, first.collection.id, { action: 'rename', operationId: 'rename', baseRevision: first.collection.revision, name: 'New' });
  assert.equal(renamed.collection.name, 'New');
  const reopened = createMobileSyncRepository(db, legacy, recent, tracks, mobile);
  assert.deepEqual(reopened.mutateCollection(user, null, create), first);
  assert.equal(legacy.getCollections(user).filter(c => !c.systemKey).length, 1);
  assert.throws(() => sync.mutateCollection(user, null, { ...create, name: 'Different' }), { code: 'OPERATION_REUSED' });
});

test('web mutations create revisions/change entries and stale rename does not overwrite them', t => {
  const { user, other, legacy, sync, create } = setup(t);
  const first = sync.mutateCollection(user, null, create).collection;
  legacy.updateCollection(user, first.id, 'Web edit');
  assert.throws(() => sync.mutateCollection(user, first.id, { action: 'rename', operationId: 'stale', baseRevision: first.revision, name: 'Lost update' }), error => error.code === 'REVISION_CONFLICT' && error.details.collection.name === 'Web edit');
  assert.equal(sync.collection(user, first.id).name, 'Web edit');
  assert.ok(sync.changes(user).changes.some(c => c.entityId === String(first.id) && c.revision > first.revision));
  assert.deepEqual(sync.changes(other).changes, []);
  assert.throws(() => sync.collection(other, first.id), { code: 'COLLECTION_DELETED' });
});

test('independent additions rebase, overlap conflicts and deletion never resurrects a collection', t => {
  const { user, legacy, sync, create, ids, tracks } = setup(t);
  const first = sync.mutateCollection(user, null, create).collection;
  legacy.addTracksToCollection(user, first.id, [tracks.getTrackByPath('/music/2.mp3')]);
  const result = sync.mutateCollection(user, first.id, { action: 'add', operationId: 'add', baseRevision: first.revision, trackIds: [ids[2]] }).collection;
  assert.equal(result.tracks.length, 3);
  assert.throws(() => sync.mutateCollection(user, first.id, { action: 'add', operationId: 'overlap', baseRevision: first.revision, trackIds: [ids[1]] }), { code: 'REVISION_CONFLICT' });
  legacy.removeCollection(user, first.id);
  assert.throws(() => sync.mutateCollection(user, first.id, { action: 'rename', operationId: 'gone', baseRevision: result.revision, name: 'Resurrected' }), { code: 'COLLECTION_DELETED' });
  assert.equal(sync.changes(user).changes.at(-1).deleted, 1);
});

test('failed multi-track mutations roll back contents, revisions and dedup before retry', t => {
  const { user, sync, create, ids } = setup(t);
  const before = sync.mutateCollection(user, null, create).collection;
  const body = { action: 'remove', operationId: 'atomic', baseRevision: before.revision, trackIds: [ids[0], 'unknown'] };
  assert.throws(() => sync.mutateCollection(user, before.id, body));
  assert.deepEqual(sync.collection(user, before.id), before);
  const result = sync.mutateCollection(user, before.id, { ...body, trackIds: [ids[0]] });
  assert.equal(result.collection.tracks.length, 0);
});

test('favorite desired-state retries never toggle and stale web edits require resolution', t => {
  const { user, legacy, sync, ids } = setup(t);
  const initial = sync.favorites(user);
  const body = { operationId: 'favorite', baseRevision: initial.revision, favorite: true };
  const ack = sync.favorite(user, ids[0], body);
  assert.deepEqual(sync.favorite(user, ids[0], body), ack);
  assert.deepEqual(sync.favorites(user).trackIds, [ids[0]]);
  legacy.removeFavorite(user, '/music/1.mp3');
  assert.throws(() => sync.favorite(user, ids[0], { operationId: 'stale', baseRevision: ack.revision, favorite: true }), error => error.code === 'REVISION_CONFLICT' && error.details.favorite === false);
});

test('history stores event and receive times, deduplicates events and rejects changed payload', t => {
  const { db, user, sync, recent, ids } = setup(t);
  const event = { eventId: 'heard-once', trackId: ids[0], eventTime: '2001-01-01T00:00:00.000Z' };
  const first = sync.history(user, [event]);
  assert.deepEqual(sync.history(user, [event]), first);
  assert.equal(recent.getRecentTracks(user).length, 1);
  assert.equal(recent.getRecentTracks(user)[0].playedAt, event.eventTime);
  assert.notEqual(db.prepare('SELECT received_at FROM mobile_history_events').get().received_at, event.eventTime);
  assert.throws(() => sync.history(user, [{ ...event, trackId: ids[1] }]), { code: 'OPERATION_REUSED' });
});

test('legacy tag updates and source deletion appear in change feed without access revocation', t => {
  const { db, user, sync, create, tracks, ids } = setup(t);
  const before = sync.mutateCollection(user, null, create).collection;
  const original = tracks.getTrackByPath('/music/1.mp3');
  tracks.updateTrackTags({ ...original, title: 'Edited tags' });
  assert.ok(sync.collection(user, before.id).revision > before.revision);
  assert.equal(sync.collection(user, before.id).tracks[0].title, 'Edited tags');
  db.prepare('DELETE FROM tracks WHERE path=?').run('/music/1.mp3');
  const change = sync.changes(user).changes.filter(c => c.kind === 'metadata' && c.entityId === ids[0]).at(-1);
  assert.equal(change.deleted, 1);
  assert.notEqual(change.kind, 'access');
  db.prepare('INSERT INTO tracks(path,parent_path,file_name,title,file_size,mtime_ms,indexed_at) VALUES(?,?,?,?,?,?,?)').run('/music/1.mp3','/music','1.mp3','Restored',10,2,'now');
  const restored = sync.changes(user).changes.filter(c => c.kind === 'metadata' && c.entityId === ids[0]).at(-1);
  assert.equal(restored.deleted, 0, 'reindexing must supersede a deletion tombstone');
  assert.ok(restored.revision > change.revision);
});
