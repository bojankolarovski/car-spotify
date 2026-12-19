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
