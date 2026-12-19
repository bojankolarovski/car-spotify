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
