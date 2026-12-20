// Fake Spotify API for ?demo — lets the UI be previewed and screenshotted without logging in.
// Same function names and JSON shapes as api.js.

const cover = (a, b) => 'data:image/svg+xml,' + encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><defs><linearGradient id="g" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="10" height="10" fill="url(#g)"/></svg>`);
const COVERS = [cover('#4b2bd6', '#9a8cff'), cover('#0f7a5a', '#57e0a8'), cover('#a33a12', '#ffb15c'), cover('#1c3f8f', '#5fb1ff'), cover('#7a1240', '#ff6fa1'), cover('#3a3a3a', '#9a9a9a')];
const img = i => [{ url: COVERS[i % COVERS.length], width: 300, height: 300 }];

const SONGS = [
  ['Midnight Highway', 'The Night Drivers', 232000],
  ['Neon Rain', 'Lumen', 201000],
  ['Open Road', 'Coastline', 187000],
  ['Tail Lights', 'Vela', 244000],
  ['Overpass', 'Static Bloom', 199000],
  ['Exit 41', 'Lowtide', 215000],
  ['Slow Lane', 'Harbor', 228000],
].map(([name, artist, duration_ms], i) => ({
  type: 'track', uri: `spotify:track:demo${i}`, name, duration_ms,
  artists: [{ name: artist }], album: { name: `${name} (Single)`, uri: `spotify:album:demo${i}`, images: img(i) },
}));

const PLAYLISTS = ['Road Trip', 'Morning Commute', 'Chill Drive', 'Gym', 'Throwbacks', 'Late Night'].map((name, i) => ({
  uri: `spotify:playlist:pl${i}`, id: `pl${i}`, name, images: img(i + 1), owner: i === 4 ? { id: 'someone', display_name: 'Someone' } : { id: 'demo', display_name: 'me' },
}));

const DEVICES = [
  { id: 'iphone', name: 'iPhone', type: 'Smartphone', is_active: true },
  { id: 'car', name: 'Car', type: 'Automobile', is_active: false },
  { id: 'living', name: 'Living Room', type: 'Speaker', is_active: false },
  { id: 'desk', name: 'Desktop', type: 'Computer', is_active: false },
];

export function createDemoApi() {
  const s = { i: 0, playing: true, progress: 98000, at: Date.now(), ctx: 'spotify:playlist:pl0', liked: new Set(['spotify:track:demo1']), device: 'iphone', nothing: false, shuffle: false, repeat: 'off' };
  const wait = (v, ms = 120) => new Promise(r => setTimeout(() => r(v), ms));
  const pos = () => Math.min(s.progress + (s.playing ? Date.now() - s.at : 0), SONGS[s.i].duration_ms);
  const setPos = p => { s.progress = p; s.at = Date.now(); };
  const go = d => { s.i = (s.i + d + SONGS.length) % SONGS.length; setPos(0); s.playing = true; s.nothing = false; };
  if (new URLSearchParams(location.search).get('demo') === 'empty') s.nothing = true;

  return {
    getPlayback: () => wait(s.nothing ? null : {
      is_playing: s.playing, progress_ms: pos(), currently_playing_type: 'track', shuffle_state: s.shuffle, repeat_state: s.repeat,
      device: DEVICES.find(d => d.id === s.device), context: { uri: s.ctx, type: s.ctx.split(':')[1] }, item: SONGS[s.i],
    }),
    play: async ({ contextUri, uris, offsetPosition } = {}) => {
      if (contextUri) { s.ctx = contextUri; go(1); }
      else if (uris) { s.ctx = 'spotify:user:demo:collection'; s.i = (offsetPosition || 0) % SONGS.length; setPos(0); }
      setPos(pos()); s.playing = true; s.nothing = false; return wait(null);
    },
    pause: async () => { setPos(pos()); s.playing = false; return wait(null); },
    next: async () => { go(1); return wait(null); },
    previous: async () => { go(-1); return wait(null); },
    seek: async ms => { setPos(ms); return wait(null); },
    getQueue: () => wait({ currently_playing: SONGS[s.i], queue: [1, 2, 3, 4, 5, 6].map(k => SONGS[(s.i + k) % SONGS.length]) }),
    getDevices: () => wait({ devices: DEVICES.map(d => ({ ...d, is_active: d.id === s.device })) }),
    setShuffle: async on => { s.shuffle = on; return wait(null); },
    setRepeat: async mode => { s.repeat = mode; return wait(null); },
    addToPlaylist: () => wait({ snapshot_id: 'demo' }, 300),
    transfer: async id => { s.device = id; s.playing = true; return wait(null); },
    isSaved: uri => wait(s.liked.has(uri)),
    save: async uri => { s.liked.add(uri); return wait(null); },
    unsave: async uri => { s.liked.delete(uri); return wait(null); },
    getMe: () => wait({ id: 'demo', display_name: 'Demo' }),
    getLikedTracks: () => wait({ items: SONGS.filter((_, i) => i % 2).map(track => ({ track })) }),
    getPlaylists: (offset = 0) => wait({ items: offset ? [] : PLAYLISTS, next: null }),
    getAlbums: (offset = 0) => wait({ items: offset ? [] : SONGS.slice(0, 4).map((t, i) => ({ album: { uri: t.album.uri, name: t.album.name, artists: t.artists, images: img(i + 2) } })), next: null }),
    getPlaylistName: id => wait(PLAYLISTS.find(p => p.id === id)?.name ?? null),
    getArtistName: () => wait('The Night Drivers'),
    search: q => wait({
      tracks: { items: SONGS.filter(t => (t.name + t.artists[0].name).toLowerCase().includes(q.toLowerCase().split(' ')[0])).slice(0, 5) },
      albums: { items: SONGS.slice(0, 2).map((t, i) => ({ uri: t.album.uri, name: t.album.name, artists: t.artists, images: img(i) })) },
      playlists: { items: [null, ...PLAYLISTS.slice(0, 2)] },
      artists: { items: [{ uri: 'spotify:artist:a1', name: 'The Night Drivers', images: img(3) }] },
    }, 250),
  };
}
