import { AuthError, NetworkError, RateLimitError, NoActiveDeviceError } from './errors.js';

export const POLL_MS = 1500;
const ERROR_BACKOFF_MS = 10_000;

// What the app should do about an error. source: 'poll' (background) or 'command' (user tapped).
// Polls stay quiet about plain offline; user taps always get a visible message.
export function errorPolicy(err, source) {
  const fromUser = source === 'command';
  if (err instanceof AuthError) return { login: true, status: null, toast: null, nextPollMs: null };
  if (err instanceof NoActiveDeviceError) {
    return { goDevices: fromUser, status: null, toast: fromUser ? "Spotify isn't active — pick a device or open Spotify" : null, nextPollMs: POLL_MS };
  }
  if (err instanceof NetworkError) return { status: 'offline', toast: fromUser ? 'No connection — try again' : null, nextPollMs: POLL_MS };
  if (err instanceof RateLimitError) {
    return { status: 'limited', toast: err.quota ? 'Spotify limit reached — controls paused for a minute' : 'Spotify says slow down — try again in a moment', nextPollMs: Math.max(err.retryAfterMs || 0, POLL_MS) };
  }
  return { status: 'error', toast: fromUser ? "Couldn't do that" : 'Spotify is having trouble — retrying', nextPollMs: ERROR_BACKOFF_MS };
}

// Decides whether a poll result may overwrite the screen: never while a command is in flight,
// and never if the poll was sent before the most recent command finished (it may be stale).
export function createSyncGuard() {
  let seq = 0, pending = 0, lastCommandDone = 0;
  return {
    pollStarted: () => ++seq,
    commandStarted: () => { pending++; ++seq; },
    commandFinished: () => { pending--; lastCommandDone = ++seq; },
    canApply: pollToken => pending === 0 && pollToken > lastCommandDone,
  };
}
