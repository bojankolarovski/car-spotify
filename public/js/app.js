import { CLIENT_ID, SCOPES, REDIRECT_URI } from './config.js';
import { createAuth } from './auth.js';
import { createApi, RateLimitError, NetworkError } from './api.js';
import { mapPlayback, progressAt } from './state.js';
import { errorPolicy, createSyncGuard, POLL_MS } from './sync.js';
import { showLogin } from './ui/login.js';
import { toast } from './ui/toast.js';
import * as nowPlaying from './ui/nowPlaying.js';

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
let status = null;        // null | 'offline' | 'limited' | 'error' (small marker on Now Playing)
const guard = createSyncGuard();   // keeps stale polls from overwriting optimistic state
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

// Errors from something the user tapped: always visible.
function handleError(err, fallbackMsg) {
  const p = errorPolicy(err, 'command');
  if (p.login) return showLogin(loginEl, auth, { message: 'Please log in to Spotify again.' });
  if (p.status) { status = p.status; render(); }
  if (p.status === 'error' && !(err instanceof NetworkError || err instanceof RateLimitError)) console.error(err);
  const msg = p.status === 'error' && fallbackMsg ? fallbackMsg : p.toast;
  if (msg) toast(msg);
  if (p.goDevices) ctx.go('#/devices');
}

// Run a player command, then re-sync once Spotify has caught up.
async function command(fn, { onError } = {}) {
  guard.commandStarted();
  try { await fn(); }
  catch (err) { onError?.(); handleError(err); }
  finally {
    guard.commandFinished();
    setTimeout(refreshNow, 800);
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
  let next = POLL_MS;
  const token = guard.pollStarted();
  try {
    const json = await api.getPlayback();
    if (guard.canApply(token)) playback = mapPlayback(json, Date.now());
    status = null;
  } catch (err) {
    const p = errorPolicy(err, 'poll');
    if (p.login) { showLogin(loginEl, auth, { message: 'Please log in to Spotify again.' }); return; }
    if (p.toast && p.status !== status) toast(p.toast);   // once per episode, not every tick
    status = p.status;
    next = p.nextPollMs;
  }
  render();
  clearTimeout(pollTimer);
  pollTimer = setTimeout(poll, next);
}

function refreshNow() { return poll(); }

function render() {
  screens.now?.view.render(playback, { status });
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
const wakeLog = { supported: 'wakeLock' in navigator, last: 'not requested', requests: 0, releases: 0 };
async function keepAwake(trigger = 'start') {
  if (!wakeLog.supported || document.visibilityState !== 'visible' || (wakeLock && !wakeLock.released)) return;
  wakeLog.requests++;
  try {
    wakeLock = await navigator.wakeLock.request('screen');
    wakeLog.last = `held (${trigger})`;
    wakeLock.addEventListener('release', () => { wakeLog.releases++; wakeLog.last = `released (after ${trigger})`; wakeLock = null; });
  } catch (e) {
    wakeLog.last = `failed (${trigger}): ${e.name}`;
  }
}
function wakeReport() {
  const ios = (navigator.userAgent.match(/OS (\d+)_(\d+)/) || []).slice(1).join('.') || '?';
  const standalone = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
  return `Keep awake: ${wakeLog.supported ? wakeLog.last : 'not supported'} · iOS ${ios} · ${standalone ? 'home-screen app' : 'browser'} · tries ${wakeLog.requests}, drops ${wakeLog.releases}`;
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
    if (document.visibilityState === 'visible') { keepAwake('return'); poll(); }
    else clearTimeout(pollTimer);
  });
  route_();
  keepAwake('start');
  // Diagnostic: tap the green NOW PLAYING label to see the keep-awake status.
  document.querySelector('.eyebrow')?.addEventListener('click', () => toast(wakeReport()));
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
