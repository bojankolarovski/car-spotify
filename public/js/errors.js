// Error types shared by auth.js, api.js and the screens.
export class AuthError extends Error { constructor(m = 'Not logged in') { super(m); this.name = 'AuthError'; } }
export class NetworkError extends Error { constructor(m = 'Network error') { super(m); this.name = 'NetworkError'; } }
export class NoActiveDeviceError extends Error { constructor(m = 'No active device') { super(m); this.name = 'NoActiveDeviceError'; } }
export class RateLimitError extends Error {
  constructor(m = 'Rate limited', { retryAfterMs = 5000, quota = false } = {}) {
    super(m); this.name = 'RateLimitError'; this.retryAfterMs = retryAfterMs; this.quota = quota;
  }
}
export class ApiError extends Error {
  constructor(status, message) { super(message || `Spotify error ${status}`); this.name = 'ApiError'; this.status = status; }
}
