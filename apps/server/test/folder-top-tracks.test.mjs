import assert from 'node:assert/strict';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { mkdtemp, mkdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { initializeDatabase } from '../dist/library/db.js';
import {
  calculatePersonalTopScore,
  createRecentRepository,
  resolvePersonalTopCelebration,
} from '../dist/library/recent-repository.js';
import { createScanner } from '../dist/library/scanner.js';
import { createTrackRepository } from '../dist/library/track-repository.js';
import {
  matchExternalTopTracks,
  isMusicRootFolder,
  resolveMusicRootArtistFolder,
  resolveFolderTopTracks,
  selectDeezerArtistChart,
} from '../dist/server/folder-top-tracks-service.js';

function track(index, artist = 'P!nk', title = `Track ${index}`) {
  return {
    name: `${title}.mp3`,
    path: `/music/Pink/Album/${String(index).padStart(2, '0')} ${title}.mp3`,
    title,
    artist,
    album: 'Album',
    genre: null,
    year: null,
    durationLabel: null,
  };
}

function chart(items) {
  return {
    artistKey: 'p nk',
    artistName: 'P!nk',
    artistMbid: 'fake-mbid',
    status: 'ready',
    tracks: items,
    fetchedAt: new Date(0).toISOString(),
    expiresAt: new Date(86400000).toISOString(),
    error: null,
  };
}

test('only treats the first folder level inside a music root as an artist', () => {
  const roots = [{ path: '/music', label: 'Music' }];
  assert.equal(resolveMusicRootArtistFolder('/music/P!nk', roots, []), 'P!nk');
  assert.equal(resolveMusicRootArtistFolder('/music', roots, []), null);
  assert.equal(resolveMusicRootArtistFolder('/music/P!nk/Album', roots, []), null);
  assert.equal(resolveMusicRootArtistFolder('/music-other/P!nk', roots, []), null);
});

test('recognizes the music root before recursively loading its tracks', () => {
  const roots = [{ path: '/data/storage/music', label: 'music' }];
  assert.equal(isMusicRootFolder('/data/storage/music', roots), true);
  assert.equal(isMusicRootFolder('/data/storage/music/Korn', roots), false);
});

test('recognizes a nested artist folder from multiple album branches', () => {
  const roots = [{ path: '/library', label: 'Library' }];
  const tracks = [
    { ...track(1), path: '/library/music/Korn/Issues/01 Falling Away From Me.mp3' },
    { ...track(2), path: '/library/music/Korn/Untouchables/01 Here to Stay.mp3' },
  ];
  assert.equal(resolveMusicRootArtistFolder('/library/music/Korn', roots, tracks), 'Korn');
  assert.equal(resolveMusicRootArtistFolder('/library/music/Korn/Issues', roots, tracks), null);
});

test('disabled top tracks do not touch the library or external providers', async () => {
  const response = await resolveFolderTopTracks(1, '/music/Pink', {
    getAppStateValue: () => null,
  });
  assert.deepEqual(response, {
    folderPath: '/music/Pink',
    status: 'disabled',
    source: null,
    artistName: null,
    tracks: [],
    reason: null,
  });
});

test('matches external ranking to local tracks in chart order', () => {
  const localTracks = Array.from({ length: 12 }, (_, index) => track(index, 'Inconsistent tag'));
  const externalTracks = Array.from({ length: 10 }, (_, index) => ({
    title: `Track ${9 - index}`,
    artistName: 'P!nk',
    recordingMbid: `recording-${index}`,
  }));

  const result = matchExternalTopTracks(chart(externalTracks), localTracks);
  assert.deepEqual(result.map((item) => item.title), externalTracks.map((item) => item.title));
});

test('returns a partial external chart instead of requiring ten matches', () => {
  const localTracks = [track(1), track(2), track(3)];
  const externalTracks = [1, 2, 3].map((index) => ({
    title: `Track ${index}`,
    artistName: 'P!nk',
    recordingMbid: `recording-${index}`,
  }));
  assert.equal(matchExternalTopTracks(chart(externalTracks), localTracks).length, 3);
});

test('matches numbered filenames and version suffixes when title tags are unusable', () => {
  const localTrack = {
    ...track(1, null, 'Unknown'),
    name: '01 - Freak on a Leash (album version).flac',
  };
  const result = matchExternalTopTracks(chart([{
    title: 'Freak on a Leash',
    artistName: 'Korn',
    recordingMbid: 'recording-1',
  }]), [localTrack]);
  assert.equal(result.length, 1);
});

test('selects the Deezer artist whose chart matches local files instead of the first namesake', () => {
  const candidates = [
    {
      artistId: 240940521,
      artistName: 'Korn',
      fanCount: 59,
      tracks: [{ title: 'Unrelated Song', artistName: 'Korn', recordingMbid: null }],
    },
    {
      artistId: 1327,
      artistName: 'KoЯn',
      fanCount: 2622401,
      tracks: [
        { title: 'Freak on a Leash', artistName: 'KoЯn', recordingMbid: null },
        { title: 'Blind', artistName: 'KoЯn', recordingMbid: null },
      ],
    },
  ];
  const localTracks = [
    track(1, 'Korn', 'Freak on a Leash'),
    track(2, 'Korn', 'Blind'),
  ];
  assert.equal(selectDeezerArtistChart(candidates, localTracks)?.artistId, 1327);
});

test('does not guess unrelated local titles', () => {
  const result = matchExternalTopTracks(chart([{
    title: 'Completely Different',
    artistName: 'P!nk',
    recordingMbid: null,
  }]), [track(1)]);
  assert.deepEqual(result, []);
});

test('personal ranking is recursive and isolated by user', () => {
  const db = new DatabaseSync(':memory:');
  initializeDatabase(db);
  const insertTrack = db.prepare(`
    INSERT INTO tracks (
      path, parent_path, file_name, title, artist, album, genre, year, duration_label,
      stream_path, artwork_path, start_offset_seconds, end_offset_seconds,
      file_size, mtime_ms, indexed_at
    ) VALUES (?, ?, ?, ?, ?, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, 1, 1, ?)
  `);
  const first = track(1, 'P!nk', 'First');
  const second = { ...track(2, 'P!nk', 'Second'), path: '/music/Pink/Deep/Second.mp3' };
  const sibling = { ...track(3, 'P!nk', 'Sibling'), path: '/music/Pinkish/Sibling.mp3' };
  for (const item of [first, second, sibling]) {
    insertTrack.run(
      item.path,
      item.path.slice(0, item.path.lastIndexOf('/')),
      item.name,
      item.title,
      item.artist,
      new Date().toISOString(),
    );
  }

  const recent = createRecentRepository(db);
  recent.addHistoryEntry(1, first);
  recent.addHistoryEntry(1, second);
  recent.addHistoryEntry(1, second);
  recent.addHistoryEntry(1, sibling);
  recent.addHistoryEntry(2, first);
  recent.addHistoryEntry(2, first);
  recent.addHistoryEntry(2, first);

  assert.deepEqual(
    recent.getTopPlayedTracks(1, '/music/Pink', 10).map((item) => item.title),
    ['Second', 'First'],
  );
  db.close();
});

test('personal ranking lets a recent listen overtake an old daily favorite', () => {
  const now = Date.parse('2026-09-18T12:00:00.000Z');
  const recentListen = calculatePersonalTopScore([
    { count: 1, lastPlayedAt: '2026-09-18T10:00:00.000Z' },
  ], now);
  const oldFavorite = calculatePersonalTopScore([
    { count: 100, lastPlayedAt: '2026-03-22T12:00:00.000Z' },
  ], now);

  assert.ok(recentListen > oldFavorite);
});

test('personal ranking gives diminishing returns to repeats within one day', () => {
  const now = Date.parse('2026-09-18T12:00:00.000Z');
  const oneListen = calculatePersonalTopScore([
    { count: 1, lastPlayedAt: '2026-09-18T12:00:00.000Z' },
  ], now);
  const tenListens = calculatePersonalTopScore([
    { count: 10, lastPlayedAt: '2026-09-18T12:00:00.000Z' },
  ], now);

  assert.ok(tenListens > oneListen);
  assert.ok(tenListens < oneListen * 4);
});

test('personal top celebration only reacts to meaningful ranking changes', () => {
  assert.equal(resolvePersonalTopCelebration(null, { plays: 1, position: 24, score: 1 }), 0);
  assert.equal(
    resolvePersonalTopCelebration({ plays: 3, position: 12, score: 2.8 }, { plays: 3, position: 9, score: 3.5 }),
    3,
  );
  assert.equal(
    resolvePersonalTopCelebration({ plays: 3, position: 7, score: 5 }, { plays: 3, position: 6, score: 5.4 }),
    2,
  );
  assert.equal(
    resolvePersonalTopCelebration({ plays: 3, position: 4, score: 12 }, { plays: 3, position: 4, score: 12.4 }),
    0,
  );
});

test('background scan preserves unchanged indexed tracks and prunes removed folders', async () => {
  const root = await mkdtemp(join(tmpdir(), 'shumi-index-'));
  const album = join(root, 'Artist', 'Album');
  const removedAlbum = join(root, 'Removed', 'Album');
  await mkdir(album, { recursive: true });
  const trackPath = join(album, 'Song.mp3');
  await writeFile(trackPath, 'not parsed because the index state matches');
  const trackState = await stat(trackPath);

  const db = new DatabaseSync(':memory:');
  initializeDatabase(db);
  const insertTrack = db.prepare(`
    INSERT INTO tracks (
      path, parent_path, file_name, title, artist, album, genre, year, duration_label,
      stream_path, artwork_path, start_offset_seconds, end_offset_seconds,
      file_size, mtime_ms, indexed_at
    ) VALUES (?, ?, ?, ?, ?, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, ?, ?, ?)
  `);
  insertTrack.run(
    trackPath, album, 'Song.mp3', 'Persisted title', 'Artist',
    trackState.size, trackState.mtimeMs, new Date().toISOString(),
  );
  insertTrack.run(
    join(removedAlbum, 'Gone.mp3'), removedAlbum, 'Gone.mp3', 'Gone', 'Removed',
    1, 1, new Date().toISOString(),
  );
  const markFolder = db.prepare('INSERT INTO scanned_folders (path, last_scanned_at) VALUES (?, ?)');
  const indexedAt = new Date().toISOString();
  markFolder.run(album, indexedAt);
  markFolder.run(removedAlbum, indexedAt);

  const tracks = createTrackRepository(db);
  const scanner = createScanner(db, {
    getTracksByFolder: tracks.getTracksByFolder,
    getMusicRoots: () => [{ path: root, label: 'Music' }],
  });
  scanner.startBackgroundScan([root]);
  while (scanner.getRescanStatus().active) {
    await new Promise((resolve) => setTimeout(resolve, 5));
  }

  assert.equal(tracks.getTrackByPath(trackPath)?.title, 'Persisted title');
  assert.equal(tracks.getTrackByPath(join(removedAlbum, 'Gone.mp3')), null);
  db.close();
  await rm(root, { recursive: true });
});

test('root cleanup treats special characters and case literally and respects segment boundaries', () => {
  const db = new DatabaseSync(':memory:');
  try {
    initializeDatabase(db);
    const scanner = createScanner(db, { getTracksByFolder: () => [], getMusicRoots: () => [] });
    const root = '/music/A_%\\🎵';
    const folders = [root, root+'/sub', root+'2', root.toLowerCase(), '/music/Abc\\🎵'];
    for (const folder of folders) {
      db.prepare('INSERT INTO scanned_folders VALUES (?,?)').run(folder, 'now');
      db.prepare("INSERT INTO tracks(path,parent_path,file_name,title,file_size,mtime_ms,indexed_at) VALUES(?,?,'a.mp3','A',1,0,'t')").run(folder+'/a.mp3', folder);
    }
    scanner.clearRootIndex(root+'/');
    for (const [table, column] of [['scanned_folders','path'], ['tracks','parent_path']]) {
      assert.deepEqual(db.prepare(`SELECT ${column} AS p FROM ${table} ORDER BY p`).all().map(row=>row.p), folders.slice(2).sort());
    }
  } finally { db.close(); }
});

test('heart reminder requires three qualified listens by the same user to the same track', () => {
  const db = new DatabaseSync(':memory:');
  try {
    initializeDatabase(db);
    const recent = createRecentRepository(db);
    const song = track(1);
    function listen(user, item) {
      const before = recent.getPersonalTopStanding(user, item.path);
      recent.addHistoryEntry(user,item);
      return resolvePersonalTopCelebration(before, recent.getPersonalTopStanding(user,item.path));
    }
    assert.equal(listen(1,song),0);
    assert.equal(listen(1,song),0);
    assert.equal(listen(2,song),0);
    assert.equal(listen(1,track(2)),0);
    assert.ok(listen(1,song)>0);
  } finally { db.close(); }
});
