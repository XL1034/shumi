import assert from 'node:assert/strict';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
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
 const db = new DatabaseSync(':memory:'); initializeDatabase(db);
 const users=createUserRepository(db), mobile=createMobileRepository(db);
 const sync=createMobileSyncRepository(db,createCollectionRepository(db),createRecentRepository(db),createTrackRepository(db),mobile);
 const access=createMobileAccess(db,mobile.serverInstanceId);
 const user=users.createUser('user','hash','salt',false), admin=users.createUser('admin','hash','salt',true);
 for(const [owner,token] of [[user,'phone-token'],[user,'other-token'],[admin,'admin-token']])
  users.saveAuthSession({sessionId:token,userId:owner.id,sessionVersion:owner.sessionVersion,expiresAt:Date.now()+60000});
 access.bind('phone-token',user.id,'phone'); access.bind('other-token',user.id,'other');
 const library={...users,...createSettingsRepository(db),mobile,mobileSync:sync,mobileAccess:access};
 const app=Fastify(); await registerCookiePlugin(app); const auth=createAuthContext(library);auth.registerAuthGuard(app);registerMobileRoutes({app,libraryIndex:library,auth});
 t.after(async()=>{await app.close();db.close()});
 const request=(token='phone-token',url='/api/mobile/v1/devices')=>app.inject({url,cookies:{shumi_session:token}});
 return {db,users,user,admin,mobile,sync,access,app,auth,request};
}
test('explicit session revocation survives restart; unknown and expired credentials do not prove revocation',async t=>{
 const {db,users,user,mobile,access,auth,request}=await fixture(t);
 auth.destroyUserSessions(user.id);
 assert.equal(users.getAuthSession('phone-token'),null);
 const response=await request();assert.equal(response.statusCode,403);assert.equal(response.json().code,'ACCESS_REVOKED');
 assert.equal(response.json().details.scope,'session');assert.equal(response.json().details.userId,user.id);
 assert.equal(createMobileAccess(db,mobile.serverInstanceId).revoked('phone-token').scope,'session');
 assert.equal((await request('unknown')).statusCode,401);
 users.saveAuthSession({sessionId:'expired',userId:user.id,sessionVersion:user.sessionVersion,expiresAt:1});
 assert.equal((await request('expired')).json().code,'SESSION_EXPIRED');
 assert.equal(access.revoked('expired'),undefined);
 assert.equal(db.prepare('SELECT token_hash FROM revoked_session_tombstones').get().token_hash.length,64);
 assert.equal(db.prepare('SELECT data FROM revoked_session_tombstones').get().data.includes('phone-token'),false);
});
test('device revocation blocks only bound device and account revocation upgrades old tombstones',async t=>{
 const {user,access,request}=await fixture(t);
 const first=access.revoke(user.id,'device','Lost phone',{deviceId:'phone'});
 assert.equal((await request()).json().details.scope,'device');
 assert.equal((await request('other-token')).statusCode,200);
 assert.throws(()=>access.bind('replacement',user.id,'phone'),{code:'ACCESS_REVOKED'});
 const account=access.revoke(user.id,'account','Account removed');assert.ok(account.revision>first.revision);
 assert.equal((await request()).json().details.scope,'account');
 assert.equal((await request('other-token')).json().details.scope,'account');
});
test('track revocation has scoped change-feed details and blocks bytes without invalidating session',async t=>{
 const {user,mobile,access,app,request}=await fixture(t);
 const id=mobile.identity('track','/music/private.mp3');
 const denied=await app.inject({method:'POST',url:'/api/mobile/v1/admin/access/revocations',cookies:{shumi_session:'phone-token'},payload:{userId:user.id,scope:'tracks',reason:'No access',trackIds:[id]}});
 assert.equal(denied.statusCode,403);assert.deepEqual(access.all(user.id),[]);
 const response=await app.inject({method:'POST',url:'/api/mobile/v1/admin/access/revocations',cookies:{shumi_session:'admin-token'},payload:{userId:user.id,scope:'tracks',reason:'No access',trackIds:[id]}});
 assert.equal(response.statusCode,200);
 const bytes=await request('phone-token',`/api/mobile/v1/tracks/${id}/content`);
 assert.equal(bytes.statusCode,403);assert.deepEqual(bytes.json().details.trackIds,[id]);
 assert.equal((await request()).statusCode,200);
 const changes=(await request('phone-token','/api/mobile/v1/changes')).json().changes;
 assert.deepEqual(changes.at(-1).details,response.json());
 const other=(await request('admin-token','/api/mobile/v1/changes')).json().changes;
 assert.equal(other.some(c=>c.kind==='access'),false);
});

test('web media serves in-root aliases and confines audio and folder artwork to configured roots', async t => {
  const { mkdtemp, mkdir, writeFile, rm, symlink } = await import('node:fs/promises');
  const { join } = await import('node:path');
  const { registerMediaRoutes } = await import('../dist/server/routes/media.js');
  const dir = await mkdtemp('/tmp/shumi-web-files-');
  t.after(() => rm(dir, { recursive: true, force: true }));
  const root = join(dir, 'music');
  const other = join(dir, 'music-other');
  await Promise.all([mkdir(root), mkdir(other)]);
  await writeFile(join(root, 'song.mp3'), 'audio');
  await writeFile(join(other, 'song.mp3'), 'fixture');
  await writeFile(join(other, 'cover.png'), 'fixture');
  await writeFile(join(root, 'settings.json'), '{}');
  await symlink(join(root, 'song.mp3'), join(root, 'alias.mp3'));
  await symlink(join(other, 'song.mp3'), join(root, 'link.mp3'));
  await symlink(join(other, 'cover.png'), join(root, 'cover.png'));
  const app = Fastify();
  t.after(() => app.close());
  registerMediaRoutes({ app, libraryIndex: { getMusicRoots: () => [{ path: root }] } });
  const request = (route, path) => app.inject({ url: route, query: { path } });
  for (const name of ['song.mp3', 'alias.mp3']) {
    assert.equal((await request('/api/stream/file', join(root, name))).body, 'audio');
  }
  for (const path of [join(other, 'song.mp3'), join(root, 'link.mp3'), join(root, 'absent.mp3'), join(root, 'settings.json'), 'song.mp3']) {
    const response = await request('/api/stream/file', path);
    assert.equal(response.statusCode, 404);
    assert.deepEqual(response.json(), { error: 'Track not found' });
  }
  assert.equal((await request('/api/artwork/file', join(root, 'song.mp3'))).statusCode, 204);
});

test('opened media keeps the authorized file identity after its directory entry is replaced', async t => {
  const { openMedia } = await import('../dist/library/media-files.js');
  const { mkdtemp, mkdir, writeFile, rename, symlink, rm } = await import('node:fs/promises');
  const dir = await mkdtemp('/tmp/shumi-open-media-');
  t.after(() => rm(dir, { recursive: true, force: true }));
  const root = dir + '/music';
  await mkdir(root);
  await writeFile(root + '/song.mp3', 'authorized');
  await writeFile(dir + '/other.mp3', 'fixture');
  const opened = await openMedia(root + '/song.mp3', [root]);
  assert.ok(opened);
  try {
    await rename(root + '/song.mp3', root + '/original.mp3');
    await symlink(dir + '/other.mp3', root + '/song.mp3');
    assert.equal(await opened.handle.readFile('utf8'), 'authorized');
    assert.equal(await openMedia(root + '/song.mp3', [root]), null);
  } finally { await opened.handle.close(); }
});

test('web audio ranges agree with the actual bytes and representation length', async t => {
  const { mkdtemp, writeFile, rm } = await import('node:fs/promises');
  const { registerMediaRoutes } = await import('../dist/server/routes/media.js');
  const root = await mkdtemp('/tmp/shumi-ranges-');
  t.after(() => rm(root,{recursive:true,force:true}));
  const bytes = Buffer.from(Array.from({length:160},(_,i)=>i));
  await writeFile(root+'/song.mp3',bytes);
  await writeFile(root+'/empty.mp3','');
  const app = Fastify();
  t.after(()=>app.close());
  registerMediaRoutes({app,libraryIndex:{getMusicRoots:()=>[{path:root}]}});
  for (const [range,status,start,end,file='song'] of [
    [undefined,200,0,159], ['bytes=0-31',206,0,31], ['bytes=7-12',206,7,12],
    ['bytes=100-',206,100,159], ['bytes=-32',206,128,159], ['bytes=-999',206,0,159],
    ['bytes=100-999',206,100,159], ['bytes=160-',416], ['bytes=-0',416],
    ['bytes=x-5',200,0,159], ['bytes=10-1',200,0,159], ['bytes=0-1,4-5',200,0,159],
    [undefined,200,0,-1,'empty'], ['bytes=0-',416,0,-1,'empty'],
  ]) {
    const size=file==='empty'?0:bytes.length;
    const r=await app.inject({url:'/api/stream/file',query:{path:root+'/'+file+'.mp3'},headers:range?{range}:{}});
    assert.equal(r.statusCode,status,range);
    assert.equal(r.headers['accept-ranges'],'bytes');
    assert.equal(r.headers['content-range'],status===206?`bytes ${start}-${end}/${size}`:status===416?`bytes */${size}`:undefined);
    const expected=status===416?Buffer.alloc(0):bytes.subarray(start,end+1);
    assert.deepEqual(r.rawPayload,expected);
    assert.equal(Number(r.headers['content-length']),expected.length);
  }
});

test('tag access reflects file permissions and PATCH rechecks the actual write', async t => {
  const { mkdtemp, copyFile, chmod, rm } = await import('node:fs/promises');
  const { registerContentRoutes } = await import('../dist/server/routes/content.js');
  const root = await mkdtemp('/tmp/shumi-tag-access-');
  t.after(() => rm(root,{recursive:true,force:true}));
  const path = root+'/song.mp3';
  await copyFile(new URL('./fixtures/metadata/tone.mp3', import.meta.url),path);
  const app = Fastify();
  t.after(()=>app.close());
  registerContentRoutes({app,auth:{requireAdmin:()=>({id:1})},libraryIndex:{
    getTrackByPath:()=>({path}), getMusicRoots:()=>[{path:root}], updateTrackTags:track=>track,
  }});
  const probe=()=>app.inject({url:'/api/tracks/tags',query:{path}});
  const write=()=>app.inject({method:'PATCH',url:'/api/tracks/tags',payload:{path,title:'Temporary title'}});
  assert.equal((await probe()).json().writable,true);
  const saved=await write();
  assert.equal(saved.statusCode,200);
  assert.equal(saved.json().track.title,'Temporary title');
  if (process.getuid?.() !== 0 && process.platform !== 'win32') {
    await chmod(path,0o444);
    assert.equal((await write()).statusCode,403);
    assert.equal((await probe()).json().writable,false);
  }
});
