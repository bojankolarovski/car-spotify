// Public Spotify app Client ID (not a secret). Paste yours from the Spotify Developer Dashboard.
export const CLIENT_ID = 'PASTE_CLIENT_ID';

export const SCOPES = [
  'user-read-playback-state',
  'user-modify-playback-state',
  'user-read-currently-playing',
  'user-library-read',
  'user-library-modify',
  'playlist-read-private',
  'playlist-read-collaborative',
].join(' ');

export const REDIRECT_URI = location.origin + '/';
