import assert from 'node:assert/strict';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { initializeDatabase } from '../dist/library/db.js';
import { createScanner } from '../dist/library/scanner.js';
import { createTrackRepository } from '../dist/library/track-repository.js';
import { openMedia, readOpenedMetadata } from '../dist/library/media-files.js';

test('folder indexing retains readable metadata and embedded artwork alongside a truncated file', async t => {
  const root = await mkdtemp(join(tmpdir(), 'shumi-metadata-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await cp(new URL('./fixtures/metadata/', import.meta.url), root, { recursive: true });
  const path = join(root, 'tone.mp3');
  await writeFile(join(root, 'broken.flac'), (await readFile(join(root, 'pulse.flac'))).subarray(0, 3));
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  initializeDatabase(db);
  const scanner = createScanner(db, {
    getMusicRoots: () => [{ path: root }],
    getTracksByFolder: createTrackRepository(db).getTracksByFolder,
  });
  const tracks = await scanner.ensureFolderIndexed(root);
  assert.deepEqual(Object.fromEntries(tracks.map(track => [track.name, track.title])), {
    'broken.flac': 'broken', 'no-tags.mp3': 'no tags', 'pulse.flac': 'Pulse', 'tone.mp3': 'Tone',
  });
  assert.equal(tracks.find(track => track.name === 'pulse.flac').artist, 'Shumi');
  const source = await openMedia(path, [root]);
  try {
    const { common } = await readOpenedMetadata(source.handle, path);
    assert.equal(common.picture[0].format, 'image/png');
    assert.deepEqual(Buffer.from(common.picture[0].data).subarray(0, 8), Buffer.from('89504e470d0a1a0a', 'hex'));
  } finally {
    await source.handle.close();
  }
});
