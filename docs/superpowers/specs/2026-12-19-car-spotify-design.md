# Car Spotify — Design

Date: 2026-12-19
Status: approved by owner 2026-12-19

## Intent

A Spotify remote control built for driving. It runs on the owner's personal phone in a dash mount, in portrait or landscape. Everything is big: large text, large buttons, few elements. Changing songs or starting music should take one quick glance and one tap. The Spotify app keeps doing the actual playing. This app only shows what's playing and sends commands.

Single user: the owner. It is a personal tool, not a product.

## Goals

- Show the current song (title and artist, no album art) so it can be read at a glance.
- Huge Previous / Play-Pause / Next controls.
- Like / unlike the current song.
- Progress bar with seek.
- Up next: a preview of the next 1–2 songs, plus a full queue screen.
- Library: Liked Songs, Playlists, Saved Albums. Tapping one starts playback immediately.
- Search: songs, albums, playlists, artists. Tapping a result plays it.
- Device switch: list Spotify Connect devices and move playback to one.
- Works well in both portrait and landscape and reflows when the phone rotates.
- Installs to the home screen and opens full-screen with no browser chrome.

## Non-goals

- Playing audio in the browser (no Web Playback SDK). Spotify's own app or device plays the audio.
- Android Auto / CarPlay / head-unit integration.
- Recently played, podcasts, shuffle/repeat toggles, volume control (the car handles volume).
- Multiple users or accounts, offline mode, voice control beyond the phone keyboard's own dictation.

## Anti-goals (failure even if it technically works)

- Anything that needs a precise tap or small-text reading while driving.
- More than one tap to get from Library or Search to music playing.
- Failing silently. If a command can't work (no active device, expired login, rate limit), the screen must say so in big text and offer a one-tap fix.
- Clutter creeping back in. Every element on Now Playing must earn its place.

## Constraints

- **Spotify Premium** is required for playback control, and since Feb 2026 also for the owner of a Development Mode app. The owner has Premium.
- **Development Mode**: up to 5 authorized users per app, and some endpoints have been removed (new releases, artist top tracks, other users' profiles, etc.). None of the removed endpoints are needed here. Endpoint shapes changed in 2026: **the builder must check every endpoint used against the current Web API reference and the [Feb 2026 migration guide](https://developer.spotify.com/documentation/web-api/tutorials/february-2026-migration-guide)**, especially library save/remove/check and playlist items.
- Spotify redirect URIs must be HTTPS, or loopback `http://127.0.0.1:<port>` for local development. `localhost` is not allowed.
- The Web API can only control a device that Spotify considers available. If the phone's Spotify app hasn't been used recently it may not show up.
- **Target phone: iPhone 15** (393 × 852 pt, Dynamic Island), running as a home-screen web app in iOS Safari. Respect safe areas (`env(safe-area-inset-*)`, `viewport-fit=cover`) in both orientations. **Known iOS risk:** a home-screen web app has storage separate from Safari, and the OAuth redirect can land in Safari instead, so login doesn't stick. The first build step must prove login on the real phone (sign in from the home-screen app, close it, reopen it, check the tokens survive) before any screens are built, and must include a fallback if it fails.

## Approaches considered

| | Approach | Trade-off |
|---|---|---|
| **A (chosen)** | Plain HTML/CSS/JS web app, no framework, PKCE login straight from the browser, static hosting on Cloudflare, added to the home screen | Fastest to working and nothing to maintain. Plain JS gets messier as the app grows, but ~5 screens is fine. |
| B | Same, built with React or similar | Cleaner component structure. Adds a build step and dependencies for no gain the user would notice. |
| C | Native app (React Native) using Spotify's App Remote SDK | Talks to the local Spotify app directly, so fewer "no active device" problems. Much bigger project, and needs app-store builds or sideloading (iPhone: a paid developer account or re-signing every 7 days). |

The owner picked **A**. If "no active device" turns out to be a real annoyance in daily use, C is the fallback, and this design carries over.

## The design (decided with the owner)

### Screens

**1. Now Playing** (home)
- **Layout B (owner's pick):** a small green "NOW PLAYING" label, then the song title, very large and left-aligned (about 52 pt, up to 3 lines), then the artist (about 28 pt), then a small "from <playlist/album>" line naming the current context. This block is centered vertically in the space above the progress bar. **No album art** (owner's decision).
- Heart button (about 72 pt, round) to the right of the title: like/unlike the current song.
- Progress bar with elapsed/total time. Drag or tap to seek, with a touch area much taller than the visible bar.
- Previous / Play-Pause / Next: the biggest elements on screen.
- "Up next": the next 1–2 song titles in smaller text. Tapping it opens the Queue screen.
- Bottom bar with three large buttons: **Library · Search · Device**.
- **Landscape:** two equal columns. Left: the same song block as portrait, with the heart (same size) at the bottom right of the block, level with the "from …" line. Right: the progress bar, with prev / play / next centered under it (same order as portrait). Because the height is limited, the Up next preview card is replaced by a fourth bottom-bar button: **Library · Search · Up next · Device**.

```
PORTRAIT                      LANDSCAPE
┌────────────────────┐        ┌──────────────┬──────────────────────┐
│                    │        │ Song Title   │ Song Title        ♥  │
│ Song Title      ♥  │        │              │ Artist               │
│ Artist             │        │ Up next:     │ ━━━━━━●──────  2:14  │
│ ━━━━━━●──────      │        │  Next Song   │   ⏮     ⏯     ⏭     │
│   ⏮    ⏯    ⏭     │        │              │                      │
│ Up next: Next Song │        ├──────────────┴──────────────────────┤
│[Library][Search][⇄]│        │   [ Library ]  [ Search ]  [ ⇄ ]    │
└────────────────────┘        └─────────────────────────────────────┘
```

**2. Library**
- Three large tabs: Liked Songs · Playlists · Albums.
- Each tab is a grid of big tiles (cover art and name). Liked Songs is a single "play all" tile, optionally followed by the track list.
- Tapping a tile starts playback of that context right away and returns to Now Playing.
- A large Back button.

**3. Search**
- A large text input using the phone keyboard. Dictation works through the keyboard's own mic button.
- Results in big rows, grouped Songs / Albums / Playlists / Artists.
- Tapping a result plays it (a song plays on its own or within its album, an album/playlist plays as a context, an artist plays the artist context) and returns to Now Playing.

**4. Queue**
- List of upcoming songs from the player queue. Tapping one skips to it (see builder notes).

**5. Device**
- Big list of available Spotify Connect devices with the active one marked. Tapping a device transfers playback there and keeps it playing.

### Behaviour

- **Login**: OAuth Authorization Code with PKCE, entirely in the browser with no backend. Tokens live in `localStorage` and the access token is refreshed silently. If refresh fails, show a big "Log in to Spotify" button.
- **Staying in sync**: poll the player state while the page is visible and stop when it's hidden. Between polls, advance the progress bar locally so it moves smoothly. After any command, refresh state right away so the screen never looks stale.
- **No active device**: show a big message, an "Open Spotify" button (deep link into the Spotify app), and the device list.
- **Errors**: rate limits (429) back off using `Retry-After`. Any failed command shows a short, large, self-dismissing message.
- **Screen**: request a screen wake lock while the app is visible.
- **Theme**: follow the phone's dark/light setting. Dark is the primary design target.
- **Installable**: web app manifest with `display: standalone` and both orientations allowed, plus icons. A service worker caching the app shell is a nice-to-have.

### Hosting and setup

- Static files deployed to Cloudflare at an HTTPS URL.
- The owner already has a Cloudflare account and a Spotify developer app. They register the deployed URL (and a `127.0.0.1` URL for local dev) as redirect URIs, and put the public Client ID in a config file. The Client ID is not a secret. No client secret is used.
- The repo includes a short README covering these setup steps.

### Visual sign-off

The owner reviews a static HTML mockup of every screen (`.superpowers/brainstorm/.../car-mockup.html`) and approves the look before app code is written. Reference file: `.superpowers/brainstorm/1768-1797638577/content/car-mockup-final.html`. It is the visual reference for the build (sizes, colours, spacing). Lists (Library, Search, Queue) keep their small cover thumbnails (owner's decision).

## Calls made by Claude (owner can override)

- Portrait keeps the heart at the top right next to the title. Landscape has it at the bottom right of the song block. The owner hasn't said whether portrait should match.

- Tapping in Library/Search plays immediately rather than opening a detail view.
- Recently played left out (not selected).
- Dark/light follows the phone, with dark as the primary design target. Screen kept awake.
- Project location: `C:\Users\bojan\car-spotify`.

## Left to the builder

- Exact sizes, spacing, and type scale (guideline: primary controls ≥ 88 px, secondary ≥ 64 px, title ≈ 36–48 px, nothing tappable under 56 px).
- File and module structure, polling interval (around 1–2 s while visible is a reasonable start), and whether to add a service worker.
- How to play Liked Songs: the collection context URI if the current API accepts it, otherwise a `uris` list of saved tracks.
- How "tap a queue item" works, since the API has no "jump to queue position": calling next N times is acceptable if nothing better exists.
- Which Cloudflare static-hosting product to use, and how to set up the deploy.
- Testing: unit tests for pure logic (PKCE helpers, time formatting, state mapping), plus manual testing on the phone in both orientations.
