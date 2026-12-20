/**
 * Absolute base URL of the deployed site, for sitemap/robots (Loop 102).
 * SITE_URL (server-only, read at request time) wins — NEXT_PUBLIC_ vars
 * are inlined at build time, so NEXT_PUBLIC_SITE_URL only works when it
 * was set before the build. On Vercel, VERCEL_PROJECT_PRODUCTION_URL /
 * VERCEL_URL are provided automatically. Returns "" locally, where
 * relative paths are fine for demo checks.
 *
 * Loop 200: the value is parsed, not trusted. A missing scheme gets
 * https://, credentials/query/hash are stripped (they would otherwise
 * be printed into public sitemap.xml / robots.txt), and anything that
 * is not a clean http(s) URL falls through to the next source instead
 * of producing broken sitemap links.
 */
function normalizeBaseUrl(raw: string | undefined): string {
  const value = (raw ?? "").trim();
  if (!value || /\s/.test(value) || /your[-_]/i.test(value)) return "";
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(value)
    ? value
    : `https://${value}`;
  let parsed: URL;
  try {
    parsed = new URL(withScheme);
  } catch {
    return "";
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:")
    return "";
  if (!parsed.hostname) return "";
  const path = parsed.pathname.replace(/\/+$/, "");
  return `${parsed.protocol}//${parsed.host}${path}`;
}

export function siteBaseUrl(): string {
  return (
    normalizeBaseUrl(process.env.SITE_URL) ||
    normalizeBaseUrl(process.env.NEXT_PUBLIC_SITE_URL) ||
    normalizeBaseUrl(process.env.VERCEL_PROJECT_PRODUCTION_URL) ||
    normalizeBaseUrl(process.env.VERCEL_URL) ||
    ""
  );
}
