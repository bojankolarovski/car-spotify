import { pickImage } from '../state.js';
import { playLiked } from '../actions.js';
import { escapeHtml } from './login.js';

// Library: Playlists (with Liked Songs first) · Liked · Albums. One tap plays.
export function mount(root, ctx) {
  const body = root.querySelector('.lib-body');
  const tabs = root.querySelector('.tabs');
  const lists = { playlists: { items: [], offset: 0, done: false, loading: false }, albums: { items: [], offset: 0, done: false, loading: false } };
  let liked = null;
  let tab = 'playlists';

  tabs.addEventListener('click', e => {
    const b = e.target.closest('[data-tab]');
    if (!b) return;
    tab = b.dataset.tab;
    for (const t of tabs.children) t.classList.toggle('on', t === b);
    body.scrollTop = 0;
    renderTab();
  });

  body.addEventListener('click', e => {
    const el = e.target.closest('[data-play]');
    if (!el) return;
    const { play, uri, pos } = el.dataset;
    if (play === 'liked') return start(() => playLiked(ctx.api, { offsetUri: uri || undefined, offsetPosition: pos ? Number(pos) : 0 }));
    start(() => ctx.api.play({ contextUri: uri }));
  });

  body.addEventListener('scroll', () => {
    if (tab === 'liked') return;
    if (body.scrollTop + body.clientHeight > body.scrollHeight - 400) loadMore(tab);
  });

  async function start(fn) {
    ctx.go('#/');
    try { await fn(); } catch (err) { return ctx.handleError(err, "Couldn't start that"); }
    setTimeout(ctx.refreshNow, 300);
  }

  async function loadMore(kind) {
    const l = lists[kind];
    if (l.done || l.loading) return;
    l.loading = true;
    try {
      const page = kind === 'playlists' ? await ctx.api.getPlaylists(l.offset) : await ctx.api.getAlbums(l.offset);
      const items = (page?.items || []).filter(Boolean).map(i => (kind === 'albums' ? i.album : i)).filter(Boolean);
      l.items.push(...items);
      l.offset += 50;
      l.done = !page?.next || !items.length;
    } catch (err) {
      ctx.handleError(err, "Couldn't load your library");
    } finally {
      l.loading = false;
    }
    if (tab === kind) renderTab();
  }

  async function loadLiked() {
    if (liked) return;
    liked = [];
    try {
      const page = await ctx.api.getLikedTracks(50);
      liked = (page?.items || []).map(i => i?.track).filter(Boolean);
    } catch (err) {
      liked = null;
      ctx.handleError(err, "Couldn't load Liked Songs");
    }
    if (tab === 'liked') renderTab();
  }

  const tile = (uri, name, image, extra = '') =>
    `<button class="tile" data-play="context" data-uri="${escapeHtml(uri)}">
       <div class="cover"${image ? ` style="background-image:url('${escapeHtml(image)}')"` : ''}>${extra}</div><p>${escapeHtml(name)}</p>
     </button>`;
  const likedTile = `<button class="tile" data-play="liked"><div class="cover liked"><svg><use href="#i-heart"/></svg></div><p>Liked Songs</p></button>`;

  function renderTab() {
    if (tab === 'liked') {
      if (!liked) { body.innerHTML = '<p class="big-msg">Loading…</p>'; return loadLiked(); }
      body.innerHTML = `<div class="grid">${likedTile}</div><div class="grp">Songs</div>` + liked.map((t, i) =>
        `<button class="row" data-play="liked" data-uri="${escapeHtml(t.uri)}" data-pos="${i}">
           <div class="th"${pickImage(t.album?.images) ? ` style="background-image:url('${escapeHtml(pickImage(t.album.images))}')"` : ''}></div>
           <div class="txt"><b>${escapeHtml(t.name)}</b><span>${escapeHtml((t.artists || []).map(a => a.name).join(', '))}</span></div>
         </button>`).join('');
      return;
    }
    const l = lists[tab];
    if (!l.items.length && !l.done) { body.innerHTML = '<p class="big-msg">Loading…</p>'; return loadMore(tab); }
    const tiles = l.items.map(i => tile(i.uri, i.name, pickImage(i.images))).join('');
    body.innerHTML = `<div class="grid">${tab === 'playlists' ? likedTile : ''}${tiles}</div>` +
      (!l.items.length && tab === 'albums' ? '<p class="big-msg">No saved albums yet.</p>' : '');
  }

  return { show: renderTab };
}
