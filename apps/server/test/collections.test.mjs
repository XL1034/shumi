import assert from 'node:assert/strict';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { createCollectionRepository } from '../dist/library/collection-repository.js';
import { initializeDatabase } from '../dist/library/db.js';

function track(index) {
  return {
    name: `Track ${index}.mp3`,
    path: `/music/Track ${index}.mp3`,
    title: `Track ${index}`,
    artist: 'Artist',
    album: 'Album',
    genre: null,
    year: null,
    durationLabel: null,
  };
}

function createRepository() {
  const db = new DatabaseSync(':memory:');
  initializeDatabase(db);
  const insertUser = db.prepare(`
    INSERT INTO users (id, username, password_hash, salt, is_admin, created_at, updated_at)
    VALUES (?, ?, 'hash', 'salt', 0, ?, ?)
  `);
  const timestamp = new Date(0).toISOString();
  insertUser.run(1, 'user-one', timestamp, timestamp);
  insertUser.run(2, 'user-two', timestamp, timestamp);
  return { db, repository: createCollectionRepository(db) };
}

test('reorders collection tracks using source-list insertion gaps', () => {
  const { db, repository } = createRepository();

  try {
    const collection = repository.createCollection(1, 'Mix', [track(1), track(2), track(3)]);

    assert.deepEqual(
      repository.reorderCollectionTrack(1, collection.id, track(3).path, 0)?.tracks.map(({ path }) => path),
      [track(3).path, track(1).path, track(2).path],
    );
    assert.deepEqual(
      repository.reorderCollectionTrack(1, collection.id, track(3).path, 3)?.tracks.map(({ path }) => path),
      [track(1).path, track(2).path, track(3).path],
    );
    assert.deepEqual(
      repository.reorderCollectionTrack(1, collection.id, track(2).path, 1)?.tracks.map(({ path }) => path),
      [track(1).path, track(2).path, track(3).path],
    );
  } finally {
    db.close();
  }
});

test('reorders favorites and preserves their stored path order', () => {
  const { db, repository } = createRepository();

  try {
    repository.addFavorite(1, track(1));
    repository.addFavorite(1, track(2));
    repository.addFavorite(1, track(3));
    const favorites = repository.getCollections(1).find(({ systemKey }) => systemKey === 'favorites');

    assert.ok(favorites);
    repository.reorderCollectionTrack(1, favorites.id, track(1).path, 0);
    assert.deepEqual(repository.getFavoriteTrackPaths(1), [track(1).path, track(3).path, track(2).path]);
  } finally {
    db.close();
  }
});

test('does not reorder another user collection or an unknown track', () => {
  const { db, repository } = createRepository();

  try {
    const collection = repository.createCollection(1, 'Private', [track(1), track(2)]);

    assert.equal(repository.reorderCollectionTrack(2, collection.id, track(1).path, 2), null);
    assert.equal(repository.reorderCollectionTrack(1, collection.id, '/missing.mp3', 0), null);
    assert.deepEqual(
      repository.getCollection(1, collection.id)?.tracks.map(({ path }) => path),
      [track(1).path, track(2).path],
    );
  } finally {
    db.close();
  }
});
