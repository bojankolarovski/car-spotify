// Pure mapping from Spotify JSON to what the screens show.

const joinArtists = artists => (artists || []).map(a => a?.name).filter(Boolean).join(', ');

export function mapPlayback(json, now) {
  if (!json) return null;
  const item = json.item || null;
  const kind = ['track', 'episode', 'ad'].includes(json.currently_playing_type) ? json.currently_playing_type : (item?.type || 'unknown');
  let title = item?.name || '';
  let artist = '';
  if (item?.type === 'episode') artist = item.show?.name || '';
  else if (item) artist = joinArtists(item.artists);
  if (kind === 'ad' && !title) title = 'Advertisement';
  return {
    kind,
    uri: item?.uri || null,
    title,
    artist,
    albumName: item?.album?.name || null,
    isPlaying: !!json.is_playing,
    progressMs: json.progress_ms || 0,
    durationMs: item?.duration_ms || 0,
    fetchedAt: now,
    deviceId: json.device?.id || null,
    deviceName: json.device?.name || null,
    contextUri: json.context?.uri || null,
    contextType: json.context?.type || null,
    shuffle: !!json.shuffle_state,
    repeat: json.repeat_state || 'off',
  };
}

export function progressAt(pb, now) {
  if (!pb) return 0;
  if (!pb.isPlaying) return pb.progressMs;
  const p = pb.progressMs + (now - pb.fetchedAt);
  return pb.durationMs ? Math.min(p, pb.durationMs) : p;
}

export function formatTime(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

export function contextLabelSource(pb) {
  const uri = pb?.contextUri;
  if (!uri) return null;
  const parts = uri.split(':');
  if (parts[parts.length - 1] === 'collection') return { type: 'liked', label: 'Liked Songs' };
  const [, type, id] = parts;
  if (type === 'album') return pb.albumName ? { type: 'album', label: pb.albumName } : null;
  if (type === 'playlist' && id) return { type: 'playlist', id };
  if (type === 'artist' && id) return { type: 'artist', id };
  return null;
}

export function upNext(queueJson, n = 2) {
  return (queueJson?.queue || []).filter(Boolean).slice(0, n).map(q => ({
    title: q.name || '',
    artist: q.show ? q.show.name || '' : joinArtists(q.artists),
  }));
}

export function pickImage(images) {
  const list = (images || []).filter(i => i?.url);
  if (!list.length) return null;
  const ok = list.filter(i => (i.width || 0) >= 64).sort((a, b) => a.width - b.width);
  return (ok[0] || list[list.length - 1]).url;
}

export function mapSearch(json) {
  const items = key => (json?.[key]?.items || []).filter(Boolean);
  return {
    songs: items('tracks').map(t => ({
      uri: t.uri, title: t.name, subtitle: `Song · ${joinArtists(t.artists)}`, image: pickImage(t.album?.images), albumUri: t.album?.uri,
    })),
    albums: items('albums').map(a => ({ uri: a.uri, title: a.name, subtitle: `Album · ${joinArtists(a.artists)}`, image: pickImage(a.images) })),
    playlists: items('playlists').map(p => ({ uri: p.uri, title: p.name, subtitle: 'Playlist', image: pickImage(p.images) })),
    artists: items('artists').map(a => ({ uri: a.uri, title: a.name, subtitle: 'Artist', image: pickImage(a.images) })),
  };
}

// Repeat button: off -> repeat all (context) -> repeat one (track) -> off.
export function nextRepeat(mode) {
  return mode === 'context' ? 'track' : mode === 'track' ? 'off' : 'context';
}

// Playlists a song can be added to: the user's own and collaborative ones.
export function editablePlaylists(items, userId) {
  return (items || []).filter(p => p && (p.collaborative || p.owner?.id === userId));
}

