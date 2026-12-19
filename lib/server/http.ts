import { NextResponse } from "next/server";
import { ApiError, getMode } from "./service";

export const SESSION_COOKIE = "hopevia_session";

/** Session token from the httpOnly cookie (browser) or Bearer (API tests). */
export function readToken(req: Request): string | null {
  const auth = req.headers.get("authorization");
  if (auth?.toLowerCase().startsWith("bearer ")) return auth.slice(7).trim() || null;
  const cookie = req.headers.get("cookie") ?? "";
  for (const part of cookie.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name === SESSION_COOKIE) return decodeURIComponent(rest.join("=")) || null;
  }
  return null;
}

/** Client IP for rate limiting (first x-forwarded-for hop, Vercel-style). */
export function clientIp(req: Request): string {
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0].trim() || "unknown";
  return req.headers.get("x-real-ip")?.trim() || "unknown";
}

/**
 * Secure cookie: ON by default in production (second-Muse Loop 01).
 * HOPEVIA_COOKIE_SECURE=1 forces it on anywhere; =0 is the explicit
 * opt-out for local http testing of a production build.
 */
function cookieSecure(): boolean {
  if (process.env.HOPEVIA_COOKIE_SECURE === "1") return true;
  if (process.env.HOPEVIA_COOKIE_SECURE === "0") return false;
  return process.env.NODE_ENV === "production";
}

export function jsonWithSession(body: unknown, token: string | null, status = 200) {
  const res = NextResponse.json(body, { status });
  if (token) {
    res.cookies.set(SESSION_COOKIE, token, {
      httpOnly: true, sameSite: "lax", path: "/",
      maxAge: 60 * 60 * 24 * 7,
      secure: cookieSecure(),
    });
  }
  return res;
}
export function jsonClearSession(body: unknown) {
  const res = NextResponse.json(body);
  res.cookies.set(SESSION_COOKIE, "", {
    httpOnly: true, sameSite: "lax", path: "/", maxAge: 0,
    secure: cookieSecure(),
  });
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
  try {
    const body = await req.json();
    return body && typeof body === "object" ? body as Record<string, unknown> : {};
  } catch { return {}; }
}

/** Wrap a route handler: ApiError -> clean JSON error, never a stack trace. */
export async function handle(fn: () => Promise<NextResponse>): Promise<NextResponse> {
  try { return await fn(); }
  catch (e) {
    if (e instanceof ApiError)
      return NextResponse.json({ error: e.message, mode: getMode() }, { status: e.status });
    console.error(e);
    return NextResponse.json(
      { error: "Something went wrong. Please try again.", mode: getMode() },
      { status: 500 });
  }
}
