import assert from 'node:assert/strict';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { initializeDatabase } from '../dist/library/db.js';
import { createMobileRepository } from '../dist/mobile/repository.js';
import { byteRange } from '../dist/mobile/content.js';

function setup(t) {
  const db = new DatabaseSync(':memory:');
  initializeDatabase(db);
  t.after(() => db.close());
  return { db, repo: createMobileRepository(db) };
}
function track(n) { return { path: `/music/${n}.mp3`, name: `${n}.mp3`, title: `Title ${n}`, artist: null, album: null, genre: null, year: null, durationLabel: '3:00' }; }

test('context pages freeze metadata, preserve duplicate entries and reject cross-owner/cross-snapshot cursors', (t) => {
  const { repo } = setup(t);
  const tracks = Array.from({ length: 202 }, (_, i) => track(i % 101));
  const first = repo.snapshot(1, tracks);
  tracks[100].title = 'Changed later';
  const second = repo.page(1, first.snapshotId, first.nextCursor);
  assert.equal(second.entries[0].title, 'Title 100');
  const third = repo.page(1, first.snapshotId, second.nextCursor);
  const entries = [...first.entries, ...second.entries, ...third.entries];
  assert.equal(entries.length, 202);
  assert.equal(new Set(entries.map(e => e.entryId)).size, 202);
  assert.equal(entries[0].trackId, entries[101].trackId);
  assert.equal(third.nextCursor, null);
  assert.throws(() => repo.page(2, first.snapshotId), { code: 'NOT_FOUND' });
  const other = repo.snapshot(1, tracks);
  assert.throws(() => repo.page(1, other.snapshotId, first.nextCursor), { code: 'INVALID_CURSOR' });
});

test('device writes isolate users and retain dedup after later commits; CAS conflicts leave state unchanged', (t) => {
  const { repo } = setup(t);
  repo.registerDevice(1, 'phone', 'Phone');
  repo.registerDevice(2, 'phone', 'Other phone');
  const state = { queue: [{ entryId: 'one', trackId: 'track' }], currentEntryId: 'one', positionMs: 100, repeat: 'off', shuffle: false };
  assert.deepEqual(repo.savePlayback(1, 'phone', 'op-1', 0, state), { revision: 1 });
  assert.deepEqual(repo.savePlayback(1, 'phone', 'op-2', 1, { ...state, positionMs: 200 }), { revision: 2 });
  assert.deepEqual(repo.savePlayback(1, 'phone', 'op-1', 0, state), { revision: 1 });
  assert.throws(() => repo.savePlayback(1, 'phone', 'op-3', 0, state), { code: 'REVISION_CONFLICT' });
  assert.throws(() => repo.savePlayback(1, 'phone', 'op-1', 0, { ...state, positionMs: 999 }), { code: 'OPERATION_REUSED' });
  assert.equal(repo.playback(1, 'phone').state.positionMs, 200);
  assert.equal(repo.playback(2, 'phone').state.queue.length, 0);
});

test('server and track identities survive repository reconstruction', (t) => {
  const { repo, db } = setup(t);
  const id = repo.track(track(1)).trackId;
  const reopened = createMobileRepository(db);
  assert.equal(reopened.serverInstanceId, repo.serverInstanceId);
  assert.equal(reopened.track(track(1)).trackId, id);
});

test('HTTP byte ranges implement suffix, clamped end and invalid ranges', () => {
  for (const [header, expected] of [
    ['bytes=0-3', { start: 0, end: 3 }], ['bytes=6-', { start: 6, end: 9 }],
    ['bytes=-3', { start: 7, end: 9 }], ['bytes=8-999', { start: 8, end: 9 }],
    ['bytes=-999', { start: 0, end: 9 }], ['bytes=10-', null], ['bytes=5-4', null],
    ['bytes=-0', null], ['bytes=-', null], ['bytes=0-1,4-5', null], ['garbage bytes=0-1', null],
  ]) assert.deepEqual(byteRange(header, 10), expected, header);
});

test('content endpoint enforces revision, If-Range and HEAD validators, and rejects symlink escapes', async (t) => {
  const { default: Fastify } = await import('fastify');
  const { mkdtemp, writeFile, symlink, rm } = await import('node:fs/promises');
  const { mobileContent } = await import('../dist/mobile/content.js');
  const dir = await mkdtemp('/tmp/shumi-contract-');
  t.after(() => rm(dir, { recursive: true, force: true }));
  await writeFile(`${dir}/audio.mp3`, '0123456789');
  await symlink('/etc/passwd', `${dir}/escape.mp3`);
  const lib = { mobile: { resolve: (_, id) => `${dir}/${id}.mp3`, track: () => ({ supported: true }) },
    getTrackByPath: path => ({ path }), getMusicRoots: () => [{ path: dir }] };
  const app = Fastify();
  t.after(() => app.close());
  app.get('/:id', (req, rep) => mobileContent(lib, req.params.id, req.query.revision, req, rep));
  const { closeMediaCache, mediaCache } = await import('../dist/mobile/media-cache.js');
  t.after(() => closeMediaCache(lib));
  const first = await app.inject('/audio');
  assert.equal(first.statusCode, 200);
  assert.equal(first.body, '0123456789');
  const ranged = await app.inject({ url: '/audio', headers: { range: 'bytes=-3', 'if-range': first.headers.etag } });
  assert.equal(ranged.statusCode, 206);
  assert.equal(ranged.body, '789');
  assert.equal(ranged.headers['content-range'], 'bytes 7-9/10');
  const head = await app.inject({ method: 'HEAD', url: '/audio' });
  assert.equal(head.body, '');
  assert.equal(head.headers.etag, first.headers.etag);
  assert.equal(head.headers['content-length'], '10');
  const stale = await app.inject({ url: '/audio', headers: { range: 'bytes=3-', 'if-range': '"old"' } });
  assert.equal(stale.statusCode, 200);
  assert.equal(stale.body, first.body);
  assert.equal((await app.inject('/audio?revision=sha256:old')).statusCode, 410);
  const invalid = await app.inject({ url: '/audio', headers: { range: 'bytes=99-' } });
  assert.equal(invalid.statusCode, 416);
  assert.equal(invalid.headers['content-range'], 'bytes */10');
  assert.equal((await app.inject('/escape')).statusCode, 404);
  assert.equal(mediaCache(lib).stats().builds, 1);
  assert.ok(mediaCache(lib).stats().hits >= 4);
});

test('mobile HTTP guards expose only capabilities anonymously and scope snapshots and device writes by session', async (t) => {
  const { default: Fastify } = await import('fastify');
  const { createUserRepository } = await import('../dist/library/user-repository.js');
  const { createSettingsRepository } = await import('../dist/library/settings-repository.js');
  const { createAuthContext, registerCookiePlugin } = await import('../dist/server/auth.js');
  const { registerMobileRoutes } = await import('../dist/mobile/routes.js');
  const { db, repo } = setup(t);
  const users = createUserRepository(db);
  const a = users.createUser('a', 'hash', 'salt', true);
  const b = users.createUser('b', 'hash', 'salt', false);
  for (const [user, token] of [[a, 'session-a'], [b, 'session-b']]) users.saveAuthSession({ sessionId: token, userId: user.id, sessionVersion: user.sessionVersion, expiresAt: Date.now() + 100000 });
  const { createMobileAccess } = await import('../dist/mobile/access.js');
  const library = { ...users, ...createSettingsRepository(db), mobile: repo, mobileAccess: createMobileAccess(db, repo.serverInstanceId) };
  const app = Fastify();
  t.after(() => app.close());
  await registerCookiePlugin(app);
  const auth = createAuthContext(library);
  auth.registerAuthGuard(app);
  registerMobileRoutes({ app, libraryIndex: library, auth });
  const caps = await app.inject('/api/mobile/v1/capabilities');
  assert.equal(caps.statusCode, 200);
  assert.equal(caps.json().serverInstanceId, repo.serverInstanceId);
  const unauthorized = await app.inject('/api/mobile/v1/folders');
  assert.equal(unauthorized.statusCode, 401);
  assert.equal(unauthorized.json().code, 'SESSION_EXPIRED');
  const snapshot = repo.snapshot(a.id, [track(1)]);
  const path = `/api/mobile/v1/contexts/snapshots/${snapshot.snapshotId}/entries`;
  assert.equal((await app.inject({ url: path, cookies: { shumi_session: 'session-a' } })).statusCode, 200);
  assert.equal((await app.inject({ url: path, cookies: { shumi_session: 'session-b' } })).statusCode, 404);
  const register = await app.inject({ method: 'POST', url: '/api/mobile/v1/devices', cookies: { shumi_session: 'session-a' }, payload: { deviceId: 'phone', name: 'Phone' } });
  assert.equal(register.statusCode, 200);
  const write = await app.inject({ method: 'PUT', url: '/api/mobile/v1/devices/phone/playback', cookies: { shumi_session: 'session-a' }, payload: { operationId: 'write-1', baseRevision: 0, state: { queue: [{ entryId: 'one', trackId: snapshot.entries[0].trackId }], currentEntryId: 'one', positionMs: 0, repeat: 'off', shuffle: false } } });
  assert.equal(write.statusCode, 200);
  assert.equal(write.json().revision, 1);
  assert.deepEqual((await app.inject({ url: '/api/mobile/v1/devices', cookies: { shumi_session: 'session-b' } })).json().devices.map(d => d.deviceId), ['web']);
  assert.equal((await app.inject({ method: 'PUT', url: '/api/mobile/v1/devices/phone/playback', cookies: { shumi_session: 'session-a' }, payload: { operationId: 'bad', baseRevision: 1, state: { queue: [] } } })).statusCode, 400);
  const web = { ...library.getPlaybackSession(a.id), queue: [track(1), track(1)], currentIndex: 1, currentTime: 12.5 };
  library.savePlaybackSession(a.id, web);
  const imported = (await app.inject({ url: '/api/mobile/v1/devices/web/playback', cookies: { shumi_session: 'session-a' } })).json();
  assert.equal(imported.revision, 1);
  assert.equal(imported.state.queue.length, 2);
  assert.notEqual(imported.state.queue[0].entryId, imported.state.queue[1].entryId);
  assert.equal(imported.state.positionMs, 12500);
  const copy = { operationId: 'copy-web', baseRevision: 1, state: imported.state };
  assert.equal((await app.inject({ method: 'PUT', url: '/api/mobile/v1/devices/phone/playback', cookies: { shumi_session: 'session-a' }, payload: copy })).statusCode, 200);
  assert.equal((await app.inject({ method: 'PUT', url: '/api/mobile/v1/devices/web/playback', cookies: { shumi_session: 'session-a' }, payload: copy })).statusCode, 403);
  assert.deepEqual(library.getPlaybackSession(a.id), web);
  const { mkdtemp, mkdir, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const root = await mkdtemp(join(tmpdir(), 'shumi-folder-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, 'child'));
  library.getMusicRoots = () => [{ path: root, label: 'Available' }, { path: join(root, 'missing'), label: 'Offline disk' }];
  library.ensureFolderIndexed = async () => [];
  const folder = repo.identity('folder', root);
  const children = await app.inject({ url: `/api/mobile/v1/folders?parent=${folder}`, cookies: { shumi_session: 'session-a' } });
  assert.equal(children.statusCode, 200);
  assert.deepEqual(children.json().folders.map(f => f.name), ['child']);
  const context = await app.inject({ method: 'POST', url: '/api/mobile/v1/contexts/snapshots', cookies: { shumi_session: 'session-a' }, payload: { type: 'folder', ref: folder } });
  assert.equal(context.statusCode, 201, 'an unavailable unrelated root must not block available folders');
  const { writeFile } = await import('node:fs/promises');
  const available = { ...track(1), path: join(root, 'available.mp3') };
  await writeFile(available.path, 'verified sample bytes');
  library.getTrackByPath = path => path === available.path ? available : null;
  const mixed = repo.snapshot(a.id, [available, track(2), available]);
  const planned = await app.inject({ method: 'POST', url: '/api/mobile/v1/offline/manifests', cookies: { shumi_session: 'session-a' }, payload: { snapshotId: mixed.snapshotId } });
  assert.equal(planned.statusCode, 202);
  let manifest = planned.json();
  for (let attempt = 0; manifest.status === 'building' && attempt < 100; attempt++) {
    await new Promise(resolve => setTimeout(resolve, 5));
    manifest = (await app.inject({ url: `/api/mobile/v1/offline/manifests/${manifest.manifestId}`, cookies: { shumi_session: 'session-a' } })).json();
  }
  assert.equal(manifest.status, 'ready');
  assert.equal(manifest.entries.length, 3);
  assert.equal(manifest.entries[1].error, 'NOT_FOUND');
  assert.equal(manifest.entries[0].sha256, manifest.entries[2].sha256);
  assert.equal(manifest.uniqueBytes, Buffer.byteLength('verified sample bytes'));

});

test('legacy chunk upload IDs cannot mix two users queues and allocation limits are enforced', async (t) => {
  const { default: Fastify } = await import('fastify');
  const { registerPlaybackRoutes } = await import('../dist/server/routes/playback.js');
  const app = Fastify();
  t.after(() => app.close());
  const saved = new Map();
  registerPlaybackRoutes({ app, libraryIndex: { savePlaybackSession: (user, state) => saved.set(user, state) }, auth: { getAuthenticatedUser: req => ({ id: Number(req.headers['x-test-user']) }) } });
  const send = (user, chunkIndex, queueChunk, totalChunks = 2) => app.inject({ method: 'POST', url: '/api/player/session/chunks', headers: { 'x-test-user': user }, payload: { sessionId: 'same-id', chunkIndex, totalChunks, state: {}, queueChunk } });
  assert.equal((await send(1, 0, [track(1)])).statusCode, 200);
  assert.equal((await send(2, 1, [track(9)])).statusCode, 200);
  assert.equal(saved.size, 0);
  assert.equal((await send(1, 1, [track(2)])).statusCode, 200);
  assert.deepEqual(saved.get(1).queue.map(t => t.path), [track(1).path, track(2).path]);
  assert.equal(saved.has(2), false);
  assert.equal((await send(1, 0, [], 10000000)).statusCode, 400);
});

test('browsing beyond snapshot retention evicts old contexts without blocking new ones or exposing ownership', (t) => {
  const { repo } = setup(t);
  const first = repo.snapshot(1, [track(1)]);
  let latest;
  for (let i = 0; i < 105; i++) latest = repo.snapshot(1, [track(i)]);
  assert.equal(repo.page(1, latest.snapshotId).entryCount, 1);
  assert.throws(() => repo.page(1, first.snapshotId), { code: 'SNAPSHOT_EXPIRED' });
  assert.throws(() => repo.page(2, first.snapshotId), { code: 'NOT_FOUND' });
});

test('staged queue upload isolates owners, deduplicates chunks and commits all 100000 entries atomically', t => {
  const { db, repo } = setup(t);
  repo.registerDevice(1, 'large-phone', 'Phone');
  const trackId = repo.track(track(1)).trackId;
  const queue = Array.from({length: 100000}, (_, i) => ({ entryId: `e_${i}`, trackId }));
  const header = { currentEntryId: 'e_99999', positionMs: 12345, repeat: 'all', shuffle: true };
  const body = { deviceId: 'large-phone', operationId: 'large-operation', baseRevision: 0, state: header, totalChunks: 50, totalEntries: queue.length };
  const { uploadId } = repo.beginUpload(1, body);
  assert.equal(repo.beginUpload(1, body).uploadId, uploadId);
  assert.throws(() => repo.putUploadChunk(2, uploadId, 0, queue.slice(0,2000)), { code: 'UPLOAD_EXPIRED' });
  assert.throws(() => repo.commitUpload(1, uploadId), { code: 'UPLOAD_INCOMPLETE' });
  assert.equal(repo.playback(1, 'large-phone').revision, 0);
  for (let i=0;i<50;i++) repo.putUploadChunk(1, uploadId, i, queue.slice(i*2000,(i+1)*2000));
  repo.putUploadChunk(1, uploadId, 0, queue.slice(0,2000));
  assert.throws(() => repo.putUploadChunk(1, uploadId, 0, queue.slice(1,2001)), { code: 'CHUNK_CONFLICT' });
  assert.deepEqual(repo.commitUpload(1, uploadId), { revision: 1 });
  assert.deepEqual(repo.commitUpload(1, uploadId), { revision: 1 });
  assert.deepEqual(repo.playback(1, 'large-phone').state, { queue, ...header });
  assert.ok(db.prepare('SELECT MAX(length(data)) AS n FROM mobile_playback_chunks').get().n <= 2);
  // A normal position checkpoint does not replace the large queue, and old retries remain safe.
  const checkpoint = { ...header, positionMs: 15000 };
  assert.deepEqual(repo.patchPlayback(1, 'large-phone', 'checkpoint', 1, checkpoint), { revision: 2 });
  repo.savePlayback(1, 'large-phone', 'replace', 2, { queue: [], currentEntryId: null, positionMs: 0, repeat: 'off', shuffle: false });
  assert.deepEqual(repo.patchPlayback(1, 'large-phone', 'checkpoint', 1, checkpoint), { revision: 2 });
  assert.equal(repo.playback(1, 'large-phone').state.queue.length, 0);
});

test('expired staging can restart with the same operation without applying playback twice', t => {
  const { db, repo } = setup(t); repo.registerDevice(1, 'phone', 'Phone');
  const trackId = repo.track(track(1)).trackId;
  const header = { currentEntryId: 'e', positionMs: 0, repeat: 'off', shuffle: false };
  const body = { deviceId: 'phone', operationId: 'op', baseRevision: 0, state: header, totalChunks: 1, totalEntries: 1 };
  let { uploadId } = repo.beginUpload(1, body);
  repo.putUploadChunk(1, uploadId, 0, [{entryId:'e',trackId}]);
  repo.commitUpload(1, uploadId);
  db.exec('UPDATE mobile_playback_uploads SET expires_at=0');
  assert.throws(() => repo.commitUpload(1, uploadId), { code: 'UPLOAD_EXPIRED' });
  uploadId=repo.beginUpload(1, body).uploadId;
  repo.putUploadChunk(1, uploadId, 0, [{entryId:'e',trackId}]);
  assert.deepEqual(repo.commitUpload(1, uploadId), {revision:1});
  assert.equal(repo.playback(1, 'phone').revision, 1);
});

test('artwork is bounded, conditionally cached and confined to music roots', async (t) => {
  const { default: Fastify } = await import('fastify');
  const { mkdtemp, writeFile, symlink, rm } = await import('node:fs/promises');
  const { mobileArtwork, MAX_ARTWORK_BYTES } = await import('../dist/mobile/artwork.js');
  const dir = await mkdtemp('/tmp/shumi-artwork-');
  const outside = await mkdtemp('/tmp/shumi-private-cover-');
  t.after(() => Promise.all([dir, outside].map(path => rm(path, { recursive: true, force: true }))));
  await writeFile(`${dir}/audio.mp3`, 'invalid tags');
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aO3sAAAAASUVORK5CYII=', 'base64');
  const lib = { mobile: { resolve: () => `${dir}/audio.mp3` }, getMusicRoots: () => [{ path: dir }] };
  const app = Fastify();
  t.after(() => app.close());
  app.get('/artwork', (req, reply) => mobileArtwork(lib, 'track', req, reply));
  assert.equal((await app.inject('/artwork')).statusCode, 204);
  await writeFile(`${dir}/cover.png`, png);
  const first = await app.inject('/artwork');
  assert.equal(first.statusCode, 200);
  assert.deepEqual(first.rawPayload, png);
  assert.equal(first.headers['content-type'], 'image/png');
  assert.equal((await app.inject({ url: '/artwork', headers: { 'if-none-match': first.headers.etag } })).statusCode, 304);
  const head = await app.inject({ method: 'HEAD', url: '/artwork' });
  assert.equal(head.headers.etag, first.headers.etag);
  assert.equal(head.rawPayload.length, 0);
  assert.equal(Number(head.headers['content-length']), png.length);
  await writeFile(`${dir}/cover.png`, Buffer.concat([png, Buffer.alloc(MAX_ARTWORK_BYTES)]));
  assert.equal((await app.inject('/artwork')).statusCode, 204);
  await rm(`${dir}/cover.png`);
  await writeFile(`${outside}/cover.png`, png);
  await symlink(`${outside}/cover.png`, `${dir}/cover.png`);
  assert.equal((await app.inject('/artwork')).statusCode, 204);
});

test('summary pages freeze ordering and metadata, scope cursors and survive restart', (t) => {
  const { db, repo } = setup(t);
  const entries = Array.from({ length: 450 }, (_, index) => ({ id: String(index), name: `Folder ${index}` }));
  const first = repo.summaries.create(1, 'folders', 'parent', entries, 200);
  entries[200].name = 'Changed after snapshot';
  const reopened = createMobileRepository(db);
  const second = reopened.summaries.page(1, 'folders', 'parent', first.nextCursor, 200);
  const last = reopened.summaries.page(1, 'folders', 'parent', second.nextCursor, 200);
  assert.equal(second.entries[0].name, 'Folder 200');
  assert.equal(first.entryCount, 450);
  assert.deepEqual([...first.entries, ...second.entries, ...last.entries].map(x => x.id), entries.map(x => x.id));
  assert.equal(last.nextCursor, null);
  for (const [user, kind, ref] of [[2, 'folders', 'parent'], [1, 'collections', 'parent'], [1, 'folders', 'other']]) {
    assert.throws(() => reopened.summaries.page(user, kind, ref, first.nextCursor, 200), { code: 'NOT_FOUND' });
  }
  assert.throws(() => reopened.summaries.page(1, 'folders', 'parent', first.nextCursor, 201), { code: 'INVALID_REQUEST' });
  assert.throws(() => reopened.summaries.page(1, 'folders', 'parent', 'malformed', 200), { code: 'INVALID_CURSOR' });
  db.prepare('UPDATE mobile_summary_snapshots SET created_at=0 WHERE id=?').run(first.snapshotId);
  assert.throws(() => reopened.summaries.page(1, 'folders', 'parent', first.nextCursor, 200), { code: 'SNAPSHOT_EXPIRED' });
  reopened.summaries.create(1, 'collections', '', [], 200);
  assert.throws(() => reopened.summaries.page(1, 'folders', 'parent', first.nextCursor, 200), { code: 'SNAPSHOT_EXPIRED' });
  assert.equal(db.prepare('SELECT count(*) AS n FROM mobile_summary_entries WHERE snapshot_id=?').get(first.snapshotId).n, 0);
});

test('collection entry pages freeze their header revision with tracks, including empty collections', (t) => {
  const { repo } = setup(t);
  const header = { id: 7, name: 'Original', revision: 4 };
  const first = repo.summaries.create(1, 'collectionEntries', '7', [{ trackId: 'a' }, { trackId: 'b' }], 1, header);
  header.revision = 5; header.name = 'Later name';
  const next = repo.summaries.page(1, 'collectionEntries', '7', first.nextCursor, 1);
  assert.deepEqual(next.metadata, { id: 7, name: 'Original', revision: 4 });
  assert.deepEqual(next.entries, [{ trackId: 'b' }]);
  const empty = repo.summaries.create(1, 'collectionEntries', '7', [], 200, header);
  assert.equal(empty.metadata.revision, 5);
  assert.equal(empty.entryCount, 0);
  assert.equal(empty.nextCursor, null);
  assert.throws(() => repo.summaries.page(1, 'collectionEntries', '8', first.nextCursor, 1), { code: 'NOT_FOUND' });
});

test('a removed known folder returns not-found for browsing and playback snapshots', async (t) => {
  const { repo } = setup(t);
  const { default: Fastify } = await import('fastify');
  const { registerMobileRoutes } = await import('../dist/mobile/routes.js');
  const { mkdtemp, rm } = await import('node:fs/promises');
  const dir = await mkdtemp('/tmp/shumi-removed-folder-');
  t.after(() => rm(dir, { recursive: true, force: true }));
  const id = repo.identity('folder', `${dir}/removed`);
  const app = Fastify();
  t.after(() => app.close());
  registerMobileRoutes({ app, libraryIndex: { mobile: repo, getMusicRoots: () => [{ path: dir }] }, auth: { getAuthenticatedUser: () => ({ id: 1 }) } });
  const browsing = await app.inject(`/api/mobile/v1/folders?parent=${id}&limit=200`);
  const playback = await app.inject({ method: 'POST', url: '/api/mobile/v1/contexts/snapshots', payload: { type: 'folder', ref: id } });
  for (const response of [browsing, playback]) {
    assert.equal(response.statusCode, 404);
    assert.equal(response.json().code, 'NOT_FOUND');
  }
});
