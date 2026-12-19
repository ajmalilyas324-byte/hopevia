/**
 * Site branding (Admin -> Branding): site name, tagline, logo and
 * primary colour, editable by an admin with no code change. Shared by
 * server and client so the shape/defaults can never drift.
 * Storage: `site_settings` table (id = 1) in Supabase mode, the demo
 * store in demo mode, these defaults when unconfigured or when the
 * table does not exist yet on a live database.
 */
export interface SiteBranding {
  siteName: string;
  tagline: string;
  /** https URL or an uploaded image as a data URL; null = letter block. */
  logoUrl: string | null;
  /** #RRGGBB — overrides --color-teal-brand site-wide. */
  primaryColor: string;
}

export const DEFAULT_BRANDING: SiteBranding = {
  siteName: "Hopevia",
  tagline: "Small help. Big change.",
  logoUrl: null,
  primaryColor: "#009688",
};

export const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

/** Darker shade for --color-teal-dark (hover states): scale RGB by 0.82. */
export function darkerShade(hex: string): string {
  if (!HEX_COLOR_RE.test(hex)) return DEFAULT_BRANDING.primaryColor;
  const n = parseInt(hex.slice(1), 16);
  const scale = (v: number) => Math.round(v * 0.82);
  const r = scale((n >> 16) & 255), g = scale((n >> 8) & 255), b = scale(n & 255);
  return `#${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}
