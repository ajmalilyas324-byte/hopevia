import {
  DEFAULT_BRANDING, HEX_COLOR_RE, type SiteBranding,
} from "../branding";
import { getMode } from "../config";
import type { Profile } from "../types";
import { ApiError } from "./service";
import { getDemoStore, nowIso } from "./store";

/**
 * Admin Branding storage + validation.
 * - Supabase mode: single row (id = 1) in `site_settings`. Reads use
 *   the anon key (public SELECT policy) cached 30s with a cache tag
 *   the save route revalidates, so a change shows immediately without
 *   slowing every page. Writes use the server-only service-role key
 *   AFTER the admin check — the table has no public write policy.
 * - Demo mode: in-memory in the demo store (resets on restart).
 * - Unconfigured, or the table not created yet on a live database:
 *   defaults, so the site never breaks before the SQL block is run.
 */
export const BRANDING_CACHE_TAG = "hopevia-branding";

/** Uploaded logo cap: 200 KB image -> ~273k base64 chars + prefix. */
const MAX_LOGO_DATA_URL_LENGTH = 280_000;
const MAX_LOGO_BYTES = 200 * 1024;
const DATA_LOGO_RE =
  /^data:image\/(png|jpeg|webp|svg\+xml);base64,([A-Za-z0-9+/]+={0,2})$/;

const fail = (status: number, message: string): never => {
  throw new ApiError(status, message);
};

/** Only ever hand the UI values that are safe to render/inject. */
function sanitize(raw: Partial<SiteBranding>): SiteBranding {
  const siteName = typeof raw.siteName === "string" && raw.siteName.trim()
    ? raw.siteName.trim().slice(0, 40) : DEFAULT_BRANDING.siteName;
  const tagline = typeof raw.tagline === "string"
    ? raw.tagline.trim().slice(0, 80) : DEFAULT_BRANDING.tagline;
  const logoUrl = typeof raw.logoUrl === "string" && raw.logoUrl &&
    (raw.logoUrl.startsWith("https://") || DATA_LOGO_RE.test(raw.logoUrl)) &&
    raw.logoUrl.length <= MAX_LOGO_DATA_URL_LENGTH
    ? raw.logoUrl : null;
  const primaryColor = typeof raw.primaryColor === "string" &&
    HEX_COLOR_RE.test(raw.primaryColor)
    ? raw.primaryColor.toLowerCase() : DEFAULT_BRANDING.primaryColor;
  return { siteName, tagline, logoUrl, primaryColor };
}

function validateLogoUrl(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string")
    fail(400, "Logo must be an https image URL or an uploaded image.");
  const logo = (value as string).trim();
  if (!logo) return null;
  if (logo.startsWith("data:")) {
    const match = DATA_LOGO_RE.exec(logo);
    if (!match)
      fail(400, "Uploaded logo must be a PNG, JPG, WebP or SVG image.");
    if (logo.length > MAX_LOGO_DATA_URL_LENGTH)
      fail(400, "Logo image is too large (max 200 KB). Please use a smaller image.");
    const base64 = match![2];
    const decodedBytes = Math.floor((base64.length * 3) / 4);
    if (decodedBytes > MAX_LOGO_BYTES)
      fail(400, "Logo image is too large (max 200 KB). Please use a smaller image.");
    if (match![1] === "svg+xml") {
      // An SVG logo is only ever shown via <img>/favicon (scripts do
      // not run there), but reject active content anyway.
      const svg = Buffer.from(base64, "base64").toString("utf8").toLowerCase();
      if (svg.includes("<script") || svg.includes("javascript:") ||
          /\son\w+\s*=/.test(svg))
        fail(400, "That SVG contains scripts and cannot be used as a logo.");
    }
    return logo;
  }
  if (logo.length > 500)
    fail(400, "Logo URL is too long (max 500 characters).");
  let parsed: URL;
  try { parsed = new URL(logo); }
  catch { return fail(400, "Logo URL is not a valid URL."); }
  if (parsed!.protocol !== "https:")
    fail(400, "Logo URL must start with https://.");
  return logo;
}

/** Validate an admin branding submission; throws ApiError(400) cleanly. */
export function parseBrandingInput(raw: Record<string, unknown>): SiteBranding {
  const siteName = typeof raw.siteName === "string" ? raw.siteName.trim() : "";
  if (siteName.length < 1 || siteName.length > 40)
    fail(400, "Site name must be between 1 and 40 characters.");
  const tagline = typeof raw.tagline === "string" ? raw.tagline.trim() : "";
  if (tagline.length > 80)
    fail(400, "Tagline is too long (max 80 characters).");
  const primaryColor = typeof raw.primaryColor === "string"
    ? raw.primaryColor.trim() : "";
  if (!HEX_COLOR_RE.test(primaryColor))
    fail(400, "Primary colour must be a hex colour like #009688.");
  return {
    siteName, tagline,
    logoUrl: validateLogoUrl(raw.logoUrl),
    primaryColor: primaryColor.toLowerCase(),
  };
}

export async function getBranding(): Promise<SiteBranding> {
  const mode = getMode();
  if (mode === "demo") return sanitize(getDemoStore().branding);
  if (mode === "unconfigured") return { ...DEFAULT_BRANDING };
  const url = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").replace(/\/$/, "");
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";
  try {
    const res = await fetch(
      `${url}/rest/v1/site_settings?select=site_name,tagline,logo_url,primary_color&id=eq.1`,
      {
        headers: { apikey: anonKey, Authorization: `Bearer ${anonKey}` },
        next: { revalidate: 30, tags: [BRANDING_CACHE_TAG] },
      });
    if (!res.ok) return { ...DEFAULT_BRANDING }; // table not created yet
    const rows = await res.json() as Array<Record<string, unknown>>;
    const row = rows[0];
    if (!row) return { ...DEFAULT_BRANDING };
    return sanitize({
      siteName: row.site_name as string,
      tagline: row.tagline as string,
      logoUrl: row.logo_url as string | null,
      primaryColor: row.primary_color as string,
    });
  } catch {
    return { ...DEFAULT_BRANDING };
  }
}

export async function updateBranding(
  actor: Profile, raw: Record<string, unknown>,
): Promise<SiteBranding> {
  if (actor.role !== "admin") fail(403, "Only an admin can do this.");
  const branding = parseBrandingInput(raw);
  const mode = getMode();
  if (mode === "demo") {
    getDemoStore().branding = branding;
    return branding;
  }
  if (mode === "unconfigured")
    fail(503, "Hopevia is not configured yet, so branding cannot be saved.");
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  if (!serviceKey)
    fail(503, "Branding cannot be saved yet: SUPABASE_SERVICE_ROLE_KEY " +
      "is not set in the server env vars.");
  const url = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").replace(/\/$/, "");
  const res = await fetch(`${url}/rest/v1/site_settings?on_conflict=id`, {
    method: "POST",
    headers: {
      apikey: serviceKey, Authorization: `Bearer ${serviceKey}`,
      "Content-Type": "application/json",
      Prefer: "resolution=merge-duplicates,return=representation",
    },
    body: JSON.stringify({
      id: 1, site_name: branding.siteName, tagline: branding.tagline,
      logo_url: branding.logoUrl, primary_color: branding.primaryColor,
      updated_at: nowIso(),
    }),
    cache: "no-store",
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    if (res.status === 404 || /site_settings/.test(text))
      fail(503, "Branding table is not set up yet. Run the site_settings " +
        "SQL block from supabase/schema.sql in the Supabase SQL Editor, then save again.");
    fail(500, "Branding could not be saved. Please try again.");
  }
  return branding;
}
