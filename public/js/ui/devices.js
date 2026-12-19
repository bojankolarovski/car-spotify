import { escapeHtml } from './login.js';

const ICONS = { smartphone: 'i-phone', automobile: 'i-car', speaker: 'i-speaker', computer: 'i-computer', castaudio: 'i-speaker', avr: 'i-speaker', tv: 'i-computer' };

export function mount(root, ctx) {
  const body = root.querySelector('.devices-body');

  body.addEventListener('click', async e => {
    if (e.target.closest('[data-refresh]')) return show();
    const row = e.target.closest('[data-id]');
    if (!row) return;
    ctx.go('#/');
    try { await ctx.api.transfer(row.dataset.id); }
    catch (err) { return ctx.handleError(err, "Couldn't switch to that device"); }
    setTimeout(ctx.refreshNow, 500);
  });

  async function show() {
    body.innerHTML = '<p class="big-msg">Looking for devices…</p>';
    try {
      const devices = ((await ctx.api.getDevices())?.devices || []).filter(d => d.id && !d.is_restricted);
      if (!devices.length) {
        body.innerHTML = `
          <p class="big-msg">No devices found. Open Spotify on your iPhone, play anything for a second, then come back.</p>
          <div class="stack">
            <a class="btn-primary" href="spotify:">Open Spotify</a>
            <button class="btn-secondary" data-refresh>Refresh</button>
          </div>`;
        return;
      }
      body.innerHTML = devices.map(d => `
        <button class="row dev${d.is_active ? ' now' : ''}" data-id="${escapeHtml(d.id)}">
          <div class="th"><svg><use href="#${ICONS[(d.type || '').toLowerCase()] || 'i-speaker'}"/></svg></div>
          <div class="txt"><b>${escapeHtml(d.name)}</b><span>${d.is_active ? 'Playing now' : escapeHtml(d.type || '')}</span></div>
          ${d.is_active ? '<span class="chk">✓</span>' : ''}
        </button>`).join('') + '<div class="stack"><button class="btn-secondary" data-refresh>Refresh</button></div>';
    } catch (err) {
      body.innerHTML = '<p class="big-msg">Couldn\'t load devices.</p><div class="stack"><button class="btn-secondary" data-refresh>Try again</button></div>';
      ctx.handleError(err, "Couldn't load devices");
    }
  }

  return { show };
}
