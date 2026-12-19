import test from 'node:test';
import assert from 'node:assert/strict';
import { errorPolicy, createSyncGuard, POLL_MS } from '../public/js/sync.js';
import { AuthError, NetworkError, RateLimitError, NoActiveDeviceError, ApiError } from '../public/js/errors.js';

test('poll: network error marks offline, no toast, normal interval', () => {
  assert.deepEqual(errorPolicy(new NetworkError(), 'poll'), { status: 'offline', toast: null, nextPollMs: POLL_MS });
});

test('command: network error marks offline AND toasts', () => {
  const p = errorPolicy(new NetworkError(), 'command');
  assert.equal(p.status, 'offline');
  assert.equal(p.toast, 'No connection — try again');
});

test('poll: rate limit shows a status, a toast, and backs off by retryAfterMs', () => {
  const p = errorPolicy(new RateLimitError('x', { retryAfterMs: 60_000, quota: true }), 'poll');
  assert.equal(p.status, 'limited');
  assert.match(p.toast, /slow down|limit/i);
  assert.equal(p.nextPollMs, 60_000);
});

test('poll: other API errors back off and show a status (not silent)', () => {
  const p = errorPolicy(new ApiError(503, 'Service unavailable'), 'poll');
  assert.equal(p.status, 'error');
  assert.ok(p.nextPollMs > POLL_MS);
});

test('auth error asks for login; no-device goes to devices', () => {
  assert.equal(errorPolicy(new AuthError(), 'poll').login, true);
  const d = errorPolicy(new NoActiveDeviceError(), 'command');
  assert.equal(d.goDevices, true);
  assert.ok(d.toast);
});

test('sync guard: poll started before a command finished is not applied', () => {
  const g = createSyncGuard();
  const stalePoll = g.pollStarted();
  g.commandStarted();
  assert.equal(g.canApply(stalePoll), false);
  g.commandFinished();
  assert.equal(g.canApply(stalePoll), false);
  const freshPoll = g.pollStarted();
  assert.equal(g.canApply(freshPoll), true);
});

test('sync guard: nothing applied while a command is in flight', () => {
  const g = createSyncGuard();
  g.commandStarted();
  const p = g.pollStarted();
  assert.equal(g.canApply(p), false);
});
