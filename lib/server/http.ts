import { revalidateTag } from "next/cache";
import { NextResponse } from "next/server";
import { PUBLIC_DATA_CACHE_TAG } from "../cache-tags";
import { ApiError, getMode } from "./service";
import { siteBaseUrl } from "../site-url";
import {
  REFRESH_COOKIE, SESSION_COOKIE, SESSION_MAX_AGE, cookieSecure,
} from "./session-refresh";

export { REFRESH_COOKIE, SESSION_COOKIE };

/**
 * Session token from the httpOnly cookie (browser) or Bearer (API tests).
 * A non-empty Bearer token wins over the cookie (documented in README).
 * Loop 154: a cookie value with broken percent-encoding (never produced
 * by this server — tokens are UUIDs — but another app/subdomain could
 * set one) must read as "no session", never throw a 500 that also
 * blocks logout. A later duplicate cookie still gets its chance.
 */
function readCookie(req: Request, wanted: string): string | null {
  const cookie = req.headers.get("cookie") ?? "";
  for (const part of cookie.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name !== wanted) continue;
    try {
      const value = decodeURIComponent(rest.join("="));
      if (value) return value;
    } catch { /* broken encoding: guest, try the next duplicate */ }
  }
  return null;
}

export function readToken(req: Request): string | null {
  const auth = req.headers.get("authorization");
  if (auth?.toLowerCase().startsWith("bearer ")) return auth.slice(7).trim() || null;
  return readCookie(req, SESSION_COOKIE);
}

/** Loop 188: Supabase refresh token cookie (live mode only). */
export function readRefreshToken(req: Request): string | null {
  return readCookie(req, REFRESH_COOKIE);
}

/** Client IP for rate limiting (first x-forwarded-for hop, Vercel-style). */
export function clientIp(req: Request): string {
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0].trim() || "unknown";
  return req.headers.get("x-real-ip")?.trim() || "unknown";
}

/**
 * Loop 145: every API response is private by default. Most carry
 * signed-in data (notifications, admin users, my campaigns); the
 * client already sends cache:"no-store" and Vercel revalidates, but
 * the header makes it explicit so no shared cache/proxy in between
 * can ever store a private answer and hand it to someone else.
 */
const NO_STORE = { "Cache-Control": "private, no-store" };

export function jsonWithSession(
  body: unknown, token: string | null, status = 200,
  refreshToken: string | null = null,
) {
  const res = NextResponse.json(body, { status, headers: NO_STORE });
  if (token) {
    res.cookies.set(SESSION_COOKIE, token, {
      httpOnly: true, sameSite: "lax", path: "/",
      maxAge: SESSION_MAX_AGE,
      secure: cookieSecure(),
    });
    // Loop 188: keep the Supabase refresh token (its own httpOnly
    // cookie) so middleware can renew the access token instead of
    // the session dying at access-token expiry. Demo mode has none.
    if (refreshToken) {
      res.cookies.set(REFRESH_COOKIE, refreshToken, {
        httpOnly: true, sameSite: "lax", path: "/",
        maxAge: SESSION_MAX_AGE,
        secure: cookieSecure(),
      });
    }
  }
  return res;
}
export function jsonClearSession(body: unknown) {
  const res = NextResponse.json(body, { headers: NO_STORE });
  for (const name of [SESSION_COOKIE, REFRESH_COOKIE]) {
    res.cookies.set(name, "", {
      httpOnly: true, sameSite: "lax", path: "/", maxAge: 0,
      secure: cookieSecure(),
    });
  }
  return res;
}

export async function readJson(
  req: Request, maxBytes = 65_536,
): Promise<Record<string, unknown>> {
  // Week 4 hardening: reject oversized bodies before parsing (the
  // largest legitimate payload is a 10,000-char campaign story; the
  // admin branding route passes a larger cap for an uploaded logo
  // data URL, validated again in lib/server/branding.ts).
  const length = Number(req.headers.get("content-length") ?? 0);
  if (Number.isFinite(length) && length > maxBytes)
    throw new ApiError(413, "Request is too large.");
  // Loop 09 hardening: a JSON body must arrive as application/json.
  // (SameSite=lax already blocks cross-site cookie POSTs; this closes
  // the text/plain simple-request route as defence in depth.)
  const contentType = (req.headers.get("content-type") ?? "").toLowerCase();
  const hasBody = length > 0 || req.headers.get("transfer-encoding") !== null;
  if ((hasBody || contentType) && !contentType.startsWith("application/json"))
    throw new ApiError(400, "Content-Type must be application/json.");
  // Loop 153: the header check above is only a fast path — a chunked
  // body carries no Content-Length, so count the actual bytes while
  // streaming and stop the moment the cap is crossed, before parsing.
  const chunks: Uint8Array[] = [];
  let total = 0;
  if (req.body) {
    const reader = req.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw new ApiError(413, "Request is too large.");
      }
      chunks.push(value);
    }
  }
  const text = new TextDecoder().decode(
    chunks.length === 1 ? chunks[0]
      : Buffer.concat(chunks.map((c) => Buffer.from(c))));
  // Loop 153 Note: a broken/non-object body says so plainly instead
  // of silently becoming {} and failing field validation.
  let body: unknown;
  try { body = JSON.parse(text); }
  catch { throw new ApiError(400, "Invalid JSON body."); }
  if (!body || typeof body !== "object" || Array.isArray(body))
    throw new ApiError(400, "Invalid JSON body.");
  return body as Record<string, unknown>;
}

/** Wrap a route handler: ApiError -> clean JSON error, never a stack
 * trace. Write routes pass their request first — handle(req, fn) —
 * so a successful write clears the public-data cache tag (Loop 190):
 * an approval/contribution/archive/edit is visible on public pages
 * at once, not up to 30 seconds later. The daily expiry Cron is a
 * GET that writes, so it counts as a write too. Read routes keep
 * handle(fn) and never touch the cache. */
export async function handle(
  fnOrReq: (() => Promise<NextResponse>) | Request,
  maybeFn?: () => Promise<NextResponse>,
): Promise<NextResponse> {
  const req = typeof fnOrReq === "function" ? null : fnOrReq;
  const fn = (typeof fnOrReq === "function" ? fnOrReq : maybeFn)!;
  try {
    const res = await fn();
    res.headers.set("Cache-Control", "private, no-store");
    if (req && res.status < 400 &&
        (req.method !== "GET" ||
          new URL(req.url).pathname.endsWith("/api/cron/expire")))
      revalidateTag(PUBLIC_DATA_CACHE_TAG);
    return res;
  }
  catch (e) {
    if (e instanceof ApiError)
      return NextResponse.json({ error: e.message, mode: getMode() },
        { status: e.status, headers: NO_STORE });
    console.error(e);
    return NextResponse.json(
      { error: "Something went wrong. Please try again.", mode: getMode() },
      { status: 500, headers: NO_STORE });
  }
}

/**
 * Absolute redirect target for Supabase Auth emails (Loop 160: password
 * recovery / confirmation). The configured site URL wins; the request
 * origin is only a local-dev fallback. Supabase additionally requires
 * the target on its redirect-URL whitelist, so a spoofed Host header
 * cannot point a recovery link off-site (see LIVE-CHECKLIST).
 */
export function authRedirect(req: Request, path: string): string {
  const base = siteBaseUrl() || new URL(req.url).origin;
  return `${base}${path}`;
}
