import { progressAt, formatTime, contextLabelSource, upNext, nextRepeat } from '../state.js';

// Now Playing screen. app.js calls render() after every poll and command.
export function mount(root, ctx) {
  const $ = sel => root.querySelector(sel);
  const el = {
    song: $('.np-song'), empty: $('.np-empty'), title: $('.np-song .np-title'), artist: $('.np-song .np-artist'),
    ctxLine: $('.np-ctx'), heart: $('.heart'), heartUse: $('.heart use'),
    progress: $('.progress'), fill: $('.bar i'), thumb: $('.bar b'), elapsed: $('.t-elapsed'), total: $('.t-total'),
    offline: $('.offline'), playUse: $('.ctl.play use'), upnextText: $('.upnext-text'),
    deviceLabel: document.querySelector('.nav-device'),
    shuffle: $('.strip .shuffle'), repeat: $('.strip .repeat'), repeatUse: $('.strip .repeat use'),
  };

  const liked = new Map();        // track uri -> boolean
  const ctxLabels = new Map();    // context uri -> label | null
  let lastUri = null, lastCtx = null, dragging = false, dragFrac = 0;

  // ----- commands -----
  root.querySelector('.controls').addEventListener('click', e => {
    const btn = e.target.closest('[data-cmd]');
    if (!btn) return;
    const cmd = btn.dataset.cmd;
    if (cmd === 'toggle') return ctx.togglePlay();
    ctx.command(() => ctx.api[cmd]());
  });

  el.heart.addEventListener('click', async () => {
    const pb = ctx.getPlayback();
    if (!pb?.uri) return;
    const uri = pb.uri, was = liked.get(uri) === true;
    liked.set(uri, !was); renderHeart(pb);
    try { await (was ? ctx.api.unsave(uri) : ctx.api.save(uri)); }
    catch (err) {
      liked.set(uri, was); renderHeart(ctx.getPlayback());
      ctx.handleError(err, was ? "Couldn't remove from Liked Songs" : "Couldn't add to Liked Songs");
    }
  });

  // ----- side strip (landscape): shuffle, repeat, add to playlist -----
  el.shuffle.addEventListener('click', () => {
    const pb = ctx.getPlayback();
    if (!pb) return;
    const on = !pb.shuffle;
    ctx.optimistic({ shuffle: on }, () => ctx.api.setShuffle(on));
  });
  el.repeat.addEventListener('click', () => {
    const pb = ctx.getPlayback();
    if (!pb) return;
    const mode = nextRepeat(pb.repeat);
    ctx.optimistic({ repeat: mode }, () => ctx.api.setRepeat(mode));
  });
  root.querySelector('.strip .addto').addEventListener('click', () => {
    const pb = ctx.getPlayback();
    if (pb?.kind !== 'track' || !pb.uri) return ctx.toast('Play a song first');
    ctx.go('#/addto');
  });

  // Keep the strip on the side away from the Dynamic Island.
  function placeStrip() {
    const a = screen.orientation?.angle ?? window.orientation;
    root.classList.toggle('island-right', a === 270 || a === -90);
  }
  placeStrip();
  screen.orientation?.addEventListener?.('change', placeStrip);
  addEventListener('orientationchange', placeStrip);
  addEventListener('resize', placeStrip);

  function renderStrip(pb) {
    const shuffle = !!pb?.shuffle, repeat = pb?.repeat || 'off';
    el.shuffle.classList.toggle('on', shuffle);
    el.shuffle.setAttribute('aria-pressed', String(shuffle));
    el.repeat.classList.toggle('on', repeat !== 'off');
    el.repeatUse.setAttribute('href', repeat === 'track' ? '#i-repeat-one' : '#i-repeat');
    el.repeat.setAttribute('aria-label', `Repeat: ${repeat === 'track' ? 'this song' : repeat === 'context' ? 'all' : 'off'}`);
  }

  // ----- seek -----
  const fracFromEvent = e => {
    const r = el.progress.querySelector('.bar').getBoundingClientRect();
    return Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
  };
  el.progress.addEventListener('pointerdown', e => {
    const pb = ctx.getPlayback();
    if (!pb?.durationMs) return;
    dragging = true; dragFrac = fracFromEvent(e);
    el.progress.setPointerCapture(e.pointerId);
    el.progress.classList.add('dragging');
    paintProgress(dragFrac * pb.durationMs, pb.durationMs);
  });
  el.progress.addEventListener('pointermove', e => {
    if (!dragging) return;
    const pb = ctx.getPlayback();
    dragFrac = fracFromEvent(e);
    paintProgress(dragFrac * pb.durationMs, pb.durationMs);
  });
  const endDrag = commit => () => {
    if (!dragging) return;
    dragging = false;
    el.progress.classList.remove('dragging');
    const pb = ctx.getPlayback();
    if (commit && pb?.durationMs) ctx.seek(dragFrac * pb.durationMs);
  };
  el.progress.addEventListener('pointerup', endDrag(true));
  el.progress.addEventListener('pointercancel', endDrag(false));

  // ----- rendering -----
  function paintProgress(ms, dur) {
    const pct = dur ? (ms / dur) * 100 : 0;
    el.fill.style.width = pct + '%';
    el.thumb.style.left = pct + '%';
    el.elapsed.textContent = formatTime(ms);
    el.total.textContent = formatTime(dur);
  }

  function renderHeart(pb) {
    const show = pb?.kind === 'track' && !!pb.uri;
    el.heart.hidden = !show;
    if (!show) return;
    const on = liked.get(pb.uri) === true;
    el.heart.classList.toggle('on', on);
    el.heartUse.setAttribute('href', on ? '#i-heart' : '#i-heart-o');
    el.heart.setAttribute('aria-label', on ? 'Remove from Liked Songs' : 'Add to Liked Songs');
  }

  function renderContext(pb) {
    const key = pb?.contextUri || null;
    const src = contextLabelSource(pb);
    const show = label => { el.ctxLine.hidden = !label; el.ctxLine.textContent = label ? `from ${label}` : ''; };
    if (!src) return show(null);
    if (src.label) return show(src.label);
    if (ctxLabels.has(key)) return show(ctxLabels.get(key));
    show(null);
    ctxLabels.set(key, null);
    const fetchName = src.type === 'playlist' ? ctx.api.getPlaylistName(src.id) : ctx.api.getArtistName(src.id);
    fetchName.then(name => {
      ctxLabels.set(key, name || null);
      if (ctx.getPlayback()?.contextUri === key) show(name);
    }).catch(() => {});
  }

  function onTrackChange(pb) {
    if (pb?.uri && pb.kind === 'track' && !liked.has(pb.uri)) {
      const uri = pb.uri;
      ctx.api.isSaved(uri).then(v => { liked.set(uri, v); renderHeart(ctx.getPlayback()); }).catch(() => {});
    }
    refreshUpNext();
  }

  function refreshUpNext() {
    ctx.api.getQueue().then(q => {
      const items = upNext(q, 2);
      if (!items.length) { el.upnextText.textContent = 'Nothing queued'; return; }
      el.upnextText.replaceChildren(...items.map(i => {
        const ln = document.createElement('span');
        ln.className = 'ln';
        ln.textContent = i.artist ? `${i.title} · ${i.artist}` : i.title;
        return ln;
      }));
    }).catch(() => { el.upnextText.textContent = '—'; });
  }

  const STATUS_TEXT = { offline: 'Offline', limited: 'Slowed down', error: 'Retrying' };
  function render(pb, { status = null } = {}) {
    el.offline.hidden = !status;
    el.offline.textContent = STATUS_TEXT[status] || '';
    el.song.hidden = !pb;
    el.empty.hidden = !!pb;
    el.deviceLabel.textContent = pb?.deviceName || 'Devices';
    el.playUse.setAttribute('href', pb?.isPlaying ? '#i-pause' : '#i-play');
    renderStrip(pb);
    if (!pb) {
      lastUri = null; lastCtx = null;
      el.upnextText.textContent = '—';
      return paintProgress(0, 0);
    }
    el.title.textContent = pb.title || '—';
    el.artist.textContent = pb.artist;
    renderHeart(pb);
    if (pb.contextUri !== lastCtx || pb.uri !== lastUri) renderContext(pb);
    if (pb.uri !== lastUri) onTrackChange(pb);
    lastUri = pb.uri; lastCtx = pb.contextUri;
    if (!dragging) paintProgress(progressAt(pb, Date.now()), pb.durationMs);
  }

  function tickProgress() {
    const pb = ctx.getPlayback();
    if (pb && !dragging) paintProgress(progressAt(pb, Date.now()), pb.durationMs);
  }

  return { render, tickProgress, refreshUpNext };
}
