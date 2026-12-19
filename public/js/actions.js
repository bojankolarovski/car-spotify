import { ApiError } from './api.js';

const defaultCache = {};

// Start Liked Songs. Tries the collection context first; if Spotify rejects it,
// plays the first 50 liked tracks as a plain list instead.
export async function playLiked(api, { offsetUri, offsetPosition } = {}, cache = defaultCache) {
  if (!cache.userId) cache.userId = (await api.getMe()).id;
  try {
    const opts = { contextUri: `spotify:user:${cache.userId}:collection` };
    if (offsetUri) opts.offsetUri = offsetUri;
    return await api.play(opts);
  } catch (err) {
    if (!(err instanceof ApiError)) throw err;
  }
  const liked = await api.getLikedTracks(50);
  const uris = (liked?.items || []).map(i => i?.track?.uri).filter(Boolean);
  return api.play({ uris, offsetPosition: offsetPosition || 0 });
}

// What to send to api.play() for a tapped search result.
export function playOptionsFor(kind, item) {
  if (kind === 'songs') {
    return item.albumUri ? { contextUri: item.albumUri, offsetUri: item.uri } : { uris: [item.uri] };
  }
  return { contextUri: item.uri };
}

// Wrap an async function so callers can tell when a newer call has superseded theirs.
export function latestOnly(fn) {
  let seq = 0;
  return async (...args) => {
    const mine = ++seq;
    const value = await fn(...args);
    return { stale: mine !== seq, value };
  };
}

// Jump to queue item i (0-based) by skipping forward i+1 times, one at a time.
export async function skipTo(api, i) {
  for (let k = 0; k <= i; k++) await api.next();
}
