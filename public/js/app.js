import { CLIENT_ID, SCOPES, REDIRECT_URI } from './config.js';
import { createAuth, AuthError } from './auth.js';
import { createApi, NoActiveDeviceError, RateLimitError, NetworkError } from './api.js';
import { mapPlayback, progressAt } from './state.js';
import { showLogin } from './ui/login.js';
import { toast } from './ui/toast.js';
import * as nowPlaying from './ui/nowPlaying.js';

const POLL_MS = 1500;
const DEMO = new URLSearchParams(location.search).has('demo');

const auth = createAuth({
  storage: localStorage,
  fetchFn: (...a) => fetch(...a),
  clientId: CLIENT_ID,
  redirectUri: REDIRECT_URI,
  scopes: SCOPES,
});
const loginEl = document.getElementById('login');

let api = null;
let playback = null;
let offline = false;
let pending = 0;          // commands in flight: polls don't overwrite optimistic state
let pollTimer = null;
let started = false;
const screens = {};       // name -> { el, view }

// ---------- shared context for screens ----------
export const ctx = {
  get api() { return api; },
  getPlayback: () => playback,
  go: route => { if (location.hash !== route) location.hash = route; else route_(); },
  toast,
  refreshNow,
  handleError,
  command,
  togglePlay,
  seek,
};

function handleError(err, fallbackMsg = "Couldn't do that") {
  if (err instanceof AuthError) return showLogin(loginEl, auth, { message: 'Please log in to Spotify again.' });
  if (err instanceof NoActiveDeviceError) { toast("Spotify isn't active — pick a device or open Spotify"); return ctx.go('#/devices'); }
  if (err instanceof RateLimitError) return toast('Spotify says slow down — try again in a moment');
  if (err instanceof NetworkError) { offline = true; return render(); }
  console.error(err);
  toast(fallbackMsg);
}

// Run a player command, then re-sync shortly after.
async function command(fn, { onError } = {}) {
  pending++;
  try { await fn(); }
  catch (err) { onError?.(); handleError(err); }
  finally {
    pending--;
    setTimeout(refreshNow, 300);
  }
}

function togglePlay() {
  const pb = playback;
  if (!pb) return command(() => api.play());
  const was = pb.isPlaying, now = Date.now();
  playback = { ...pb, isPlaying: !was, progressMs: progressAt(pb, now), fetchedAt: now };
  render();
  command(() => (was ? api.pause() : api.play()), {
    onError: () => { playback = { ...playback, isPlaying: was }; render(); },
  });
}

function seek(ms) {
  if (!playback) return;
  playback = { ...playback, progressMs: ms, fetchedAt: Date.now() };
  render();
  command(() => api.seek(ms));
}

// ---------- polling ----------
async function poll() {
  clearTimeout(pollTimer);
  if (document.visibilityState !== 'visible') return;
  try {
    const json = await api.getPlayback();
    if (!pending) playback = mapPlayback(json, Date.now());
    offline = false;
  } catch (err) {
    if (err instanceof AuthError) { showLogin(loginEl, auth, { message: 'Please log in to Spotify again.' }); return; }
    if (err instanceof NetworkError) offline = true;
    // rate limits and other poll errors: stay quiet, try again next tick
  }
  render();
  pollTimer = setTimeout(poll, POLL_MS);
}

function refreshNow() { return poll(); }

function render() {
  screens.now?.view.render(playback, { offline });
}

function frame() {
  screens.now?.view.tickProgress();
  requestAnimationFrame(frame);
}

// ---------- routing ----------
function route_() {
  const name = (location.hash.replace(/^#\/?/, '') || 'now').split('?')[0];
  const target = screens[name] ? name : 'now';
  for (const [n, s] of Object.entries(screens)) s.el.hidden = n !== target;
  screens[target].view.show?.();
}

// ---------- wake lock ----------
let wakeLock = null;
async function keepAwake() {
  try {
    if (document.visibilityState === 'visible' && 'wakeLock' in navigator && !wakeLock) {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    }
  } catch { /* unsupported or denied: ignore */ }
}

// ---------- boot ----------
export function registerScreen(name, module) {
  const el = document.querySelector(`[data-screen="${name}"]`);
  screens[name] = { el, view: module.mount(el, ctx) || {} };
}

async function start(apiImpl) {
  if (started) return;
  started = true;
  api = apiImpl;
  loginEl.hidden = true;
  registerScreen('now', nowPlaying);
  for (const [name, path] of [['library', './ui/library.js'], ['search', './ui/search.js'], ['queue', './ui/queue.js'], ['devices', './ui/devices.js']]) {
    try { registerScreen(name, await import(path)); } catch { /* screen not built yet */ }
  }
  addEventListener('hashchange', route_);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') { keepAwake(); poll(); }
    else clearTimeout(pollTimer);
  });
  route_();
  keepAwake();
  requestAnimationFrame(frame);
  poll();
}

async function boot() {
  if (DEMO) {
    const { createDemoApi } = await import('./demo.js');
    return start(createDemoApi());
  }
  if (CLIENT_ID === 'PASTE_CLIENT_ID') return showLogin(loginEl, auth, { setupNeeded: true });
  const r = await auth.handleRedirect(location.href);
  if (r.kind !== 'none') history.replaceState(null, '', '/');
  if (r.kind === 'orphan') return showLogin(loginEl, auth, { orphanCode: r.code });
  if (!auth.isLoggedIn()) return showLogin(loginEl, auth, { message: r.kind === 'error' ? r.message : '' });
  start(createApi({ auth, fetchFn: (...a) => fetch(...a) }));
}

boot();
