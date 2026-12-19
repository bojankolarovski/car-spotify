import { CLIENT_ID, SCOPES, REDIRECT_URI } from './config.js';
import { createAuth } from './auth.js';
import { showLogin } from './ui/login.js';

const auth = createAuth({
  storage: localStorage,
  fetchFn: (...a) => fetch(...a),
  clientId: CLIENT_ID,
  redirectUri: REDIRECT_URI,
  scopes: SCOPES,
});
const loginEl = document.getElementById('login');

async function boot() {
  if (CLIENT_ID === 'PASTE_CLIENT_ID') return showLogin(loginEl, auth, { setupNeeded: true });
  const r = await auth.handleRedirect(location.href);
  if (r.kind !== 'none') history.replaceState(null, '', '/');
  if (r.kind === 'orphan') return showLogin(loginEl, auth, { orphanCode: r.code });
  if (!auth.isLoggedIn()) return showLogin(loginEl, auth, { message: r.kind === 'error' ? r.message : '' });
  loginEl.hidden = true;
  showDebug();
}

function showDebug() {
  const $ = id => document.getElementById(id);
  $('debug').hidden = false;
  const t = JSON.parse(localStorage.getItem('tokens'));
  $('dbg-logged').textContent = String(auth.isLoggedIn());
  $('dbg-exp').textContent = new Date(t.expires_at).toLocaleTimeString();
  $('dbg-standalone').textContent = String(navigator.standalone === true || matchMedia('(display-mode: standalone)').matches);
  $('dbg-me').onclick = async () => {
    try {
      const res = await fetch('https://api.spotify.com/v1/me', { headers: { Authorization: 'Bearer ' + await auth.getAccessToken() } });
      const j = await res.json();
      $('dbg-out').textContent = res.ok ? `Hello, ${j.display_name || j.id}` : `Error ${res.status}`;
    } catch (e) { $('dbg-out').textContent = e.message; }
  };
  $('dbg-logout').onclick = () => { auth.logout(); location.reload(); };
}

boot();
