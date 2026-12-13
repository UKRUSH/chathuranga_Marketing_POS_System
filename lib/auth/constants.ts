/**
 * Auth constants shared by proxy.ts (runs before rendering) and server code.
 * Keep this file free of Node-only imports.
 */

export const SESSION_COOKIE = "cms_session";

/** Sessions slide: each visit can push expiry out to 7 days from now. */
export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
/** Only write the new expiry to the database when less than half the lifetime is left. */
export const SESSION_REFRESH_THRESHOLD_MS = SESSION_TTL_MS / 2;
/** Don't update `last_seen_at` more often than this. */
export const SESSION_TOUCH_INTERVAL_MS = 5 * 60 * 1000;

export const MAX_FAILED_LOGINS = 5;
export const LOCKOUT_MS = 15 * 60 * 1000;

/** Pages anyone can open: sign-in, and customers' receipt links (/r/<random token>). */
export const PUBLIC_PATHS = ["/login", "/r"] as const;
