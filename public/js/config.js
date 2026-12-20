// Public Spotify app Client ID (not a secret). Paste yours from the Spotify Developer Dashboard.
export const CLIENT_ID = '1ee268f6184f4001a67d87bbe6d93c79';

export const SCOPES = [
  'user-read-playback-state',
  'user-modify-playback-state',
  'user-read-currently-playing',
  'user-library-read',
  'user-library-modify',
  'playlist-read-private',
  'playlist-read-collaborative',
  'playlist-modify-public',
  'playlist-modify-private',
].join(' ');

export const REDIRECT_URI = location.origin + '/';
