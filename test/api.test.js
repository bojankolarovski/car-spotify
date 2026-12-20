import test from 'node:test';
import assert from 'node:assert/strict';
import { createApi, NoActiveDeviceError, RateLimitError, NetworkError, ApiError } from '../public/js/api.js';
import { AuthError } from '../public/js/auth.js';

const fakeAuth = () => ({
  refreshes: 0,
  async getAccessToken() { return 'T'; },
  async forceRefresh() { this.refreshes++; return 'T2'; },
});

function script(steps) {
  const calls = [];
  const fn = async (url, opts = {}) => {
    calls.push({ url: new URL(url), opts });
    const s = steps.shift();
    if (s instanceof Error) throw s;
    const body = s.json === undefined ? null : JSON.stringify(s.json);
    return new Response(s.status === 204 ? null : body, { status: s.status ?? 200, headers: s.headers || {} });
  };
  fn.calls = calls;
  return fn;
}

const noSleep = () => { const f = async ms => { f.waits.push(ms); }; f.waits = []; return f; };

test('204 returns null', async () => {
  const api = createApi({ auth: fakeAuth(), fetchFn: script([{ status: 204 }]), sleep: noSleep() });
  assert.equal(await api.getPlayback(), null);
});

test('401 refreshes once then succeeds', async () => {
  const auth = fakeAuth();
  const fetchFn = script([{ status: 401, json: { error: { status: 401 } } }, { json: { id: 'me' } }]);
  const api = createApi({ auth, fetchFn, sleep: noSleep() });
  assert.deepEqual(await api.getMe(), { id: 'me' });
  assert.equal(fetchFn.calls[1].opts.headers.Authorization, 'Bearer T2');
  assert.equal(auth.refreshes, 1);
});

test('401 twice throws AuthError', async () => {
  const fetchFn = script([{ status: 401, json: {} }, { status: 401, json: {} }]);
  const api = createApi({ auth: fakeAuth(), fetchFn, sleep: noSleep() });
  await assert.rejects(api.getMe(), AuthError);
});

test('429 waits Retry-After then retries', async () => {
  const sleep = noSleep();
  const fetchFn = script([{ status: 429, headers: { 'Retry-After': '2' }, json: {} }, { json: { ok: 1 } }]);
  const api = createApi({ auth: fakeAuth(), fetchFn, sleep });
  assert.deepEqual(await api.getMe(), { ok: 1 });
  assert.deepEqual(sleep.waits, [2000]);
});

test('429 with QUOTA_EXCEEDED body throws RateLimitError without retry', async () => {
  const fetchFn = script([{ status: 429, json: { error: { status: 429, reason: 'QUOTA_EXCEEDED' } } }]);
  const api = createApi({ auth: fakeAuth(), fetchFn, sleep: noSleep() });
  await assert.rejects(api.getMe(), RateLimitError);
  assert.equal(fetchFn.calls.length, 1);
});

test('429 twice throws RateLimitError', async () => {
  const fetchFn = script([{ status: 429, json: {} }, { status: 429, json: {} }]);
  const api = createApi({ auth: fakeAuth(), fetchFn, sleep: noSleep() });
  await assert.rejects(api.getMe(), RateLimitError);
});

test('404 NO_ACTIVE_DEVICE throws NoActiveDeviceError', async () => {
  const fetchFn = script([{ status: 404, json: { error: { status: 404, message: 'Player command failed: No active device found', reason: 'NO_ACTIVE_DEVICE' } } }]);
  const api = createApi({ auth: fakeAuth(), fetchFn, sleep: noSleep() });
  await assert.rejects(api.next(), NoActiveDeviceError);
});

test('other errors throw ApiError with status', async () => {
  const fetchFn = script([{ status: 403, json: { error: { status: 403, message: 'Restricted' } } }]);
  const api = createApi({ auth: fakeAuth(), fetchFn, sleep: noSleep() });
  await assert.rejects(api.pause(), e => e instanceof ApiError && e.status === 403 && e.message === 'Restricted');
});

test('fetch rejection throws NetworkError', async () => {
  const api = createApi({ auth: fakeAuth(), fetchFn: script([new TypeError('Load failed')]), sleep: noSleep() });
  await assert.rejects(api.getPlayback(), NetworkError);
});

test('save() calls PUT /v1/me/library with encoded uri', async () => {
  const fetchFn = script([{ status: 200 }]);
  const api = createApi({ auth: fakeAuth(), fetchFn, sleep: noSleep() });
  await api.save('spotify:track:abc');
  const c = fetchFn.calls[0];
  assert.equal(c.opts.method, 'PUT');
  assert.equal(c.url.pathname, '/v1/me/library');
  assert.equal(c.url.searchParams.get('uris'), 'spotify:track:abc');
});

test('unsave() calls DELETE /v1/me/library', async () => {
  const fetchFn = script([{ status: 200 }]);
  const api = createApi({ auth: fakeAuth(), fetchFn, sleep: noSleep() });
  await api.unsave('spotify:track:abc');
  assert.equal(fetchFn.calls[0].opts.method, 'DELETE');
  assert.equal(fetchFn.calls[0].url.pathname, '/v1/me/library');
});

test('isSaved() returns first boolean', async () => {
  const fetchFn = script([{ json: [true] }]);
  const api = createApi({ auth: fakeAuth(), fetchFn, sleep: noSleep() });
  assert.equal(await api.isSaved('spotify:track:abc'), true);
  assert.equal(fetchFn.calls[0].url.pathname, '/v1/me/library/contains');
});

test('search() requests limit=5 and the four types', async () => {
  const fetchFn = script([{ json: {} }]);
  const api = createApi({ auth: fakeAuth(), fetchFn, sleep: noSleep() });
  await api.search('night drive');
  const p = fetchFn.calls[0].url.searchParams;
  assert.equal(p.get('limit'), '5');
  assert.equal(p.get('type'), 'track,album,playlist,artist');
  assert.equal(p.get('q'), 'night drive');
});

test('play() sends context_uri and offset.uri and device_id query', async () => {
  const fetchFn = script([{ status: 204 }]);
  const api = createApi({ auth: fakeAuth(), fetchFn, sleep: noSleep() });
  await api.play({ contextUri: 'spotify:album:A', offsetUri: 'spotify:track:T', deviceId: 'D1' });
  const c = fetchFn.calls[0];
  assert.equal(c.opts.method, 'PUT');
  assert.equal(c.url.pathname, '/v1/me/player/play');
  assert.equal(c.url.searchParams.get('device_id'), 'D1');
  assert.deepEqual(JSON.parse(c.opts.body), { context_uri: 'spotify:album:A', offset: { uri: 'spotify:track:T' } });
});

test('play() with uris and offsetPosition', async () => {
  const fetchFn = script([{ status: 204 }]);
  const api = createApi({ auth: fakeAuth(), fetchFn, sleep: noSleep() });
  await api.play({ uris: ['spotify:track:1', 'spotify:track:2'], offsetPosition: 1 });
  assert.deepEqual(JSON.parse(fetchFn.calls[0].opts.body), { uris: ['spotify:track:1', 'spotify:track:2'], offset: { position: 1 } });
  assert.equal(fetchFn.calls[0].url.searchParams.has('device_id'), false);
});

test('transfer() sends device_ids and play:true', async () => {
  const fetchFn = script([{ status: 204 }]);
  const api = createApi({ auth: fakeAuth(), fetchFn, sleep: noSleep() });
  await api.transfer('D9');
  assert.equal(fetchFn.calls[0].url.pathname, '/v1/me/player');
  assert.deepEqual(JSON.parse(fetchFn.calls[0].opts.body), { device_ids: ['D9'], play: true });
});

test('seek() sends rounded position_ms', async () => {
  const fetchFn = script([{ status: 204 }]);
  const api = createApi({ auth: fakeAuth(), fetchFn, sleep: noSleep() });
  await api.seek(12345.6);
  assert.equal(fetchFn.calls[0].url.searchParams.get('position_ms'), '12346');
});

test('getPlaylistName() asks only for name', async () => {
  const fetchFn = script([{ json: { name: 'Road Trip' } }]);
  const api = createApi({ auth: fakeAuth(), fetchFn, sleep: noSleep() });
  assert.equal(await api.getPlaylistName('P1'), 'Road Trip');
  assert.equal(fetchFn.calls[0].url.pathname, '/v1/playlists/P1');
  assert.equal(fetchFn.calls[0].url.searchParams.get('fields'), 'name');
});

test('429 with Retry-After above 5s throws RateLimitError carrying the wait, without sleeping', async () => {
  const sleep = noSleep();
  const fetchFn = script([{ status: 429, headers: { 'Retry-After': '3600' }, json: {} }]);
  const api = createApi({ auth: fakeAuth(), fetchFn, sleep });
  await assert.rejects(api.getMe(), e => e instanceof RateLimitError && e.retryAfterMs === 3_600_000);
  assert.deepEqual(sleep.waits, []);
  assert.equal(fetchFn.calls.length, 1);
});

test('QUOTA_EXCEEDED RateLimitError carries a long back-off', async () => {
  const fetchFn = script([{ status: 429, json: { error: { reason: 'QUOTA_EXCEEDED' } } }]);
  const api = createApi({ auth: fakeAuth(), fetchFn, sleep: noSleep() });
  await assert.rejects(api.getMe(), e => e instanceof RateLimitError && e.retryAfterMs >= 60_000 && e.quota === true);
});

test('setShuffle() sends state=true', async () => {
  const fetchFn = script([{ status: 204 }]);
  const api = createApi({ auth: fakeAuth(), fetchFn, sleep: noSleep() });
  await api.setShuffle(true);
  const c = fetchFn.calls[0];
  assert.equal(c.opts.method, 'PUT');
  assert.equal(c.url.pathname, '/v1/me/player/shuffle');
  assert.equal(c.url.searchParams.get('state'), 'true');
});

test('setRepeat() sends the mode', async () => {
  const fetchFn = script([{ status: 204 }]);
  const api = createApi({ auth: fakeAuth(), fetchFn, sleep: noSleep() });
  await api.setRepeat('track');
  const c = fetchFn.calls[0];
  assert.equal(c.opts.method, 'PUT');
  assert.equal(c.url.pathname, '/v1/me/player/repeat');
  assert.equal(c.url.searchParams.get('state'), 'track');
});

test('addToPlaylist() POSTs the uri to /v1/playlists/{id}/items', async () => {
  const fetchFn = script([{ status: 201, json: { snapshot_id: 's' } }]);
  const api = createApi({ auth: fakeAuth(), fetchFn, sleep: noSleep() });
  await api.addToPlaylist('pl1', 'spotify:track:abc');
  const c = fetchFn.calls[0];
  assert.equal(c.opts.method, 'POST');
  assert.equal(c.url.pathname, '/v1/playlists/pl1/items');
  assert.deepEqual(JSON.parse(c.opts.body), { uris: ['spotify:track:abc'] });
});
