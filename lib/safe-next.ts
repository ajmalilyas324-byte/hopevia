/**
 * Loop 131: where login/signup may send the user afterwards.
 *
 * A plain startsWith("/") check is not enough: browsers treat a
 * backslash like a slash in URLs, so "/\example.com" passes that
 * check and then navigates to //example.com — an open redirect off
 * the real site right after a real login (phishing bait). Tabs and
 * newlines inside the value are stripped by the URL parser the same
 * way. So: reject any backslash, parse against a dummy origin, and
 * only keep the path when the parsed origin is still ours.
 * /api/* and the auth pages themselves are never a useful landing.
 */
const FALLBACK = "/my-campaigns";
const DUMMY_ORIGIN = "https://hopevia.invalid";

export function safeNextPath(raw: string | null | undefined): string {
  if (!raw || raw.includes("\\")) return FALLBACK;
  if (!raw.startsWith("/") || raw.startsWith("//")) return FALLBACK;
  let url: URL;
  try {
    url = new URL(raw, DUMMY_ORIGIN);
  } catch {
    return FALLBACK;
  }
  if (url.origin !== DUMMY_ORIGIN) return FALLBACK;
  const path = url.pathname;
  if (
    path === "/api" || path.startsWith("/api/") ||
    path === "/login" || path === "/signup"
  ) {
    return FALLBACK;
  }
  return path + url.search + url.hash;
}
