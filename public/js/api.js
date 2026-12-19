import { AuthError } from './auth.js';

const BASE = 'https://api.spotify.com';

export class NoActiveDeviceError extends Error { constructor(m = 'No active device') { super(m); this.name = 'NoActiveDeviceError'; } }
export class RateLimitError extends Error { constructor(m = 'Rate limited') { super(m); this.name = 'RateLimitError'; } }
export class NetworkError extends Error { constructor(m = 'Network error') { super(m); this.name = 'NetworkError'; } }
export class ApiError extends Error {
  constructor(status, message) { super(message || `Spotify error ${status}`); this.name = 'ApiError'; this.status = status; }
}

export function createApi({ auth, fetchFn, sleep = ms => new Promise(r => setTimeout(r, ms)) }) {
  async function send(method, path, { query, body }, token) {
    const url = new URL(BASE + path);
    for (const [k, v] of Object.entries(query || {})) if (v !== undefined && v !== null) url.searchParams.set(k, String(v));
    const headers = { Authorization: 'Bearer ' + token };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    try {
      return await fetchFn(url.toString(), { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    } catch (e) {
      throw new NetworkError(e?.message);
    }
  }

  async function parse(res) {
    const text = await res.text().catch(() => '');
    if (!text) return null;
    try { return JSON.parse(text); } catch { return null; }
  }

  async function request(method, path, opts = {}) {
    let token = await auth.getAccessToken();
    let res = await send(method, path, opts, token);

    if (res.status === 401) {
      token = await auth.forceRefresh();
      res = await send(method, path, opts, token);
      if (res.status === 401) throw new AuthError('Spotify login expired');
    }

    if (res.status === 429) {
      const err = (await parse(res))?.error;
      if (err?.reason === 'QUOTA_EXCEEDED') throw new RateLimitError('Spotify quota exceeded');
      const secs = Number(res.headers.get('Retry-After')) || 1;
      await sleep(secs * 1000);
      res = await send(method, path, opts, token);
      if (res.status === 429) throw new RateLimitError();
    }

    const json = res.status === 204 ? null : await parse(res);
    if (res.ok) return json;
    const err = json?.error;
    if (res.status === 404 && err?.reason === 'NO_ACTIVE_DEVICE') throw new NoActiveDeviceError(err.message);
    if (res.status === 401) throw new AuthError();
    throw new ApiError(res.status, typeof err === 'object' ? err.message : err);
  }

  const get = (path, query) => request('GET', path, { query });

  return {
    request,
    // player
    getPlayback: () => get('/v1/me/player', { additional_types: 'episode' }),
    play: ({ contextUri, uris, offsetUri, offsetPosition, deviceId } = {}) => {
      const body = {};
      if (contextUri) body.context_uri = contextUri;
      if (uris) body.uris = uris;
      if (offsetUri) body.offset = { uri: offsetUri };
      else if (offsetPosition !== undefined && offsetPosition !== null) body.offset = { position: offsetPosition };
      return request('PUT', '/v1/me/player/play', { query: { device_id: deviceId }, body });
    },
    pause: () => request('PUT', '/v1/me/player/pause'),
    next: () => request('POST', '/v1/me/player/next'),
    previous: () => request('POST', '/v1/me/player/previous'),
    seek: ms => request('PUT', '/v1/me/player/seek', { query: { position_ms: Math.round(ms) } }),
    getQueue: () => get('/v1/me/player/queue'),
    getDevices: () => get('/v1/me/player/devices'),
    transfer: deviceId => request('PUT', '/v1/me/player', { body: { device_ids: [deviceId], play: true } }),
    // library
    isSaved: async uri => ((await get('/v1/me/library/contains', { uris: uri })) || [])[0] === true,
    save: uri => request('PUT', '/v1/me/library', { query: { uris: uri } }),
    unsave: uri => request('DELETE', '/v1/me/library', { query: { uris: uri } }),
    getMe: () => get('/v1/me'),
    getLikedTracks: (limit = 50) => get('/v1/me/tracks', { limit }),
    getPlaylists: (offset = 0) => get('/v1/me/playlists', { limit: 50, offset }),
    getAlbums: (offset = 0) => get('/v1/me/albums', { limit: 50, offset }),
    getPlaylistName: async id => (await get(`/v1/playlists/${encodeURIComponent(id)}`, { fields: 'name' }))?.name ?? null,
    getArtistName: async id => (await get(`/v1/artists/${encodeURIComponent(id)}`))?.name ?? null,
    // search
    search: q => get('/v1/search', { q, type: 'track,album,playlist,artist', limit: 5 }),
  };
}
