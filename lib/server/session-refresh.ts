/**
 * Loop 188: live (Supabase) sessions must survive access-token expiry.
 *
 * Login/signup used to keep only the Supabase access token in the
 * 7-day session cookie and throw the refresh token away, so the
 * session silently died when the access token expired (Supabase
 * default ~1 hour) even though the cookie had days left — a user
 * mid-form got a 401 and had to sign in again. The refresh token now
 * lives in its own httpOnly cookie and middleware exchanges it for a
 * fresh pair shortly before the access token expires.
 *
 * Edge-safe on purpose (middleware imports this): no Node APIs, no
 * imports from the service layer.
 */

import { supabaseEnv } from "../config";

export const SESSION_COOKIE = "hopevia_session";
export const REFRESH_COOKIE = "hopevia_refresh";
/** Sliding inactivity window for both cookies (re-issued on refresh). */
export const SESSION_MAX_AGE = 60 * 60 * 24 * 7;

/**
 * Secure cookie: ON by default in production (second-Muse Loop 01).
 * HOPEVIA_COOKIE_SECURE=1 forces it on anywhere; =0 is the explicit
 * opt-out for local http testing of a production build.
 */
export function cookieSecure(): boolean {
  // Loop 200: trim, so a pasted " 0 " opt-out is not silently ignored.
  const flag = (process.env.HOPEVIA_COOKIE_SECURE ?? "").trim();
  if (flag === "1") return true;
  if (flag === "0") return false;
  return process.env.NODE_ENV === "production";
}

/**
 * Expiry (epoch seconds) from a JWT payload, or null when the token
 * is not a JWT (demo sessions are plain UUIDs) or carries no exp.
 * The signature is NOT checked here — this only decides whether a
 * refresh is due; Supabase still verifies the token on every call.
 */
export function jwtExpiry(token: string): number | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  try {
    const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
    const payload = JSON.parse(atob(padded)) as { exp?: unknown };
    return typeof payload.exp === "number" ? payload.exp : null;
  } catch {
    return null;
  }
}

/** Refresh when the access token is gone or expires within a minute. */
export function refreshDue(sessionToken: string | null): boolean {
  if (!sessionToken) return true;
  const exp = jwtExpiry(sessionToken);
  if (exp === null) return false; // demo UUID session: nothing to refresh
  return exp * 1000 <= Date.now() + 60_000;
}

export type RefreshOutcome =
  | { kind: "ok"; token: string; refreshToken: string }
  | { kind: "invalid" } // Supabase rejected it: session is really over
  | { kind: "unavailable" }; // no config / network / 5xx: retry next time

/**
 * Parallel requests (page load fires several /api calls at once) can
 * all arrive with the same refresh token. Supabase rotates refresh
 * tokens, so only the first exchange would win and the rest would
 * look like token theft. Dedupe in-process: concurrent callers share
 * one exchange, and the result is reused briefly for stragglers that
 * still hold the old cookie. (Across server instances, Supabase's own
 * refresh-token reuse interval covers the same race.)
 */
const recentRefreshes = new Map<
  string, { at: number; outcome: Promise<RefreshOutcome> }>();
const REFRESH_REUSE_MS = 30_000;

export function refreshSession(refreshToken: string): Promise<RefreshOutcome> {
  const cached = recentRefreshes.get(refreshToken);
  if (cached && Date.now() - cached.at < REFRESH_REUSE_MS)
    return cached.outcome;
  const outcome = exchangeRefreshToken(refreshToken);
  recentRefreshes.set(refreshToken, { at: Date.now(), outcome });
  if (recentRefreshes.size > 500) {
    const cutoff = Date.now() - REFRESH_REUSE_MS;
    for (const [key, value] of recentRefreshes)
      if (value.at < cutoff) recentRefreshes.delete(key);
  }
  return outcome;
}

async function exchangeRefreshToken(
  refreshToken: string,
): Promise<RefreshOutcome> {
  const { url, anonKey } = supabaseEnv();
  if (!url || !anonKey) return { kind: "unavailable" }; // demo mode
  let res: Response;
  try {
    res = await fetch(`${url}/auth/v1/token?grant_type=refresh_token`, {
      method: "POST",
      headers: { apikey: anonKey, "Content-Type": "application/json" },
      body: JSON.stringify({ refresh_token: refreshToken }),
      cache: "no-store",
    });
  } catch {
    return { kind: "unavailable" };
  }
  if (res.status === 400 || res.status === 401 || res.status === 403)
    return { kind: "invalid" };
  if (!res.ok) return { kind: "unavailable" };
  try {
    const body = (await res.json()) as {
      access_token?: unknown; refresh_token?: unknown;
    };
    if (typeof body.access_token === "string" && body.access_token &&
        typeof body.refresh_token === "string" && body.refresh_token)
      return {
        kind: "ok", token: body.access_token,
        refreshToken: body.refresh_token,
      };
  } catch { /* fall through */ }
  return { kind: "unavailable" };
}
