// Full-screen login panel. Also handles the iOS "orphan code" fallback:
// when Spotify sends the login back to Safari instead of the home-screen app.
export function showLogin(root, auth, { message = '', orphanCode = '', setupNeeded = false } = {}) {
  root.hidden = false;
  if (setupNeeded) {
    root.innerHTML = `
      <div class="login-box">
        <h1>Setup needed</h1>
        <p class="login-msg">Paste your Spotify Client ID into <code>public/js/config.js</code> and deploy again.</p>
      </div>`;
    return;
  }
  if (orphanCode) {
    root.innerHTML = `
      <div class="login-box">
        <h1>Almost there</h1>
        <p class="login-msg">Login finished in Safari. Copy this code, open <b>Car Spotify</b> from your home screen, and paste it.</p>
        <div class="code-box" id="orphan-code">${escapeHtml(orphanCode)}</div>
        <button class="btn-primary" id="copy-code">Copy code</button>
      </div>`;
    root.querySelector('#copy-code').onclick = async e => {
      try { await navigator.clipboard.writeText(orphanCode); e.target.textContent = 'Copied ✓'; }
      catch { selectText(root.querySelector('#orphan-code')); e.target.textContent = 'Press and hold to copy'; }
    };
    return;
  }
  root.innerHTML = `
    <div class="login-box">
      <h1>Car Spotify</h1>
      ${message ? `<p class="login-msg err">${escapeHtml(message)}</p>` : ''}
      <button class="btn-primary" id="login-btn">Log in to Spotify</button>
      <details class="paste">
        <summary>Login ended up in Safari?</summary>
        <input id="paste-code" class="paste-input" placeholder="Paste code" autocapitalize="off" autocomplete="off">
        <button class="btn-secondary" id="paste-btn">Use code</button>
      </details>
    </div>`;
  root.querySelector('#login-btn').onclick = async () => location.assign(await auth.startLogin());
  root.querySelector('#paste-btn').onclick = async () => {
    const code = root.querySelector('#paste-code').value;
    if (!code.trim()) return;
    try { await auth.completeWithCode(code); location.replace(location.origin + '/'); }
    catch (err) { showLogin(root, auth, { message: err.message }); }
  };
}

function selectText(el) {
  const r = document.createRange(); r.selectNodeContents(el);
  const s = getSelection(); s.removeAllRanges(); s.addRange(r);
}

export function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
