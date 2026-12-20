import { NextResponse, type NextRequest } from "next/server";
import {
  REFRESH_COOKIE, SESSION_COOKIE, SESSION_MAX_AGE, cookieSecure,
  refreshDue, refreshSession,
} from "@/lib/server/session-refresh";

/**
 * Loop 149: one page, one URL. On Vercel the dynamic campaign route
 * answered 200 at /Campaigns/<slug> and /CAMPAIGNS/<slug> as well as
 * the real lowercase address, and home answered at /index too — no
 * redirect, no canonical tag, so search engines saw duplicates.
 * Locally those were 404, so only a live check could catch it.
 *
 * Normalise in ONE 308 hop: lowercase, collapse repeated slashes,
 * drop a trailing slash, /index -> /. This also fixes an uppercase
 * campaign slug typed by hand (Caps Lock / autocapitalize), which
 * used to 404 even though the campaign exists.
 *
 * Safety: only plain ASCII paths are touched. Anything encoded
 * (%2f, %64…) or containing dot segments passes through untouched,
 * keeping the existing 404 behaviour for traversal-style URLs.
 * _next assets are excluded — their file names are case-sensitive
 * hashes.
 *
 * Loop 188: live session refresh. The session cookie holds a
 * Supabase access token (~1 hour) inside a 7-day cookie; before it
 * expires, /api requests exchange the refresh-token cookie for a
 * fresh pair here, so the route handler and the browser both see
 * the new tokens and the user is not signed out mid-form. Bearer
 * requests (API tests) manage their own token and are left alone;
 * demo UUID sessions are not JWTs and never refresh.
 */
export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (!/^[A-Za-z0-9\-._~/]+$/.test(pathname)) return NextResponse.next();
  if (pathname.split("/").some((seg) => seg === "." || seg === ".."))
    return NextResponse.next();

  let normalized = pathname
    .toLowerCase()
    .replace(/\/{2,}/g, "/")
    .replace(/\/+$/, "");
  if (normalized === "" || normalized === "/index") normalized = "/";

  if (normalized !== pathname) {
    // Plain URL, not nextUrl.clone(): NextURL re-adds the original
    // trailing slash to the redirect target (/discover/ -> /discover/),
    // which would loop. Query string is preserved as-is.
    const url = new URL(normalized + request.nextUrl.search, request.url);
    return NextResponse.redirect(url, 308);
  }

  if (!pathname.startsWith("/api/")) return NextResponse.next();
  if (request.headers.get("authorization")) return NextResponse.next();
  const refreshToken = request.cookies.get(REFRESH_COOKIE)?.value;
  if (!refreshToken) return NextResponse.next();
  const sessionToken = request.cookies.get(SESSION_COOKIE)?.value ?? null;
  if (!refreshDue(sessionToken)) return NextResponse.next();

  const outcome = await refreshSession(refreshToken);
  if (outcome.kind === "unavailable") return NextResponse.next();

  // Rewrite the request cookies so this very request runs with the
  // fresh (or cleared) session, and mirror the same pair back to
  // the browser so its cookie jar stays in step.
  const kept = (request.headers.get("cookie") ?? "")
    .split(";")
    .map((part) => part.trim())
    .filter((part) => part &&
      !part.startsWith(`${SESSION_COOKIE}=`) &&
      !part.startsWith(`${REFRESH_COOKIE}=`));
  if (outcome.kind === "ok") {
    kept.push(`${SESSION_COOKIE}=${encodeURIComponent(outcome.token)}`);
    kept.push(`${REFRESH_COOKIE}=${encodeURIComponent(outcome.refreshToken)}`);
  }
  const headers = new Headers(request.headers);
  if (kept.length) headers.set("cookie", kept.join("; "));
  else headers.delete("cookie");
  const response = NextResponse.next({ request: { headers } });
  const cookieOptions = {
    httpOnly: true, sameSite: "lax" as const, path: "/",
    secure: cookieSecure(),
  };
  if (outcome.kind === "ok") {
    response.cookies.set(SESSION_COOKIE, outcome.token,
      { ...cookieOptions, maxAge: SESSION_MAX_AGE });
    response.cookies.set(REFRESH_COOKIE, outcome.refreshToken,
      { ...cookieOptions, maxAge: SESSION_MAX_AGE });
  } else {
    // Refresh token rejected (revoked/expired): the session is over,
    // clear both cookies so the UI signs out cleanly instead of
    // retrying a dead token on every request.
    response.cookies.set(SESSION_COOKIE, "", { ...cookieOptions, maxAge: 0 });
    response.cookies.set(REFRESH_COOKIE, "", { ...cookieOptions, maxAge: 0 });
  }
  return response;
}

export const config = {
  matcher: ["/((?!_next/).*)"],
};
