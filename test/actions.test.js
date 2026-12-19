import test from 'node:test';
import assert from 'node:assert/strict';
import { playLiked } from '../public/js/actions.js';
import { ApiError, NoActiveDeviceError } from '../public/js/api.js';

function fakeApi({ collectionFails = false, collectionError } = {}) {
  const calls = [];
  return {
    calls,
    getMe: async () => { calls.push(['getMe']); return { id: 'bob' }; },
    getLikedTracks: async n => { calls.push(['getLikedTracks', n]); return { items: [{ track: { uri: 'spotify:track:1' } }, { track: { uri: 'spotify:track:2' } }, { track: null }] }; },
    play: async opts => {
      calls.push(['play', opts]);
      if (opts.contextUri && collectionFails) throw collectionError || new ApiError(400, 'Invalid context');
    },
  };
}

test('playLiked uses the collection context with the user id', async () => {
  const api = fakeApi();
  await playLiked(api, { offsetUri: 'spotify:track:2', offsetPosition: 1 });
  assert.deepEqual(api.calls.at(-1), ['play', { contextUri: 'spotify:user:bob:collection', offsetUri: 'spotify:track:2' }]);
});

test('playLiked falls back to a uris list when the collection context is rejected', async () => {
  const api = fakeApi({ collectionFails: true });
  await playLiked(api, { offsetPosition: 1 });
  assert.deepEqual(api.calls.at(-1), ['play', { uris: ['spotify:track:1', 'spotify:track:2'], offsetPosition: 1 }]);
});

test('playLiked does not swallow NoActiveDeviceError', async () => {
  const api = fakeApi({ collectionFails: true, collectionError: new NoActiveDeviceError() });
  await assert.rejects(playLiked(api, {}), NoActiveDeviceError);
});

test('playLiked caches the user id', async () => {
  const api = fakeApi();
  const cache = {};
  await playLiked(api, {}, cache);
  await playLiked(api, {}, cache);
  assert.equal(api.calls.filter(c => c[0] === 'getMe').length, 1);
});

import { playOptionsFor, latestOnly } from '../public/js/actions.js';

test('playOptionsFor song plays within its album', () => {
  assert.deepEqual(playOptionsFor('songs', { uri: 'spotify:track:1', albumUri: 'spotify:album:9' }),
    { contextUri: 'spotify:album:9', offsetUri: 'spotify:track:1' });
});

test('playOptionsFor song without album plays the song alone', () => {
  assert.deepEqual(playOptionsFor('songs', { uri: 'spotify:track:1' }), { uris: ['spotify:track:1'] });
});

test('playOptionsFor album, playlist, artist play as context', () => {
  for (const kind of ['albums', 'playlists', 'artists']) {
    assert.deepEqual(playOptionsFor(kind, { uri: 'spotify:x:1' }), { contextUri: 'spotify:x:1' });
  }
});

test('latestOnly drops results of superseded calls', async () => {
  let resolveFirst;
  const fn = latestOnly(q => (q === 'a' ? new Promise(r => { resolveFirst = r; }) : Promise.resolve('B')));
  const first = fn('a');
  const second = fn('b');
  resolveFirst('A');
  assert.deepEqual(await second, { stale: false, value: 'B' });
  assert.deepEqual(await first, { stale: true, value: 'A' });
});

import { skipTo } from '../public/js/actions.js';

test('skipTo(i) calls next i+1 times in sequence', async () => {
  const order = [];
  let inFlight = 0, maxInFlight = 0;
  const api = { next: async () => { inFlight++; maxInFlight = Math.max(maxInFlight, inFlight); order.push('n'); await new Promise(r => setTimeout(r, 1)); inFlight--; } };
  await skipTo(api, 2);
  assert.equal(order.length, 3);
  assert.equal(maxInFlight, 1);
});

test('skipTo stops at the first error', async () => {
  let n = 0;
  const api = { next: async () => { n++; if (n === 2) throw new Error('boom'); } };
  await assert.rejects(skipTo(api, 4), /boom/);
  assert.equal(n, 2);
});
