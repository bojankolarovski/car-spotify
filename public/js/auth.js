import { generateVerifier, challengeFromVerifier, randomState } from './pkce.js';
import { AuthError, NetworkError } from './errors.js';

export { AuthError };

const AUTHORIZE_URL = 'https://accounts.spotify.com/authorize';
const TOKEN_URL = 'https://accounts.spotify.com/api/token';
const REFRESH_MARGIN_MS = 60_000;

export function createAuth({ storage, fetchFn, clientId, redirectUri, scopes, now = Date.now }) {
  let refreshing = null;

  const readTokens = () => {
    try { return JSON.parse(storage.getItem('tokens')); } catch { return null; }
  };
  const writeTokens = t => storage.setItem('tokens', JSON.stringify(t));
  const clearPkce = () => { storage.removeItem('pkce_verifier'); storage.removeItem('pkce_state'); };

  // 400/401 from Spotify means the grant is really invalid -> AuthError.
  // Anything else (no connection, 5xx, 429, junk body) is transient -> NetworkError, tokens kept.
  async function tokenRequest(params) {
    let res;
    try {
      res = await fetchFn(TOKEN_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ client_id: clientId, ...params }).toString(),
      });
    } catch (e) {
      throw new NetworkError(e?.message);
    }
    const json = await res.json().catch(() => ({}));
    if (res.status === 400 || res.status === 401) throw new AuthError(json.error_description || json.error || 'Spotify login was rejected');
    if (!res.ok) throw new NetworkError(`Spotify login service unavailable (${res.status})`);
    if (!json.access_token || !json.expires_in) throw new NetworkError('Unexpected response from Spotify login');
    return json;
  }

  function saveTokenResponse(json, previousRefresh) {
    writeTokens({
      access_token: json.access_token,
      refresh_token: json.refresh_token || previousRefresh,
      expires_at: now() + json.expires_in * 1000,
    });
  }

  async function exchange(code, verifier) {
    const json = await tokenRequest({
      grant_type: 'authorization_code',
      code,
      redirect_uri: redirectUri,
      code_verifier: verifier,
    });
    saveTokenResponse(json);
    clearPkce();
  }

  async function startLogin() {
    const verifier = generateVerifier();
    const state = randomState();
    storage.setItem('pkce_verifier', verifier);
    storage.setItem('pkce_state', state);
    const url = new URL(AUTHORIZE_URL);
    url.search = new URLSearchParams({
      response_type: 'code',
      client_id: clientId,
      scope: scopes,
      redirect_uri: redirectUri,
      state,
      code_challenge_method: 'S256',
      code_challenge: await challengeFromVerifier(verifier),
    }).toString();
    return url.toString();
  }

  async function handleRedirect(href) {
    const p = new URL(href).searchParams;
    const error = p.get('error');
    if (error) { clearPkce(); return { kind: 'error', message: `Spotify login failed: ${error}` }; }
    const code = p.get('code');
    if (!code) return { kind: 'none' };
    const verifier = storage.getItem('pkce_verifier');
    if (!verifier) return { kind: 'orphan', code };
    // A different state means this code was requested from another storage context
    // (e.g. the home-screen app while this is Safari). Never exchange it here; offer copy/paste.
    if (p.get('state') !== storage.getItem('pkce_state')) return { kind: 'orphan', code };
    try {
      await exchange(code, verifier);
      return { kind: 'ok' };
    } catch (e) {
      return { kind: 'error', message: e.message };
    }
  }

  async function completeWithCode(code) {
    const verifier = storage.getItem('pkce_verifier');
    if (!verifier) throw new AuthError('Tap "Log in to Spotify" in this app first, then paste the new code.');
    await exchange(code.trim(), verifier);
  }

  async function doRefresh() {
    const t = readTokens();
    if (!t?.refresh_token) throw new AuthError();
    try {
      const json = await tokenRequest({ grant_type: 'refresh_token', refresh_token: t.refresh_token });
      saveTokenResponse(json, t.refresh_token);
      return json.access_token;
    } catch (e) {
      if (e instanceof AuthError) storage.removeItem('tokens');
      throw e;
    }
  }

  function forceRefresh() {
    if (!refreshing) refreshing = doRefresh().finally(() => { refreshing = null; });
    return refreshing;
  }

  async function getAccessToken() {
    const t = readTokens();
    if (!t?.access_token) throw new AuthError();
    if (t.expires_at - now() > REFRESH_MARGIN_MS) return t.access_token;
    return forceRefresh();
  }

  return {
    startLogin,
    handleRedirect,
    completeWithCode,
    getAccessToken,
    forceRefresh,
    isLoggedIn: () => !!readTokens()?.access_token,
    logout: () => { storage.removeItem('tokens'); clearPkce(); },
  };
}
