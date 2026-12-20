import test from 'node:test';
import assert from 'node:assert/strict';
import { mapPlayback, progressAt, formatTime, contextLabelSource, upNext, mapSearch, nextRepeat, editablePlaylists } from '../public/js/state.js';

const trackJson = {
  is_playing: true,
  progress_ms: 1000,
  currently_playing_type: 'track',
  device: { id: 'D1', name: 'iPhone' },
  context: { uri: 'spotify:playlist:P1', type: 'playlist' },
  item: {
    type: 'track', uri: 'spotify:track:T1', name: 'Midnight Highway', duration_ms: 232000,
    artists: [{ name: 'A' }, { name: 'B' }], album: { name: 'Night Album', uri: 'spotify:album:AL' },
  },
};

test('mapPlayback(null) is null', () => {
  assert.equal(mapPlayback(null, 0), null);
});

test('maps a track', () => {
  const pb = mapPlayback(trackJson, 5000);
  assert.deepEqual(pb, {
    kind: 'track', uri: 'spotify:track:T1', title: 'Midnight Highway', artist: 'A, B', albumName: 'Night Album',
    isPlaying: true, progressMs: 1000, durationMs: 232000, fetchedAt: 5000,
    deviceId: 'D1', deviceName: 'iPhone', contextUri: 'spotify:playlist:P1', contextType: 'playlist', shuffle: false, repeat: 'off',
  });
});

test('maps an episode using show name', () => {
  const pb = mapPlayback({
    is_playing: false, progress_ms: 0, currently_playing_type: 'episode', device: { id: 'D', name: 'iPhone' },
    item: { type: 'episode', uri: 'spotify:episode:E', name: 'Ep 1', duration_ms: 60000, show: { name: 'The Show' } },
  }, 0);
  assert.equal(pb.kind, 'episode');
  assert.equal(pb.artist, 'The Show');
  assert.equal(pb.title, 'Ep 1');
});

test('ad with null item does not throw and has uri null', () => {
  const pb = mapPlayback({ is_playing: true, progress_ms: 0, currently_playing_type: 'ad', device: { id: 'D', name: 'X' }, item: null }, 0);
  assert.equal(pb.kind, 'ad');
  assert.equal(pb.uri, null);
  assert.equal(pb.title, 'Advertisement');
  assert.equal(pb.durationMs, 0);
});

test('unknown type with null item gives empty title', () => {
  const pb = mapPlayback({ is_playing: false, progress_ms: 0, currently_playing_type: 'unknown', device: null, item: null }, 0);
  assert.equal(pb.kind, 'unknown');
  assert.equal(pb.title, '');
  assert.equal(pb.deviceName, null);
});

test('progressAt advances while playing and clamps at duration; frozen when paused', () => {
  const pb = mapPlayback(trackJson, 5000);
  assert.equal(progressAt(pb, 7000), 3000);
  assert.equal(progressAt(pb, 5000 + 10_000_000), 232000);
  assert.equal(progressAt({ ...pb, isPlaying: false }, 9000), 1000);
});

test('formatTime', () => {
  assert.equal(formatTime(0), '0:00');
  assert.equal(formatTime(98000), '1:38');
  assert.equal(formatTime(3725000), '1:02:05');
  assert.equal(formatTime(-5), '0:00');
});

test('contextLabelSource', () => {
  const pb = mapPlayback(trackJson, 0);
  assert.deepEqual(contextLabelSource(pb), { type: 'playlist', id: 'P1' });
  assert.deepEqual(contextLabelSource({ ...pb, contextUri: 'spotify:album:AL' }), { type: 'album', label: 'Night Album' });
  assert.deepEqual(contextLabelSource({ ...pb, contextUri: 'spotify:artist:AR' }), { type: 'artist', id: 'AR' });
  assert.deepEqual(contextLabelSource({ ...pb, contextUri: 'spotify:user:bob:collection' }), { type: 'liked', label: 'Liked Songs' });
  assert.equal(contextLabelSource({ ...pb, contextUri: null }), null);
  assert.equal(contextLabelSource(null), null);
});

test('upNext returns first two', () => {
  const q = { queue: [
    { name: 'S1', artists: [{ name: 'X' }] },
    { name: 'E1', show: { name: 'Pod' } },
    { name: 'S3', artists: [{ name: 'Z' }] },
  ] };
  assert.deepEqual(upNext(q), [{ title: 'S1', artist: 'X' }, { title: 'E1', artist: 'Pod' }]);
  assert.deepEqual(upNext(null), []);
});

test('mapSearch skips null playlist items and picks image', () => {
  const img = [{ url: 'big', width: 640 }, { url: 'mid', width: 300 }, { url: 'small', width: 64 }];
  const r = mapSearch({
    tracks: { items: [{ uri: 'spotify:track:1', name: 'Night Drive', artists: [{ name: 'Chromatics' }], album: { uri: 'spotify:album:9', images: img } }] },
    albums: { items: [{ uri: 'spotify:album:2', name: 'Alb', artists: [{ name: 'Y' }], images: [] }] },
    playlists: { items: [null, { uri: 'spotify:playlist:3', name: 'Mix', owner: { display_name: 'me' }, images: [{ url: 'only', width: null }] }] },
    artists: { items: [{ uri: 'spotify:artist:4', name: 'Band', images: img }] },
  });
  assert.deepEqual(r.songs, [{ uri: 'spotify:track:1', title: 'Night Drive', subtitle: 'Song · Chromatics', image: 'small', albumUri: 'spotify:album:9' }]);
  assert.equal(r.albums[0].image, null);
  assert.equal(r.albums[0].subtitle, 'Album · Y');
  assert.equal(r.playlists.length, 1);
  assert.equal(r.playlists[0].image, 'only');
  assert.equal(r.artists[0].subtitle, 'Artist');
  assert.deepEqual(mapSearch({}), { songs: [], albums: [], playlists: [], artists: [] });
});

test('mapPlayback reads shuffle and repeat, defaulting to off', () => {
  const pb = mapPlayback({ is_playing: true, shuffle_state: true, repeat_state: 'track', item: { type: 'track', name: 'x' } }, 0);
  assert.equal(pb.shuffle, true);
  assert.equal(pb.repeat, 'track');
  const bare = mapPlayback({ item: { type: 'track', name: 'x' } }, 0);
  assert.equal(bare.shuffle, false);
  assert.equal(bare.repeat, 'off');
});

test('nextRepeat cycles off -> context -> track -> off', () => {
  assert.equal(nextRepeat('off'), 'context');
  assert.equal(nextRepeat('context'), 'track');
  assert.equal(nextRepeat('track'), 'off');
  assert.equal(nextRepeat(undefined), 'context');
});

test('editablePlaylists keeps own and collaborative playlists, drops others and nulls', () => {
  const items = [
    { id: 'a', name: 'Mine', owner: { id: 'me' } },
    { id: 'b', name: 'Theirs', owner: { id: 'other' } },
    { id: 'c', name: 'Shared', owner: { id: 'other' }, collaborative: true },
    null,
  ];
  assert.deepEqual(editablePlaylists(items, 'me').map(p => p.id), ['a', 'c']);
});

