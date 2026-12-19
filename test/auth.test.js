import test from 'node:test';
import assert from 'node:assert/strict';
import { createAuth, AuthError } from '../public/js/auth.js';
import { NetworkError } from '../public/js/errors.js';

function memStorage(init = {}) {
  const m = new Map(Object.entries(init));
  return {
    getItem: k => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: k => m.delete(k),
    _map: m,
  };
}

function fakeFetch(responses) {
  const calls = [];
  const fn = async (url, opts = {}) => {
    calls.push({ url: String(url), opts, body: new URLSearchParams(opts.body || '') });
    const r = responses.shift();
    return new Response(JSON.stringify(r.json ?? {}), { status: r.status ?? 200 });
  };
  fn.calls = calls;
  return fn;
}

const base = { clientId: 'CID', redirectUri: 'https://app.test/', scopes: 'a b' };

test('startLogin URL carries S256 challenge, state, scopes, redirect', async () => {
  const storage = memStorage();
  const auth = createAuth({ ...base, storage, fetchFn: fakeFetch([]) });
  const url = new URL(await auth.startLogin());
  assert.equal(url.origin + url.pathname, 'https://accounts.spotify.com/authorize');
  const p = url.searchParams;
  assert.equal(p.get('response_type'), 'code');
  assert.equal(p.get('client_id'), 'CID');
  assert.equal(p.get('scope'), 'a b');
  assert.equal(p.get('redirect_uri'), 'https://app.test/');
  assert.equal(p.get('code_challenge_method'), 'S256');
  assert.ok(p.get('code_challenge'));
  assert.equal(p.get('state'), storage.getItem('pkce_state'));
  assert.ok(storage.getItem('pkce_verifier'));
});

test('handleRedirect with matching state exchanges code and stores tokens', async () => {
  const storage = memStorage({ pkce_verifier: 'VER', pkce_state: 'S1' });
  const fetchFn = fakeFetch([{ json: { access_token: 'A', refresh_token: 'R', expires_in: 3600 } }]);
  const auth = createAuth({ ...base, storage, fetchFn });
  const r = await auth.handleRedirect('https://app.test/?code=C&state=S1');
  assert.deepEqual(r, { kind: 'ok' });
  assert.equal(fetchFn.calls[0].url, 'https://accounts.spotify.com/api/token');
  const body = fetchFn.calls[0].body;
  assert.equal(body.get('grant_type'), 'authorization_code');
  assert.equal(body.get('code'), 'C');
  assert.equal(body.get('code_verifier'), 'VER');
  assert.equal(body.get('client_id'), 'CID');
  assert.equal(body.get('redirect_uri'), 'https://app.test/');
  assert.ok(auth.isLoggedIn());
  assert.equal(storage.getItem('pkce_verifier'), null);
  assert.equal(storage.getItem('pkce_state'), null);
});

test('handleRedirect with state mismatch (stale verifier in another context) returns orphan and stores nothing', async () => {
  const storage = memStorage({ pkce_verifier: 'VER', pkce_state: 'S1' });
  const fetchFn = fakeFetch([]);
  const auth = createAuth({ ...base, storage, fetchFn });
  const r = await auth.handleRedirect('https://app.test/?code=C&state=OTHER');
  assert.deepEqual(r, { kind: 'orphan', code: 'C' });
  assert.equal(fetchFn.calls.length, 0);
  assert.equal(auth.isLoggedIn(), false);
});

test('handleRedirect with code but no stored verifier returns orphan', async () => {
  const fetchFn = fakeFetch([]);
  const auth = createAuth({ ...base, storage: memStorage(), fetchFn });
  const r = await auth.handleRedirect('https://app.test/?code=C&state=S1');
  assert.deepEqual(r, { kind: 'orphan', code: 'C' });
  assert.equal(fetchFn.calls.length, 0);
});

test('handleRedirect with ?error=access_denied returns error', async () => {
  const auth = createAuth({ ...base, storage: memStorage(), fetchFn: fakeFetch([]) });
  const r = await auth.handleRedirect('https://app.test/?error=access_denied&state=S1');
  assert.equal(r.kind, 'error');
  assert.match(r.message, /access_denied/);
});

test('handleRedirect on plain URL returns none', async () => {
  const auth = createAuth({ ...base, storage: memStorage(), fetchFn: fakeFetch([]) });
  assert.deepEqual(await auth.handleRedirect('https://app.test/'), { kind: 'none' });
});

test('completeWithCode uses stored verifier and skips state check', async () => {
  const storage = memStorage({ pkce_verifier: 'VER', pkce_state: 'S1' });
  const fetchFn = fakeFetch([{ json: { access_token: 'A', refresh_token: 'R', expires_in: 3600 } }]);
  const auth = createAuth({ ...base, storage, fetchFn });
  await auth.completeWithCode('  PASTED  ');
  assert.equal(fetchFn.calls[0].body.get('code'), 'PASTED');
  assert.equal(fetchFn.calls[0].body.get('code_verifier'), 'VER');
  assert.ok(auth.isLoggedIn());
});

test('getAccessToken refreshes when <60s left and keeps old refresh_token if none returned', async () => {
  let t = 1_000_000;
  const storage = memStorage({ tokens: JSON.stringify({ access_token: 'OLD', refresh_token: 'R', expires_at: t + 30_000 }) });
  const fetchFn = fakeFetch([{ json: { access_token: 'NEW', expires_in: 3600 } }]);
  const auth = createAuth({ ...base, storage, fetchFn, now: () => t });
  assert.equal(await auth.getAccessToken(), 'NEW');
  const body = fetchFn.calls[0].body;
  assert.equal(body.get('grant_type'), 'refresh_token');
  assert.equal(body.get('refresh_token'), 'R');
  assert.equal(JSON.parse(storage.getItem('tokens')).refresh_token, 'R');
  assert.equal(await auth.getAccessToken(), 'NEW');
  assert.equal(fetchFn.calls.length, 1);
});

test('getAccessToken throws AuthError when refresh responds 400', async () => {
  const storage = memStorage({ tokens: JSON.stringify({ access_token: 'OLD', refresh_token: 'R', expires_at: 0 }) });
  const auth = createAuth({ ...base, storage, fetchFn: fakeFetch([{ status: 400, json: { error: 'invalid_grant' } }]) });
  await assert.rejects(auth.getAccessToken(), AuthError);
  assert.equal(storage.getItem('tokens'), null);
  assert.equal(auth.isLoggedIn(), false);
});

test('getAccessToken with no tokens throws AuthError', async () => {
  const auth = createAuth({ ...base, storage: memStorage(), fetchFn: fakeFetch([]) });
  await assert.rejects(auth.getAccessToken(), AuthError);
});

test('refresh that gets a 503 keeps tokens and throws NetworkError', async () => {
  const storage = memStorage({ tokens: JSON.stringify({ access_token: 'OLD', refresh_token: 'R', expires_at: 0 }) });
  const auth = createAuth({ ...base, storage, fetchFn: fakeFetch([{ status: 503, json: {} }]) });
  await assert.rejects(auth.getAccessToken(), NetworkError);
  assert.ok(auth.isLoggedIn());
  assert.equal(JSON.parse(storage.getItem('tokens')).refresh_token, 'R');
});

test('refresh whose fetch throws keeps tokens and throws NetworkError', async () => {
  const storage = memStorage({ tokens: JSON.stringify({ access_token: 'OLD', refresh_token: 'R', expires_at: 0 }) });
  const auth = createAuth({ ...base, storage, fetchFn: async () => { throw new TypeError('Load failed'); } });
  await assert.rejects(auth.getAccessToken(), NetworkError);
  assert.ok(auth.isLoggedIn());
});

test('token response without access_token does not store tokens', async () => {
  const storage = memStorage({ pkce_verifier: 'VER', pkce_state: 'S1' });
  const auth = createAuth({ ...base, storage, fetchFn: fakeFetch([{ json: { hello: 'portal' } }]) });
  const r = await auth.handleRedirect('https://app.test/?code=C&state=S1');
  assert.equal(r.kind, 'error');
  assert.equal(auth.isLoggedIn(), false);
});
