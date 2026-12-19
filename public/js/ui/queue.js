import { pickImage } from '../state.js';
import { skipTo } from '../actions.js';
import { escapeHtml } from './login.js';

const artistsOf = t => (t?.show ? t.show.name : (t?.artists || []).map(a => a.name).join(', ')) || '';
const imageOf = t => pickImage(t?.album?.images || t?.images || t?.show?.images);

export function mount(root, ctx) {
  const body = root.querySelector('.queue-body');
  let queue = [];

  body.addEventListener('click', async e => {
    const row = e.target.closest('[data-i]');
    if (!row || body.classList.contains('busy')) return;
    body.classList.add('busy');
    try { await skipTo(ctx.api, Number(row.dataset.i)); ctx.go('#/'); }
    catch (err) { ctx.handleError(err, "Couldn't skip there"); }
    finally { body.classList.remove('busy'); setTimeout(ctx.refreshNow, 300); }
  });

  const row = (t, attrs, sub, cls = '') =>
    `<button class="row${cls}" ${attrs}>
       <div class="th"${imageOf(t) ? ` style="background-image:url('${escapeHtml(imageOf(t))}')"` : ''}></div>
       <div class="txt"><b>${escapeHtml(t?.name || '')}</b><span>${escapeHtml(sub)}</span></div>
     </button>`;

  async function show() {
    body.innerHTML = '<p class="big-msg">Loading…</p>';
    try {
      const q = await ctx.api.getQueue();
      queue = (q?.queue || []).filter(Boolean).slice(0, 20);
      const current = q?.currently_playing;
      body.innerHTML =
        (current ? row(current, 'disabled', 'Now playing', ' now') : '') +
        queue.map((t, i) => row(t, `data-i="${i}"`, artistsOf(t))).join('') +
        (!current && !queue.length ? '<p class="big-msg">Nothing queued.</p>' : '');
    } catch (err) {
      body.innerHTML = '<p class="big-msg">Couldn\'t load the queue.</p>';
      ctx.handleError(err, "Couldn't load the queue");
    }
  }

  return { show };
}
