# Car Spotify Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A home-screen web app for the owner's iPhone 15 that controls Spotify playback with huge, glanceable controls while driving.

**Architecture:** Static HTML/CSS/vanilla-JS ES modules, no framework and no build step. Login is OAuth Authorization Code + PKCE, done entirely in the browser. All Spotify calls go through one API client. Pure logic (PKCE, auth, API client, state mapping) lives in DOM-free modules unit-tested with Node's built-in test runner. Views are thin DOM modules, tested by hand on the phone. Static assets are served by Cloudflare Workers.

**Tech Stack:** HTML, CSS, JavaScript ES modules; Node 24 `node --test` (no test deps); Cloudflare Workers static assets via `npx wrangler`.

**Spec:** `docs/superpowers/specs/2026-12-19-car-spotify-design.md`. Visual reference: `.superpowers/brainstorm/1768-1797638577/content/car-mockup-final.html`. Copy sizes, colours and spacing from it.

## Global Constraints

- Target: iPhone 15 (393 × 852 pt) as a home-screen web app. `<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">`, and pad with `env(safe-area-inset-*)` in both orientations.
- No album art on Now Playing. Lists (Library, Search, Queue) show small cover thumbnails.
- Tap targets: primary ≥ 88 px, secondary ≥ 64 px, nothing tappable < 56 px. Song title ≈ 52 px (portrait), clamped to 3 lines.
- Palette (dark, primary): `--bg:#0b0d10; --surface:#16191e; --surface2:#20242b; --text:#f4f5f7; --muted:#9aa1ab; --accent:#1ed760; --heart:#ff4d6d; --line:#2b3038`. Light theme via `prefers-color-scheme: light`.
- No runtime dependencies. No backend, no client secret. `CLIENT_ID` is public config.
- Scopes: `user-read-playback-state user-modify-playback-state user-read-currently-playing user-library-read user-library-modify playlist-read-private playlist-read-collaborative`.
- Spotify endpoints (Personal tier, verified 2026-12-19): like/unlike/check use `PUT|DELETE /v1/me/library?uris=…` and `GET /v1/me/library/contains?uris=…` (NOT `/me/tracks` PUT/DELETE/contains). Playlist tracks use `/v1/playlists/{id}/items`. Search `limit` max is **10**. Player endpoints are unchanged.
- Redirect URI = `location.origin + '/'` (deployed `https://…workers.dev/`, local `http://127.0.0.1:8787/`; never `localhost`).
- Failures are never silent: every failed command shows a big, self-dismissing toast or a full panel with a one-tap fix.

## Review Focus

1. **Nothing playing** (`GET /me/player` returns 204): show a "Nothing playing" state with the device panel, not a crash or blank title. Covered by a test in Task 4 (`mapPlayback(null)`).
2. **A podcast episode or ad is playing** (`currently_playing_type` is `episode` or `ad`, `item` may be null): show whatever name is available, with the heart hidden. Covered by a test in Task 4.
3. **Token expires mid-drive** (401): refresh silently and retry the request once. If refresh fails, show the Log in panel. Covered by a test in Task 3.
4. **Connection drops** (in a tunnel, `fetch` throws): keep the last state on screen, show a small "Offline" marker, keep polling, and don't spam toasts. Covered by a test in Task 3 (`NetworkError`) and the poll loop in Task 5.
5. **Rate limit** (429 with `Retry-After`): wait that long, then retry. A quota-exceeded body (`reason: "QUOTA_EXCEEDED"`) shows a toast and doesn't retry. Covered by a test in Task 3.

---

## File Structure

```
car-spotify/
  package.json              # {"type":"module"}, scripts: test, dev, deploy
  wrangler.jsonc            # Workers static assets, assets.directory = "./public"
  README.md                 # setup: client id, redirect URIs, deploy, add to home screen
  public/
    index.html              # all screens as <section data-screen="…">, manifest + iOS meta
    manifest.webmanifest
    icons/icon-192.png, icon-512.png, apple-touch-icon.png
    css/app.css             # tokens, layout (portrait + @media (orientation: landscape))
    js/config.js            # CLIENT_ID, SCOPES, REDIRECT_URI
    js/pkce.js              # verifier/challenge (pure)
    js/auth.js              # login, redirect handling, token storage/refresh (DOM-free, injectable)
    js/api.js               # fetch wrapper + endpoint functions (DOM-free, injectable fetch)
    js/state.js             # pure mapping + formatting
    js/app.js               # router, poll loop, wake lock, wiring
    js/ui/toast.js
    js/ui/nowPlaying.js
    js/ui/library.js
    js/ui/search.js
    js/ui/queue.js
    js/ui/devices.js
    js/ui/login.js
  test/
    pkce.test.js  auth.test.js  api.test.js  state.test.js
```

Routing: the hash (`#/`, `#/library`, `#/search`, `#/queue`, `#/devices`) shows one `<section>` and hides the rest. The Back buttons call `history.back()`, falling back to `#/`.

---

### Task 1: Scaffold, PKCE, and a live deploy

**Files:**
- Create: `package.json`, `wrangler.jsonc`, `.gitignore` (`node_modules/`, `.wrangler/`, `.superpowers/`), `public/index.html` (placeholder "Car Spotify" page), `public/js/config.js`, `public/js/pkce.js`
- Test: `test/pkce.test.js`

**Interfaces:**
- Produces: `generateVerifier(): string` (64 chars, `[A-Za-z0-9-._~]`), `challengeFromVerifier(v: string): Promise<string>` (base64url SHA-256, no padding), `randomState(): string`.
- Produces: `config.js` exports `CLIENT_ID` (string; placeholder `'PASTE_CLIENT_ID'`), `SCOPES` (string from Global Constraints), `REDIRECT_URI = location.origin + '/'`.

- [ ] **Step 1: `git init` in `C:\Users\bojan\car-spotify`, add `.gitignore`, and create `package.json`** with `"type":"module"` and scripts `"test": "node --test test/"`, `"dev": "npx wrangler dev --ip 127.0.0.1 --port 8787"`, `"deploy": "npx wrangler deploy"`.
- [ ] **Step 2: Write the failing test `test/pkce.test.js`**

```js
import test from 'node:test'; import assert from 'node:assert/strict';
import { generateVerifier, challengeFromVerifier, randomState } from '../public/js/pkce.js';
test('verifier is 64 url-safe chars', () => {
  const v = generateVerifier(); assert.equal(v.length, 64); assert.match(v, /^[A-Za-z0-9\-._~]+$/);
  assert.notEqual(v, generateVerifier());
});
test('challenge matches RFC 7636 appendix B', async () => {
  assert.equal(await challengeFromVerifier('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk'),
    'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
});
test('state is random', () => { assert.notEqual(randomState(), randomState()); });
```

- [ ] **Step 3: Run `npm test`.** Expected: FAIL, module not found.
- [ ] **Step 4: Implement `public/js/pkce.js`** with `crypto.getRandomValues` and `crypto.subtle.digest('SHA-256', …)`. Both work in the browser and in Node 24.
- [ ] **Step 5: Run `npm test`.** Expected: 3 pass.
- [ ] **Step 6: Create `wrangler.jsonc`** with `{"name":"car-spotify","compatibility_date":"2026-12-01","assets":{"directory":"./public","not_found_handling":"single-page-application"}}`. Run `npm run deploy` (the owner may need `npx wrangler login` first; ask them to run it with `!`). Expected: a `https://car-spotify.<subdomain>.workers.dev` URL that serves the placeholder page.
- [ ] **Step 7: Owner action.** Add `https://car-spotify.<subdomain>.workers.dev/` and `http://127.0.0.1:8787/` as Redirect URIs in the Spotify app, then paste the Client ID into `config.js`.
- [ ] **Step 8: Commit** with the message `chore: scaffold project, PKCE helpers, Cloudflare deploy`.

### Task 2: Login, with proof on the real iPhone (gate for everything after)

**Files:**
- Create: `public/js/auth.js`, `public/js/ui/login.js`, `public/manifest.webmanifest`, `public/icons/*` (simple generated icons: a green circle with a white play triangle on `#0b0d10`)
- Modify: `public/index.html` (iOS meta: `apple-mobile-web-app-capable=yes`, `apple-mobile-web-app-status-bar-style=black-translucent`, manifest + apple-touch-icon links; a temporary debug section)
- Test: `test/auth.test.js`

**Interfaces:**
- Consumes: `pkce.js`, `config.js`.
- Produces: `createAuth({ storage, fetchFn, clientId, redirectUri, scopes, now = Date.now })` returning:
  - `startLogin(): Promise<string>`: saves `pkce_verifier` and `pkce_state` to storage and returns the authorize URL (`https://accounts.spotify.com/authorize?response_type=code&client_id&scope&redirect_uri&state&code_challenge_method=S256&code_challenge`). The caller does `location.assign(url)`.
  - `handleRedirect(url: string): Promise<{kind:'none'} | {kind:'ok'} | {kind:'orphan', code: string} | {kind:'error', message: string}>`
  - `completeWithCode(code: string): Promise<void>`: exchanges `code` using the stored verifier and skips the state check. This is the pasted-code fallback.
  - `getAccessToken(): Promise<string>`: refreshes when within 60 s of expiry. Throws `AuthError` when there are no tokens or the refresh fails.
  - `forceRefresh(): Promise<string>`, `isLoggedIn(): boolean`, `logout(): void`.
  - `class AuthError extends Error` (exported).
- Storage keys: `tokens` (JSON `{access_token, refresh_token, expires_at}`), `pkce_verifier`, `pkce_state`. Token endpoint: `POST https://accounts.spotify.com/api/token`, form-encoded. Exchange body: `grant_type=authorization_code, code, redirect_uri, client_id, code_verifier`. Refresh body: `grant_type=refresh_token, refresh_token, client_id`. Keep the old `refresh_token` if the response doesn't include a new one.

**The iOS fallback ("orphan code"):** if the redirect lands somewhere without a stored verifier (Safari instead of the home-screen app), `handleRedirect` returns `{kind:'orphan', code}`. `login.js` then shows: "Login finished in Safari. Copy this code, open Car Spotify from your home screen, and paste it." It has a huge **Copy code** button. The login screen in the app always has a "Paste code" field and button that call `completeWithCode`.

- [ ] **Step 1: Write failing tests `test/auth.test.js`** with a `Map`-backed `storage` (`getItem/setItem/removeItem`) and a fake `fetchFn` that records calls:
  - `startLogin URL carries S256 challenge, state, scopes, redirect` (parse with `URL`; assert all params; storage now has `pkce_verifier` and `pkce_state`).
  - `handleRedirect with matching state exchanges code and stores tokens` (fake returns `{access_token:'A',refresh_token:'R',expires_in:3600}`; assert body has `code_verifier` and `grant_type=authorization_code`; assert `isLoggedIn()`; assert verifier and state are removed).
  - `handleRedirect with state mismatch returns error and stores nothing`.
  - `handleRedirect with code but no stored verifier returns orphan` → `{kind:'orphan', code:'C'}`, and fetch is not called.
  - `handleRedirect with ?error=access_denied returns error`.
  - `handleRedirect on plain URL returns none`.
  - `completeWithCode uses stored verifier and skips state check`.
  - `getAccessToken refreshes when <60s left and keeps old refresh_token if none returned` (inject `now`).
  - `getAccessToken throws AuthError when refresh responds 400` and clears tokens.
- [ ] **Step 2: Run `npm test`.** Expected: auth tests FAIL.
- [ ] **Step 3: Implement `public/js/auth.js`** to these interfaces.
- [ ] **Step 4: Run `npm test`.** Expected: all pass.
- [ ] **Step 5: Wire `index.html` + `ui/login.js`**. On load, call `handleRedirect(location.href)`, then `history.replaceState` to strip the query. If logged out, show the full-screen login panel: a big green "Log in to Spotify" button and a "Paste code" field and button. A temporary debug section shows `isLoggedIn()` and the token expiry time, plus a "Call /v1/me" button that prints `display_name`. Add `manifest.webmanifest` (`name`, `short_name:"Car Spotify"`, `display:"standalone"`, `orientation:"any"`, `background_color/theme_color:"#0b0d10"`, icons).
- [ ] **Step 6: Deploy (`npm run deploy`) and commit** with the message `feat: PKCE login with iOS pasted-code fallback`.
- [ ] **Step 7: Owner checkpoint on the iPhone (STOP until reported).** Open the URL in Safari, tap Share → Add to Home Screen, then open the app from the icon. Tap Log in and approve. Report one of: **(a)** it came back into the app logged in; **(b)** it ended up in Safari showing the code panel (then paste it into the app and confirm that works). Then swipe the app closed, reopen it, and confirm the debug section still says logged in and "Call /v1/me" works. If neither (a) nor (b) works, stop and bring it back to the owner. Approach C is the documented fallback.

### Task 3: API client

**Files:**
- Create: `public/js/api.js`
- Test: `test/api.test.js`

**Interfaces:**
- Consumes: `auth.getAccessToken`, `auth.forceRefresh`, `AuthError`.
- Produces: `createApi({ auth, fetchFn, sleep = ms => new Promise(r => setTimeout(r, ms)) })` returning `request(method, path, {query, body}) → Promise<any|null>`. It returns parsed JSON, or `null` on 204 or an empty body. Errors:
  - `class NoActiveDeviceError` (404 with `error.reason === 'NO_ACTIVE_DEVICE'`)
  - `class RateLimitError` (429 still failing after one wait, or `reason === 'QUOTA_EXCEEDED'`)
  - `class NetworkError` (`fetchFn` throws)
  - `class ApiError {status, message}` (anything else)
  - `AuthError`, re-thrown
- Rules: `Authorization: Bearer <token>`. On 401, call `forceRefresh()` once and retry. On 429, `sleep(Retry-After seconds × 1000, default 1 s)` and retry once.
- Endpoint functions (all on the returned object; ids/URIs are strings):
  - `getPlayback()` → `GET /v1/me/player?additional_types=episode`
  - `play({contextUri, uris, offsetUri, offsetPosition, deviceId})` → `PUT /v1/me/player/play[?device_id]`, body `{context_uri?, uris?, offset?:{uri}|{position}}`
  - `pause()` `PUT /v1/me/player/pause`; `next()` `POST /v1/me/player/next`; `previous()` `POST /v1/me/player/previous`; `seek(ms)` `PUT /v1/me/player/seek?position_ms`
  - `getQueue()` `GET /v1/me/player/queue`; `getDevices()` `GET /v1/me/player/devices`; `transfer(deviceId)` `PUT /v1/me/player` body `{device_ids:[id], play:true}`
  - `isSaved(uri)` `GET /v1/me/library/contains?uris=` → boolean; `save(uri)` `PUT /v1/me/library?uris=`; `unsave(uri)` `DELETE /v1/me/library?uris=`
  - `getMe()` `GET /v1/me`; `getLikedTracks(limit=50)` `GET /v1/me/tracks`; `getPlaylists(offset)` `GET /v1/me/playlists?limit=50`; `getAlbums(offset)` `GET /v1/me/albums?limit=50`
  - `getPlaylistName(id)` `GET /v1/playlists/{id}?fields=name`; `getArtistName(id)` `GET /v1/artists/{id}`
  - `search(q)` `GET /v1/search?type=track,album,playlist,artist&limit=5&q=`

- [ ] **Step 1: Write failing tests `test/api.test.js`** with a fake auth (`getAccessToken` → `'T'`, `forceRefresh` → `'T2'`) and a scripted `fetchFn` that returns `new Response(...)` objects:
  - `204 returns null`.
  - `401 refreshes once then succeeds`: the second call carries `Bearer T2`.
  - `401 twice throws AuthError`.
  - `429 waits Retry-After then retries`: `sleep` is called with 2000 when the header is `2`.
  - `429 with QUOTA_EXCEEDED body throws RateLimitError without retry`.
  - `404 NO_ACTIVE_DEVICE throws NoActiveDeviceError`.
  - `fetch rejection throws NetworkError`.
  - `save() calls PUT /v1/me/library with encoded uri`: assert the method and that `url.searchParams.get('uris') === 'spotify:track:abc'`.
  - `isSaved() returns first boolean`.
  - `search() requests limit=5 and the four types`.
  - `play() sends context_uri and offset.uri and device_id query`.
- [ ] **Step 2: Run `npm test`.** Expected: api tests FAIL.
- [ ] **Step 3: Implement `public/js/api.js`.**
- [ ] **Step 4: Run `npm test`.** Expected: all pass.
- [ ] **Step 5: Commit** with the message `feat: Spotify API client with refresh, rate-limit and error types`.

### Task 4: State mapping and formatting

**Files:**
- Create: `public/js/state.js`
- Test: `test/state.test.js`

**Interfaces:**
- Produces:
  - `mapPlayback(json|null) → Playback | null`, where `Playback = {kind:'track'|'episode'|'ad'|'unknown', uri, title, artist, albumName, isPlaying, progressMs, durationMs, fetchedAt, deviceId, deviceName, contextUri, contextType}`. Rules: `null` → `null`. For a track, `artist` = artist names joined by `", "`. For an episode, `artist` = `item.show.name`. For an ad or a null item, `title` = `'Advertisement'` or `''`, `uri` = `null`. `fetchedAt` is set by the caller (pass `now` as the 2nd arg).
  - `progressAt(pb, now) → number`: if playing, `min(progressMs + (now - fetchedAt), durationMs)`; otherwise `progressMs`.
  - `formatTime(ms) → string`: `'0:00'`, `'1:38'`, `'1:02:05'` for ≥ 1 h.
  - `contextLabelSource(pb) → {type:'album', label:string} | {type:'playlist', id} | {type:'artist', id} | {type:'liked', label:'Liked Songs'} | null`, parsed from `contextUri` (`spotify:playlist:ID`, `spotify:album:ID`, `spotify:artist:ID`, `…:collection`). Album uses `albumName` directly.
  - `upNext(queueJson, n=2) → Array<{title, artist}>` (from `queue[]`, using `show.name` for episodes).
  - `mapSearch(json) → {songs, albums, playlists, artists}`. Each is an array of `{uri, title, subtitle, image, albumUri?}`. Skip null items (Spotify returns nulls in playlists). `image` = the smallest image ≥ 64 px, or the last image, or `null`.

- [ ] **Step 1: Write failing tests `test/state.test.js`:**
  - `mapPlayback(null) is null`.
  - `maps a track` (fixture: item name `'Midnight Highway'`, two artists → `'A, B'`, `is_playing:true`, `progress_ms:1000`, `duration_ms:232000`, `device.name:'iPhone'`, `context.uri:'spotify:playlist:P1'`).
  - `maps an episode using show name`.
  - `ad with null item does not throw and has uri null`.
  - `progressAt advances while playing and clamps at duration; frozen when paused`.
  - `formatTime`: `0→'0:00'`, `98000→'1:38'`, `3725000→'1:02:05'`.
  - `contextLabelSource` for playlist, album (returns albumName), artist, `spotify:user:x:collection` → liked, and missing context → null.
  - `upNext returns first two`.
  - `mapSearch skips null playlist items and picks image`.
- [ ] **Step 2: Run `npm test`.** Expected: FAIL.
- [ ] **Step 3: Implement `public/js/state.js`.**
- [ ] **Step 4: Run `npm test`.** Expected: all pass.
- [ ] **Step 5: Commit** with the message `feat: playback state mapping and formatting`.

### Task 5: Now Playing screen, app shell, polling

**Files:**
- Create: `public/css/app.css`, `public/js/app.js`, `public/js/ui/nowPlaying.js`, `public/js/ui/toast.js`
- Modify: `public/index.html` (remove the debug section; add the screen sections and bottom bar markup)

**Interfaces:**
- Consumes: `createAuth`, `createApi` and its errors, and everything in `state.js`.
- Produces (for later tasks):
  - `app.js` exports `ctx = { api, refreshNow(): Promise<void>, go(route: string), toast(msg: string), handleError(err) }`.
  - Each `ui/*.js` exports `mount(rootEl, ctx)` and, where it applies, `show()`, called when its route becomes active.
  - `handleError`: `AuthError` → login panel. `NoActiveDeviceError` → `go('#/devices')` plus the toast "Spotify isn't active — pick a device or open Spotify". `RateLimitError` → toast "Spotify says slow down — try again in a moment". `NetworkError` → set the Offline marker with no toast. Anything else → toast "Couldn't do that".

Behaviour to build:
- Layout B from the mockup:
  - "NOW PLAYING" eyebrow (accent green), title 52 px clamped to 3 lines, artist 28 px, and a "from …" line, all vertically centered above the progress bar.
  - Heart 72 px at the top right in portrait; in landscape it sits at the bottom right of the song block.
  - Progress bar: an 8 px visible track inside a ≥ 48 px-tall hit area.
  - Prev and next 94 px, play 124 px (play/pause icon swaps).
  - Up next card (portrait).
  - Bottom bar: Library · Search · [device name]. Landscape adds an "Up next" button and hides the card (`@media (orientation: landscape)`: two equal columns, as in the mockup).
- Polling: `getPlayback()` every 1500 ms while `document.visibilityState === 'visible'`. Stop when hidden and resume on visible. A `requestAnimationFrame` loop updates the elapsed time and bar from `progressAt`. After any command, `refreshNow()` runs after 300 ms. If a poll fails with `NetworkError`, show "Offline" in small muted text and keep polling. The next success clears it.
- Commands:
  - Play/pause: optimistically flip the icon, then call the API.
  - Next and previous.
  - Seek on `pointerup`. Dragging moves the thumb without calling the API.
  - Heart: when the track `uri` changes, call `isSaved(uri)` and cache the result per uri. A tap optimistically toggles, calls `save`/`unsave`, and reverts with a toast on failure. The heart is hidden when `kind !== 'track'`.
- "from …" line: use `contextLabelSource`. Album and liked resolve immediately. Playlist and artist resolve via `getPlaylistName` / `getArtistName`, cached in a `Map` by id. Hide the line until it resolves or if it fails.
- Up next: call `getQueue()` when the track uri changes and show `upNext(…, 2)` joined by `" · "`.
- Nothing playing (`mapPlayback → null`): the title area shows "Nothing playing" with a big "Choose device" button (`#/devices`) and an "Open Spotify" link (`href="spotify:"`).
- Wake lock: `navigator.wakeLock?.request('screen')` when visible, re-acquired on `visibilitychange`. Silently ignore if unsupported.
- Toasts: bottom-center, 22 px bold, auto-hide after 3 s, one at a time.

- [ ] **Step 1: Build `app.css` + the Now Playing markup** by porting the mockup's CSS. Use CSS variables from Global Constraints and a light-theme override, and replace the frame's fixed safe areas with `env(safe-area-inset-*)`.
- [ ] **Step 2: Implement `app.js`** (router, ctx, poll loop, wake lock, error handling) **and `ui/nowPlaying.js`, `ui/toast.js`.**
- [ ] **Step 3: Run `npm test`.** Expected: all pass (no regressions).
- [ ] **Step 4: Local check.** Run `npm run dev`, open `http://127.0.0.1:8787/`, log in, start music on any device. Check in desktop devtools at 393×852 and 852×393: the title and artist match what's playing; play/pause, next and previous work; seek moves playback; the heart reflects and changes liked state (confirm in the Spotify app); "from …" shows the playlist name; Up next shows the next two songs. Stop the music on all devices, and "Nothing playing" appears within 2 s. Turn off the network, and "Offline" appears with no toast flood.
- [ ] **Step 5: Deploy and commit** with the message `feat: now playing screen with polling, seek, like, up next`.

### Task 6: Library

**Files:**
- Create: `public/js/ui/library.js`
- Modify: `public/index.html`, `public/css/app.css`

**Interfaces:**
- Consumes: `ctx.api.getPlaylists/getAlbums/getLikedTracks/getMe/play`, `ctx.go`, `ctx.handleError`, `ctx.refreshNow`.

Behaviour:
- The header has a 68 px Back button and a "Library" title. There are three 58 px pill tabs: Playlists (default) · Liked · Albums. Below them is a 2-column tile grid with cover thumbnails and the name at 19 px bold, scrolling.
- The Playlists tab's first tile is "Liked Songs" (heart tile), followed by the user's playlists. Load the first 50 and load more on scroll near the end.
- The Liked tab shows a big "Play Liked Songs" tile, then the liked tracks as rows. Tapping a row plays the Liked Songs context starting at that track.
- The Albums tab shows saved albums (`item.album`).
- Playing Liked Songs: try `play({contextUri: 'spotify:user:' + me.id + ':collection'})`, plus `offsetUri` when a row was tapped. If that throws `ApiError`, fall back to `play({uris, offsetPosition})`, where `uris` are the track URIs from `getLikedTracks(50)` and `offsetPosition` is the tapped row's index (0 for the play-all tile). Cache `me.id`.
- Any tile → `play(…)`, then `ctx.go('#/')`, then `ctx.refreshNow()`. On error → `ctx.handleError`.
- Lists are fetched once per app session and cached. Pull-to-refresh is not needed.

- [ ] **Step 1: Implement `ui/library.js`**, plus the markup and CSS (copy from mockup screen 2).
- [ ] **Step 2: Local check.** Each tab loads. Tapping a playlist starts it and lands on Now Playing with "from <name>". Liked Songs plays (note in the commit message which path worked: collection or URIs). An album plays.
- [ ] **Step 3: Deploy and commit** with the message `feat: library with playlists, liked songs, albums`.

### Task 7: Search

**Files:**
- Create: `public/js/ui/search.js`
- Modify: `public/index.html`, `public/css/app.css`

**Interfaces:**
- Consumes: `ctx.api.search/play`, `mapSearch`, `ctx.go`, `ctx.handleError`.

Behaviour:
- A 68 px-tall input with a 2 px accent border, `type="search"`, `enterkeyhint="search"`, `autocapitalize="off"`. It is focused when the screen opens.
- Search 350 ms after typing stops (and on Enter). Ignore responses that arrive out of order: keep only the latest query's results.
- Results are 78 px rows grouped under the headers Songs · Albums · Playlists · Artists, in that order, with empty groups hidden. Show "No results" in big muted text when all groups are empty.
- Tap handling:
  - Song → `play({contextUri: albumUri, offsetUri: uri})` (plays within its album).
  - Album or playlist → `play({contextUri: uri})`.
  - Artist → `play({contextUri: uri})`.
  - Then `input.blur()`, `ctx.go('#/')`, `ctx.refreshNow()`.

- [ ] **Step 1: Implement `ui/search.js`**, plus the markup and CSS (mockup screen 4).
- [ ] **Step 2: Local check.** Type "night drive" and the grouped results appear. Each result type starts playback correctly. Fast typing never shows stale results.
- [ ] **Step 3: Deploy and commit** with the message `feat: search`.

### Task 8: Queue and Devices

**Files:**
- Create: `public/js/ui/queue.js`, `public/js/ui/devices.js`
- Modify: `public/index.html`, `public/css/app.css`

**Interfaces:**
- Consumes: `ctx.api.getQueue/next/getDevices/transfer`, `ctx.handleError`, `ctx.go`, `ctx.refreshNow`.

Behaviour:
- **Queue** ("Up next" title): the current song first with an accent outline and "Now playing", then up to 20 queued songs as 78 px rows.
  - Tapping queue item `i` (0-based) calls `next()` `i + 1` times in sequence, then `go('#/')` and `refreshNow()`.
  - While it's skipping, disable the list so a second tap can't double-skip.
  - It's reached from the Up next card (portrait) or the bottom-bar button (landscape).
- **Devices** ("Play on" title): 94 px rows with a device-type icon, name, "Playing now" on the active device and a ✓.
  - Tapping a device calls `transfer(id)`, then `go('#/')` and `refreshNow()`.
  - With an empty list, show: "No devices found. Open Spotify on your iPhone, play anything for a second, then come back." with a big **Open Spotify** button (`href="spotify:"`) and a **Refresh** button.
  - The list re-fetches every time the screen opens.
  - The bottom-bar device button shows the active device name, or "Devices" when there is none.

- [ ] **Step 1: Implement `ui/queue.js` and `ui/devices.js`**, plus the markup and CSS (mockup screens 5 and 6).
- [ ] **Step 2: Local check.** Tapping the 3rd queued song lands on it. Transferring between the phone and a computer keeps playing. The empty state appears when no Spotify app is open.
- [ ] **Step 3: Deploy and commit** with the message `feat: queue and device switching`.

### Task 9: README and the final check on the iPhone

**Files:**
- Create: `README.md`

- [ ] **Step 1: Write `README.md`** (short):
  - what it is
  - Spotify app setup (redirect URIs from Global Constraints, Client ID into `public/js/config.js`, Personal tier, Premium)
  - `npm test`, `npm run dev`, `npm run deploy`
  - Add to Home Screen steps
  - the pasted-code login fallback
- [ ] **Step 2: Run `npm test`.** Expected: all pass. Then run `npm run deploy`.
- [ ] **Step 3: Owner checkpoint on the iPhone in the dash mount:**
  - Portrait and landscape both match the mockup with nothing under the Dynamic Island or home bar.
  - Rotating mid-song reflows without reloading.
  - The screen stays awake.
  - One tap from Library or Search starts music.
  - Killing the Spotify app leads to the device panel, not a silent failure.
  - Record anything off as follow-ups.
- [ ] **Step 4: Commit** with the message `docs: README and setup`.
