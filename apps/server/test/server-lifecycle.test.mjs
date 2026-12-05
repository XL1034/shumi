import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as delay } from 'node:timers/promises';

test('bootstrap rotates before setup, accepts one administrator and preserves login across graceful restarts', { timeout: 20000 }, async t => {
  const dir = await mkdtemp('/tmp/shumi-lifecycle-');
  await mkdir(dir + '/music');
  const reservation = createServer();
  reservation.listen(0, '127.0.0.1');
  await once(reservation, 'listening');
  const port = reservation.address().port;
  await new Promise(resolve => reservation.close(resolve));
  let child;
  let output;
  t.after(async () => {
    if (child && child.exitCode === null && child.signalCode === null) {
      const exited = once(child, 'exit');
      child.kill('SIGKILL');
      await exited;
    }
    await rm(dir, { recursive: true, force: true });
  });
  async function start() {
    output = '';
    child = spawn(process.execPath, [new URL('../dist/cli.js', import.meta.url).pathname], {
      env: { ...process.env, SHUMI_HOST: '127.0.0.1', SHUMI_PORT: String(port), SHUMI_DATA_DIR: dir + '/data', SHUMI_MUSIC_ROOTS: dir + '/music' },
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    child.stdout.on('data', data => { output += data; });
    for (let i = 0; i < 250 && !output.includes('shumi listening'); i++) await delay(10);
    assert.ok(output.includes('shumi listening'), 'server started');
    return output.match(/Shumi bootstrap token: ([a-f0-9]{64})/)?.[1];
  }
  async function stop(signal) {
    const exited = once(child, 'exit');
    child.kill(signal);
    child.kill(signal);
    assert.deepEqual(await exited, [0, null]);
    assert.equal(output.split('Shumi stopped').length, 2);
  }
  const credentials = { username: 'operator', password: 'fixture-password' };
  const request = (route, body) => fetch(`http://127.0.0.1:${port}/api/auth/${route}`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
  const first = await start();
  assert.ok(first);
  await stop('SIGINT');
  const current = await start();
  assert.ok(current && first !== current);
  for (const token of [undefined, 'incorrect', first]) {
    const denied = await request('bootstrap', { ...credentials, bootstrapToken: token });
    assert.equal(denied.status, 403);
    assert.equal((await denied.text()).includes(current), false);
  }
  const body = { ...credentials, bootstrapToken: current };
  const attempts = await Promise.all([request('bootstrap', body), request('bootstrap', { ...body, username: 'second' })]);
  assert.deepEqual(attempts.map(r => r.status).sort(), [200, 409]);
  assert.equal((await request('bootstrap', body)).status, 409);
  await stop('SIGTERM');
  assert.equal(await start(), undefined);
  const username = attempts[0].status === 200 ? credentials.username : 'second';
  assert.equal((await request('login', { ...credentials, username })).status, 200);
  await stop('SIGTERM');
  const db = new DatabaseSync(dir + '/data/library.sqlite', { readOnly: true });
  try {
    assert.equal(db.prepare('SELECT count(*) n FROM users WHERE is_admin=1').get().n, 1);
    assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
  } finally { db.close(); }
});
