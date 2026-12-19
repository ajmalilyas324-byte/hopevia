/**
 * Absolute base URL of the deployed site, for sitemap/robots (Loop 102).
 * SITE_URL (server-only, read at request time) wins — NEXT_PUBLIC_ vars
 * are inlined at build time, so NEXT_PUBLIC_SITE_URL only works when it
 * was set before the build. On Vercel, VERCEL_PROJECT_PRODUCTION_URL /
 * VERCEL_URL are provided automatically. Returns "" locally, where
 * relative paths are fine for demo checks.
 */
export function siteBaseUrl(): string {
  const explicit =
    process.env.SITE_URL?.trim() || process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (explicit) return explicit.replace(/\/$/, "");
  const vercel =
    process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim() ||
    process.env.VERCEL_URL?.trim();
  if (vercel) return `https://${vercel.replace(/^https?:\/\//, "").replace(/\/$/, "")}`;
  return "";
}
