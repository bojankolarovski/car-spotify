# Car Spotify

A big-button Spotify remote for driving. It runs as a home-screen web app on an iPhone in a dash mount, in portrait or landscape. The Spotify app does the actual playing; this app shows what's on and sends commands.

Live: https://car-spotify.bojankolarovski.workers.dev/ · Preview without logging in: add `?demo`.

## Spotify setup (once)

1. https://developer.spotify.com/dashboard → **Create app** (the name must not start with "Spot").
2. Redirect URIs, exactly, with the trailing slash:
   - `https://car-spotify.bojankolarovski.workers.dev/`
   - `http://127.0.0.1:8787/` (local testing only)
3. Copy the **Client ID** into `public/js/config.js`. It's public; no client secret is used.
4. Requires Spotify **Premium**. The app is on Spotify's Personal tier (max 5 users). If login says your account isn't allowed, add your email under **User Management**.

## Commands

```
npm test         # unit tests (Node 24, no dependencies)
npm run dev      # local server at http://127.0.0.1:8787/
npm run deploy   # publish to Cloudflare Workers
```

## Install on the iPhone

1. Open the live URL in **Safari** → Share → **Add to Home Screen**.
2. Open **Car Spotify** from the home screen and tap **Log in to Spotify**.
3. If iOS finishes the login in Safari instead of the app, Safari shows a code with a **Copy code** button. Open the app from the home screen, tap "Login ended up in Safari?", paste the code and tap **Use code**.

## If nothing responds

Spotify can only be controlled when one of your Spotify apps is active. Tap the device button (bottom right) or **Open Spotify**, play anything for a second, then come back.

## Layout

- `public/js/auth.js`: PKCE login, tokens, refresh
- `public/js/api.js`: Spotify API client (refresh on 401, waits on 429, error types)
- `public/js/state.js`, `public/js/actions.js`: pure logic (tested in `test/`)
- `public/js/app.js`: routing, polling, wake lock; `public/js/ui/*`: one file per screen
- `public/js/demo.js`: fake API for `?demo`
