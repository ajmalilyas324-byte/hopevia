import {
  DEFAULT_BRANDING, HEX_COLOR_RE, MIN_BRAND_CONTRAST, contrastWithWhite,
  type SiteBranding,
} from "../branding";
import { getMode, serviceRoleKey, supabaseEnv } from "../config";
import { adminDisplayName } from "../display-name";
import type { Profile } from "../types";
import {
  charCount, cleanSingleLineText, exceedsCharLimit, truncateChars,
  truncateCodePoints,
} from "../validation";
import { ApiError } from "./service";
import { getDemoStore, newId, nowIso } from "./store";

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


/** Decode numeric/named entities so &#111;nload= cannot hide a handler. */
function decodeEntities(text: string): string {
  return text
    .replace(/&#x([0-9a-f]+);?/g, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);?/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&colon;/g, ":").replace(/&tab;/g, "\t")
    .replace(/&newline;/g, "\n").replace(/&sol;/g, "/")
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
}

/**
 * An SVG logo is only ever shown via <img>/favicon (scripts do not run
 * there), but reject active/external content anyway so the stored file
 * stays safe even if it is ever inlined later.
 */
function svgHasActiveContent(base64: string): boolean {
  const svg = decodeEntities(
    Buffer.from(base64, "base64").toString("utf8").toLowerCase());
  if (/<(script|foreignobject|iframe|use|image|style|animate|set)\b/.test(svg))
    return true;
  if (svg.includes("<!doctype") || svg.includes("<!entity")) return true;
  if (/[\s/]on\w+\s*=/.test(svg)) return true;
  if (svg.includes("javascript:") || svg.includes("@import")) return true;
  // Any href/src that is not a same-document fragment can load outside.
  if (/(?:href|src)\s*=\s*["']?\s*(?!#)/.test(svg)) return true;
  return false;
}

/**
 * Loop 186: a data-URL logo must really be the image type it claims
 * (magic bytes for PNG/JPEG/WebP, an <svg element for SVG) — a text
 * file renamed/encoded as image/png used to save and then render as
 * a broken image in every header.
 */
function dataLogoSignatureOk(kind: string, base64: string): boolean {
  if (kind === "svg+xml") {
    const svg = Buffer.from(base64, "base64").toString("utf8").toLowerCase();
    return /<svg[\s>]/.test(svg);
  }
  const head = Buffer.from(base64.slice(0, 88), "base64");
  if (kind === "png")
    return head.length >= 8 &&
      [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
        .every((b, i) => head[i] === b);
  if (kind === "jpeg")
    return head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 &&
      head[2] === 0xff;
  if (kind === "webp")
    return head.length >= 12 &&
      head.toString("ascii", 0, 4) === "RIFF" &&
      head.toString("ascii", 8, 12) === "WEBP";
  return false;
}

const fail = (status: number, message: string): never => {
  throw new ApiError(status, message);
};

/** Only ever hand the UI values that are safe to render/inject. */
function sanitize(raw: Partial<SiteBranding>): SiteBranding {
  // Loop 139: a stored name/tagline of invisible or bidi characters
  // must never reach the site header.
  const cleanName = typeof raw.siteName === "string"
    ? truncateChars(cleanSingleLineText(raw.siteName), 40) : "";
  const siteName = cleanName || DEFAULT_BRANDING.siteName;
  const tagline = typeof raw.tagline === "string"
    ? truncateChars(cleanSingleLineText(raw.tagline), 80) : DEFAULT_BRANDING.tagline;
  const logoMatch = typeof raw.logoUrl === "string"
    ? DATA_LOGO_RE.exec(raw.logoUrl) : null;
  let logoOk = false;
  if (typeof raw.logoUrl === "string" && raw.logoUrl &&
      raw.logoUrl.length <= MAX_LOGO_DATA_URL_LENGTH) {
    if (logoMatch) {
      // Loop 186: a stored fake data logo never reaches the UI.
      logoOk = dataLogoSignatureOk(logoMatch[1], logoMatch[2]) &&
        (logoMatch[1] !== "svg+xml" || !svgHasActiveContent(logoMatch[2]));
    } else if (raw.logoUrl.startsWith("https://") && !/\s/.test(raw.logoUrl)) {
      try {
        const u = new URL(raw.logoUrl);
        logoOk = !u.username && !u.password;
      } catch { logoOk = false; }
    }
  }
  const logoUrl = logoOk ? (raw.logoUrl as string) : null;
  // A too-light colour saved before the guard (or written straight to
  // the database) must never reach the site (Loop 134).
  const primaryColor = typeof raw.primaryColor === "string" &&
    HEX_COLOR_RE.test(raw.primaryColor) &&
    contrastWithWhite(raw.primaryColor) >= MIN_BRAND_CONTRAST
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
    if (!dataLogoSignatureOk(match![1], base64))
      fail(400, "That uploaded logo is not a real " +
        (match![1] === "svg+xml" ? "SVG" : match![1].toUpperCase()) +
        " image. Please upload a real PNG, JPG, WebP or SVG logo.");
    if (match![1] === "svg+xml" && svgHasActiveContent(base64))
      fail(400, "That SVG contains scripts or external content and " +
        "cannot be used as a logo. Please upload a plain SVG, PNG, JPG " +
        "or WebP.");
    return logo;
  }
  if (logo.length > 500)
    fail(400, "Logo URL is too long (max 500 characters).");
  let parsed: URL;
  try { parsed = new URL(logo); }
  catch { return fail(400, "Logo URL is not a valid URL."); }
  if (parsed!.protocol !== "https:")
    fail(400, "Logo URL must start with https://.");
  if (/\s/.test(logo))
    fail(400, "Logo URL cannot contain spaces.");
  if (parsed!.username || parsed!.password)
    fail(400, "Logo URL cannot contain a username or password — the " +
      "URL is public on the site. Use a plain public image URL.");
  return logo;
}

/** Validate an admin branding submission; throws ApiError(400) cleanly. */
export function parseBrandingInput(raw: Record<string, unknown>): SiteBranding {
  const siteName = typeof raw.siteName === "string"
    ? cleanSingleLineText(raw.siteName) : "";
  if (charCount(siteName) < 1 || exceedsCharLimit(siteName, 40))
    fail(400, "Site name must be between 1 and 40 characters.");
  const tagline = typeof raw.tagline === "string"
    ? cleanSingleLineText(raw.tagline) : "";
  if (exceedsCharLimit(tagline, 80))
    fail(400, "Tagline is too long (max 80 characters).");
  const primaryColor = typeof raw.primaryColor === "string"
    ? raw.primaryColor.trim() : "";
  if (!HEX_COLOR_RE.test(primaryColor))
    fail(400, "Primary colour must be a hex colour like #009688.");
  if (contrastWithWhite(primaryColor) < MIN_BRAND_CONTRAST)
    fail(400, "That colour is too light — white button text would be " +
      "hard to read on it. Please choose a darker colour.");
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
  const { url, anonKey } = supabaseEnv();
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

/**
 * Loop 166: a branding save leaves an admin audit row (who changed
 * the site name/logo/colour, old -> new), readable on
 * /admin/activity. The logo itself is never copied into the log —
 * only whether it changed. Best-effort: branding already saved, so
 * a failed audit insert (e.g. schema block not run yet on live)
 * must not report the save as failed.
 */
function brandingAuditDetail(
  oldB: SiteBranding, newB: SiteBranding,
): string {
  const parts: string[] = [];
  if (oldB.siteName !== newB.siteName)
    parts.push(`Site name “${oldB.siteName}” -> “${newB.siteName}”`);
  if (oldB.tagline !== newB.tagline)
    parts.push(`Tagline “${oldB.tagline}” -> “${newB.tagline}”`);
  if (oldB.primaryColor !== newB.primaryColor)
    parts.push(`Primary colour ${oldB.primaryColor} -> ${newB.primaryColor}`);
  if (oldB.logoUrl !== newB.logoUrl)
    parts.push(newB.logoUrl ? "Logo changed" : "Logo removed");
  return parts.length ? parts.join("; ") + "." : "Branding saved (no changes).";
}

export async function updateBranding(
  actor: Profile, raw: Record<string, unknown>,
): Promise<SiteBranding> {
  if (actor.role !== "admin") fail(403, "Only an admin can do this.");
  const branding = parseBrandingInput(raw);
  const mode = getMode();
  if (mode === "demo") {
    const store = getDemoStore();
    const detail = brandingAuditDetail(sanitize(store.branding), branding);
    store.branding = branding;
    store.adminAuditLog.push({
      id: newId(), actorId: actor.id,
      actorLabel: adminDisplayName(actor.name, actor.email),
      action: "branding_update", targetType: "site_settings",
      targetId: "1", targetLabel: "Site branding",
      detail: truncateCodePoints(detail, 1900), createdAt: nowIso(),
    });
    return branding;
  }
  if (mode === "unconfigured")
    fail(503, "Hopevia is not configured yet, so branding cannot be saved.");
  const serviceKey = serviceRoleKey();
  if (!serviceKey)
    fail(503, "Branding cannot be saved yet: SUPABASE_SERVICE_ROLE_KEY " +
      "is not set in the server env vars.");
  const { url } = supabaseEnv();
  // Loop 166: read the current row first (service key, uncached) so
  // the audit detail can say old -> new accurately.
  let oldBranding: SiteBranding = { ...DEFAULT_BRANDING };
  try {
    const oldRes = await fetch(
      `${url}/rest/v1/site_settings?select=site_name,tagline,logo_url,primary_color&id=eq.1`,
      { headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` },
        cache: "no-store" });
    if (oldRes.ok) {
      const rows = await oldRes.json() as Array<Record<string, unknown>>;
      if (rows[0]) oldBranding = sanitize({
        siteName: rows[0].site_name as string,
        tagline: rows[0].tagline as string,
        logoUrl: rows[0].logo_url as string | null,
        primaryColor: rows[0].primary_color as string,
      });
    }
  } catch { /* audit detail falls back to defaults; save proceeds */ }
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
  // Loop 166 audit row via the service key (the table's insert
  // policy is admin-as-self; branding saves have no user token here,
  // and the admin check above already ran). Best-effort.
  try {
    await fetch(`${url}/rest/v1/admin_audit_log`, {
      method: "POST",
      headers: {
        apikey: serviceKey, Authorization: `Bearer ${serviceKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        actor_id: actor.id,
        actor_label: adminDisplayName(actor.name, actor.email),
        action: "branding_update", target_type: "site_settings",
        target_id: "1", target_label: "Site branding",
        detail: truncateCodePoints(
          brandingAuditDetail(oldBranding, branding), 1900),
      }),
      cache: "no-store",
    });
  } catch (e) {
    console.error("branding audit log insert failed", e);
  }
  return branding;
}
