import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, writeFile, readFile, open, rm } from 'node:fs/promises';
import { MediaCache } from '../dist/mobile/media-cache.js';

async function fixture(t, budget=24) {
  const dir=await mkdtemp('/tmp/shumi-cache-test-');
  const cache=new MediaCache(budget);
  t.after(async () => { await cache.close(); await rm(dir,{recursive:true,force:true}); });
  async function source(name, value) { const path=`${dir}/${name}`; await writeFile(path,value); const file=await open(path,'r'); t.after(()=>file.close()); return {path,file}; }
  return { cache, source };
}

test('cached bytes remain immutable when source is edited; new revision has independent validated bytes', async t => {
  const {cache,source}=await fixture(t);
  const original=await source('track','original');
  const old=await cache.acquire(original.file);
  await writeFile(original.path,'changed!');
  const next=await cache.acquire(original.file);
  assert.equal(await readFile(old.path,'utf8'),'original');
  assert.equal(await readFile(next.path,'utf8'),'changed!');
  assert.notEqual(old.sha256,next.sha256);
  assert.equal(cache.stats().bytes,16);
  old.release(); next.release();
});

test('concurrent requests share one copy, leases prevent eviction and unused bytes stay within budget', async t => {
  const {cache,source}=await fixture(t,12);
  const first=await source('one','12345678'), second=await source('two','abcdefgh');
  const [a,b]=await Promise.all([cache.acquire(first.file),cache.acquire(first.file)]);
  assert.equal(a.path,b.path); assert.equal(cache.stats().builds,1);
  a.release();
  await assert.rejects(cache.acquire(second.file),{code:'MEDIA_CACHE_BUSY'});
  assert.equal(await readFile(b.path,'utf8'),'12345678');
  b.release();
  const c=await cache.acquire(second.file);
  assert.equal(cache.stats().bytes,8); assert.equal(cache.stats().reserved,0);
  await assert.rejects(readFile(a.path),{code:'ENOENT'});
  c.release();
});

test('oversized resources fail before allocating cache storage', async t => {
  const {cache,source}=await fixture(t,4);
  const file=await source('large','12345');
  await assert.rejects(cache.acquire(file.file),{code:'MEDIA_CACHE_LIMIT'});
  assert.equal(cache.stats().bytes,0); assert.equal(cache.stats().reserved,0);
});

test('external temporary-directory cleanup rebuilds cached bytes instead of keeping a stale path', async t => {
  const {cache,source}=await fixture(t);
  const file=await source('track','original');
  const before=await cache.acquire(file.file); before.release();
  const {dirname}=await import('node:path');
  await rm(dirname(before.path),{recursive:true,force:true});
  const rebuilt=await cache.acquire(file.file);
  assert.equal(await readFile(rebuilt.path,'utf8'),'original');
  assert.equal(rebuilt.sha256,before.sha256);
  assert.equal(cache.stats().bytes,8);
  rebuilt.release();
});
