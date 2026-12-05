import assert from 'node:assert/strict';
import test from 'node:test';
import { assertMobileResponse } from '../../../scripts/mobile-contract.mjs';
import { DatabaseSync } from 'node:sqlite';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import Fastify from 'fastify';
import { initializeDatabase } from '../dist/library/db.js';
import { createUserRepository } from '../dist/library/user-repository.js';
import { createSettingsRepository } from '../dist/library/settings-repository.js';
import { createTrackRepository } from '../dist/library/track-repository.js';
import { createCollectionRepository } from '../dist/library/collection-repository.js';
import { createRecentRepository } from '../dist/library/recent-repository.js';
import { createMobileRepository } from '../dist/mobile/repository.js';
import { createMobileSyncRepository } from '../dist/mobile/sync.js';
import { createMobileAccess } from '../dist/mobile/access.js';
import { createAuthContext, registerCookiePlugin } from '../dist/server/auth.js';
import { registerMobileRoutes } from '../dist/mobile/routes.js';

async function fixture(t) {
  const root = await mkdtemp('/tmp/shumi-api-contract-');
  const db = new DatabaseSync(':memory:'); initializeDatabase(db);
  const users = createUserRepository(db), tracks = createTrackRepository(db), collections = createCollectionRepository(db), recent = createRecentRepository(db);
  const mobile = createMobileRepository(db), access = createMobileAccess(db, mobile.serverInstanceId);
  const sync = createMobileSyncRepository(db, collections, recent, tracks, mobile);
  const user = users.createUser('one', 'hash', 'salt', false), other = users.createUser('two', 'hash', 'salt', false);
  for (const [owner, token] of [[user, 'one'], [other, 'two']]) users.saveAuthSession({ sessionId: token, userId: owner.id, sessionVersion: owner.sessionVersion, expiresAt: Date.now() + 60_000 });
  const library = { ...users, ...tracks, ...collections, ...recent, ...createSettingsRepository(db), mobile, mobileSync: sync, mobileAccess: access,
    getMusicRoots: () => [{ path: root, label: 'Music' }], ensureFolderIndexed: async () => tracks.getIndexedTracksByFolder(root), ensureFolderTreeIndexed: async () => tracks.getIndexedTracksByFolder(root) };
  for (let i = 0; i < 205; i++) db.prepare('INSERT INTO tracks(path,parent_path,file_name,title,file_size,mtime_ms,indexed_at) VALUES(?,?,?,?,?,?,?)')
    .run(`${root}/${i}.mp3`, root, `${String(i).padStart(3, '0')}.mp3`, `Fixture ${i}`, 10, 1, '2026-01-01');
  const app = Fastify(); await registerCookiePlugin(app);
  const auth = createAuthContext(library); auth.registerAuthGuard(app); registerMobileRoutes({ app, libraryIndex: library, auth });
  t.after(async () => { await app.close(); db.close(); await rm(root, { recursive: true, force: true }); });
  const request = async (url, options = {}, token = 'one') => {
    const response = await app.inject({ url: `/api/mobile/v1${url}`, cookies: { shumi_session: token }, ...options });
    assertMobileResponse(url, options.method ?? 'GET', response);
    return response;
  };
  return { db, root, mobile, user, access, request };
}

test('GET context routes freeze pages and bind cursors to resource, filter and owner', async t => {
  const { db, root, mobile, request } = await fixture(t);
  const parent = mobile.identity('folder', root);
  const first = await request(`/tracks?parent=${parent}&limit=200`);
  assert.equal(first.statusCode, 200);
  assert.equal(first.json().entries.length, 200);
  assert.deepEqual(first.json().entries.slice(0, 3).map(e => e.name), ['000.mp3', '001.mp3', '002.mp3']);
  const cursor = encodeURIComponent(first.json().nextCursor);
  db.prepare("UPDATE tracks SET title='changed' WHERE path=?").run(`${root}/200.mp3`);
  const second = (await request(`/tracks?parent=${parent}&limit=200&cursor=${cursor}`)).json();
  assert.equal(second.entries.length, 5);
  assert.equal(second.entries[0].title, 'Fixture 200');
  assert.equal(second.nextCursor, null);
  assert.equal((await request(`/tracks?parent=${parent}&cursor=${cursor}`, {}, 'two')).statusCode, 404);
  assert.equal((await request(`/tracks?parent=${parent}&recursive=true&cursor=${cursor}`)).json().code, 'INVALID_CURSOR');
  assert.equal((await request(`/search?query=Fixture&cursor=${cursor}`)).json().code, 'INVALID_CURSOR');
  const search = (await request('/search?query=Fixture&limit=200')).json();
  assert.equal(search.entryCount, 204);
  assert.equal((await request(`/search?query=Other&cursor=${encodeURIComponent(search.nextCursor)}`)).json().code, 'INVALID_CURSOR');
  assert.equal((await request('/recent')).json().entryCount, 0);
  assert.equal((await request('/tracks')).statusCode, 400);
  assert.equal((await request('/search')).statusCode, 400);
  db.prepare('UPDATE mobile_snapshots SET created_at=0 WHERE id=?').run(first.json().snapshotId);
  assert.equal((await request(`/tracks?parent=${parent}&cursor=${cursor}`)).statusCode, 410);
});

test('collection entry HTTP methods preserve dedup, order, CAS and ownership', async t => {
  const { root, mobile, request } = await fixture(t);
  const ids = [0, 1, 2].map(i => mobile.identity('track', `${root}/${i}.mp3`));
  const created = (await request('/collections', { method: 'POST', payload: { operationId: 'create', baseRevision: 0, action: 'create', clientCollectionId: 'local', name: 'List', trackIds: ids.slice(0, 2) } })).json().collection;
  const entries = `/collections/${created.id}/entries`;
  const addition = { operationId: 'add', baseRevision: created.revision, trackIds: [ids[1], ids[2]] };
  const added = (await request(entries, { method: 'POST', payload: addition })).json();
  assert.deepEqual(added.collection.tracks.map(t => t.trackId), ids);
  assert.deepEqual((await request(entries, { method: 'POST', payload: addition })).json(), added);
  assert.equal((await request(entries, { method: 'PATCH', payload: { operationId: 'stale', baseRevision: created.revision, trackIds: ids } })).statusCode, 409);
  const reordered = (await request(entries, { method: 'PATCH', payload: { operationId: 'order', baseRevision: added.collection.revision, trackIds: [...ids].reverse() } })).json().collection;
  assert.deepEqual(reordered.tracks.map(t => t.trackId), [...ids].reverse());
  const removed = (await request(entries, { method: 'DELETE', payload: { operationId: 'remove', baseRevision: reordered.revision, trackIds: [ids[1]] } })).json().collection;
  assert.deepEqual(removed.tracks.map(t => t.trackId), [ids[2], ids[0]]);
  assert.equal((await request(`/collections/${created.id}`, { method: 'DELETE', payload: { operationId: 'foreign', baseRevision: removed.revision } }, 'two')).statusCode, 404);
  const deletion = { method: 'DELETE', payload: { operationId: 'delete', baseRevision: removed.revision } };
  const result = await request(`/collections/${created.id}`, deletion);
  assert.equal(result.json().deleted, true);
  assert.deepEqual((await request(`/collections/${created.id}`, deletion)).json(), result.json());
});

test('metadata endpoint honors explicit track access revocation', async t => {
  const { root, mobile, user, access, request } = await fixture(t);
  const id = mobile.identity('track', `${root}/0.mp3`);
  assert.equal((await request(`/tracks/${id}`)).statusCode, 200);
  assert.equal((await request('/admin/access/revocations', { method: 'POST', payload: { userId: user.id, scope: 'account', reason: 'Denied' } })).json().code, 'ADMIN_REQUIRED');
  access.revoke(user.id, 'tracks', 'No longer shared', { trackIds: [id] });
  const blocked = await request(`/tracks/${id}`);
  assert.equal(blocked.statusCode, 403);
  assert.equal(blocked.json().code, 'ACCESS_REVOKED');
  assert.equal(blocked.json().details.scope, 'tracks');
});


test('equal folder filenames use stable track identities as the snapshot tie-breaker', async t => {
  const { root, mobile } = await fixture(t);
  const values = [0, 1].map(i => ({ path: `${root}/${i}.mp3`, name: 'Same.mp3', title: `Same ${i}`, artist: null, album: null, durationLabel: null }));
  const first = mobile.snapshot(1, values, { sortByName: true });
  const second = mobile.snapshot(1, [...values].reverse(), { sortByName: true });
  assert.deepEqual(second.entries.map(e => e.trackId), first.entries.map(e => e.trackId));
});


test('documented response schemas match discovery, library state and asynchronous resource descriptors', async t => {
  const { root, mobile, request } = await fixture(t);
  for (const path of ['/capabilities', '/folders', '/folders?limit=200', '/collections', '/collections?limit=200', '/favorites', '/changes', '/devices'])
    assert.equal((await request(path)).statusCode, 200, path);
  assert.equal((await request('/devices', { method: 'POST', payload: { deviceId: 'phone', name: 'Phone' } })).statusCode, 200);
  assert.equal((await request('/devices/phone/playback')).statusCode, 200);
  const id = mobile.identity('track', `${root}/0.mp3`);
  assert.equal((await request('/history/events', { method: 'POST', payload: { events: [{ eventId: 'heard', trackId: id, eventTime: '2026-01-01T00:00:00Z' }] } })).statusCode, 200);
  assert.equal((await request('/recent')).json().entryCount, 1);
  await writeFile(`${root}/0.mp3`, 'fixture bytes');
  const snapshot = (await request('/contexts/snapshots', { method: 'POST', payload: { type: 'queue', trackIds: [id] } })).json();
  let manifest = (await request('/offline/manifests', { method: 'POST', payload: { snapshotId: snapshot.snapshotId } })).json();
  for (let attempt = 0; manifest.status === 'building' && attempt < 100; attempt++) {
    await new Promise(resolve => setTimeout(resolve, 5));
    manifest = (await request(`/offline/manifests/${manifest.manifestId}`)).json();
  }
  assert.equal(manifest.status, 'ready');
  assert.equal(manifest.entries[0].sizeBytes, 13);
  const audio = await request(`/tracks/${id}/content?revision=${manifest.entries[0].contentRevision}`);
  assert.equal(audio.body, 'fixture bytes');
  assert.equal((await request(`/tracks/${id}/content`, { method: 'HEAD' })).body, '');
  assert.equal((await request(`/tracks/${id}/artwork`)).statusCode, 204);
});

test('device summaries keep large queues out of the list response and isolate owners', async t => {
  const { mobile, request, user } = await fixture(t);
  mobile.registerDevice(user.id, 'large-phone', 'Large phone');
  const queue = Array.from({ length: 50000 }, (_, index) => ({ entryId: `entry-${index}`, trackId: 'fixture-track' }));
  mobile.savePlayback(user.id, 'large-phone', 'fixture-queue', 0, { queue, currentEntryId: queue[25000].entryId, positionMs: 1234, repeat: 'off', shuffle: true });
  const response = await request('/devices?summary=true');
  assert.equal(response.statusCode, 200);
  assert.ok(response.body.length < 1024);
  assert.deepEqual(response.json().devices.find(d => d.deviceId === 'large-phone'), { deviceId: 'large-phone', name: 'Large phone', revision: 1, entryCount: 50000 });
  assert.deepEqual((await request('/devices?summary=true', {}, 'two')).json().devices.map(d => d.deviceId), ['web']);
  const playback = (await request('/devices/large-phone/playback')).json();
  assert.equal(playback.state.queue.length, 50000);
  assert.equal(playback.state.currentEntryId, queue[25000].entryId);
  assert.equal((await request('/devices?summary=invalid')).statusCode, 400);
});
