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

/** WCAG AA for normal text: white button/link text on the darker
 * shade must reach this, or the colour is too light (Loop 134). */
export const MIN_BRAND_CONTRAST = 4.5;

/** Contrast ratio of white text on darkerShade(hex). */
export function contrastWithWhite(hex: string): number {
  const n = parseInt(darkerShade(hex).slice(1), 16);
  const lin = (v: number) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  };
  const lum = 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) +
    0.0722 * lin(n & 255);
  return 1.05 / (lum + 0.05);
}
