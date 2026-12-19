import { mapSearch } from '../state.js';
import { playOptionsFor, latestOnly } from '../actions.js';
import { escapeHtml } from './login.js';

const GROUPS = [['songs', 'Songs'], ['albums', 'Albums'], ['playlists', 'Playlists'], ['artists', 'Artists']];

export function mount(root, ctx) {
  const input = root.querySelector('.search-input');
  const form = root.querySelector('.search-form');
  const body = root.querySelector('.search-body');
  const search = latestOnly(q => ctx.api.search(q));
  let results = null, timer = null;

  input.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(run, 350);
  });
  form.addEventListener('submit', e => { e.preventDefault(); clearTimeout(timer); run(); input.blur(); });

  body.addEventListener('click', async e => {
    const row = e.target.closest('[data-kind]');
    if (!row || !results) return;
    const item = results[row.dataset.kind][Number(row.dataset.i)];
    input.blur();
    ctx.go('#/');
    try { await ctx.api.play(playOptionsFor(row.dataset.kind, item)); }
    catch (err) { return ctx.handleError(err, "Couldn't start that"); }
    setTimeout(ctx.refreshNow, 300);
  });

  async function run() {
    const q = input.value.trim();
    if (!q) { results = null; body.innerHTML = ''; return; }
    try {
      const { stale, value } = await search(q);
      if (stale) return;
      results = mapSearch(value);
      render();
    } catch (err) {
      ctx.handleError(err, "Search didn't work");
    }
  }

  function render() {
    const html = GROUPS.filter(([k]) => results[k].length).map(([k, label]) =>
      `<div class="grp">${label}</div>` + results[k].map((r, i) =>
        `<button class="row" data-kind="${k}" data-i="${i}">
           <div class="th${k === 'artists' ? ' round' : ''}"${r.image ? ` style="background-image:url('${escapeHtml(r.image)}')"` : ''}></div>
           <div class="txt"><b>${escapeHtml(r.title)}</b><span>${escapeHtml(r.subtitle)}</span></div>
         </button>`).join('')).join('');
    body.innerHTML = html || '<p class="big-msg">No results</p>';
    body.scrollTop = 0;
  }

  return { show: () => setTimeout(() => input.focus(), 50) };
}
