import { pickImage, editablePlaylists } from '../state.js';
import { ApiError } from '../api.js';
import { escapeHtml } from './login.js';

// Add the current song to one of your playlists: big tiles, one tap adds and goes back.
export function mount(root, ctx) {
  const body = root.querySelector('.addto-body');
  const title = root.querySelector('.addto-title');
  let playlists = null;   // cached editable playlists
  let song = null;        // { uri, title } captured when the screen opens
  let busy = false;

  body.addEventListener('click', async e => {
    const tile = e.target.closest('[data-id]');
    if (!tile || busy || !song) return;
    busy = true;
    body.classList.add('busy');
    const name = tile.dataset.name;
    try {
      await ctx.api.addToPlaylist(tile.dataset.id, song.uri);
      ctx.toast(`Added to ${name}`);
      ctx.go('#/');
    } catch (err) {
      if (err instanceof ApiError && err.status === 403) {
        ctx.relogin('Log in again to allow adding songs to your playlists.');
      } else {
        ctx.handleError(err, `Couldn't add to ${name}`);
      }
    } finally {
      busy = false;
      body.classList.remove('busy');
    }
  });

  async function load() {
    const me = await ctx.api.getMe();
    const all = [];
    for (let offset = 0; offset < 500; offset += 50) {
      const page = await ctx.api.getPlaylists(offset);
      all.push(...(page?.items || []));
      if (!page?.next) break;
    }
    return editablePlaylists(all, me?.id);
  }

  function render() {
    title.textContent = song ? `Add “${song.title}” to` : 'Add to playlist';
    if (!playlists) { body.innerHTML = '<p class="big-msg">Loading…</p>'; return; }
    if (!playlists.length) { body.innerHTML = '<p class="big-msg">You don\'t have any playlists you can add to yet.</p>'; return; }
    body.innerHTML = `<div class="grid">${playlists.map(p => {
      const img = pickImage(p.images);
      return `<button class="tile" data-id="${escapeHtml(p.id)}" data-name="${escapeHtml(p.name)}">
        <div class="cover"${img ? ` style="background-image:url('${escapeHtml(img)}')"` : ''}></div><p>${escapeHtml(p.name)}</p>
      </button>`;
    }).join('')}</div>`;
  }

  async function show() {
    const pb = ctx.getPlayback();
    if (pb?.kind !== 'track' || !pb.uri) return ctx.go('#/');
    song = { uri: pb.uri, title: pb.title };
    render();
    if (playlists) return;
    try { playlists = await load(); }
    catch (err) { body.innerHTML = '<p class="big-msg">Couldn\'t load your playlists.</p>'; return ctx.handleError(err, "Couldn't load your playlists"); }
    render();
  }

  return { show };
}
