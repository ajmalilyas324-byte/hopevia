/**
 * Which backend the app runs on (second-Muse Week 2 review, 19 Dec 2026).
 *
 * - "supabase": NEXT_PUBLIC_SUPABASE_URL + NEXT_PUBLIC_SUPABASE_ANON_KEY
 *   are set — real database + Supabase Auth. This always wins, even if
 *   DEMO_MODE is also set, so a stray demo flag can never shadow the
 *   real database.
 * - "demo": no Supabase env, but DEMO_MODE=true was set EXPLICITLY —
 *   the labelled local demo store with seeded demo accounts.
 * - "unconfigured": neither. The app must NOT silently fall back to
 *   demo accounts in production (anyone could sign in as the demo
 *   admin), so pages/APIs show a clear configuration error instead.
 *   Set the Supabase env vars for real use, or DEMO_MODE=true for a
 *   deliberate demo deployment.
 */
export type Mode = "demo" | "supabase" | "unconfigured";

export const CONFIG_ERROR =
  "Hopevia is not configured yet: set NEXT_PUBLIC_SUPABASE_URL and " +
  "NEXT_PUBLIC_SUPABASE_ANON_KEY for the real database, or set " +
  "DEMO_MODE=true for a deliberate demo deployment. Demo accounts are " +
  "never enabled automatically.";

/**
 * Loop 200: env values pasted with surrounding spaces must work, and a
 * half-finished Supabase config must fail closed with the clear
 * configuration message — never a generic 500, and never a silent
 * fall-through to the demo accounts (known demo admin password).
 * Every reader of the Supabase env vars goes through supabaseEnv() /
 * serviceRoleKey() so trimming happens in exactly one place.
 */
export function supabaseEnv(): { url: string; anonKey: string } {
  return {
    url: (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").trim()
      .replace(/\/+$/, ""),
    anonKey: (process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "").trim(),
  };
}

export function serviceRoleKey(): string {
  return (process.env.SUPABASE_SERVICE_ROLE_KEY ?? "").trim();
}

/** .env.example placeholders left in place count as not configured. */
function isPlaceholder(value: string): boolean {
  return /your[-_]/i.test(value);
}

export function getMode(): Mode {
  const { url, anonKey } = supabaseEnv();
  if (url && anonKey && !isPlaceholder(url) && !isPlaceholder(anonKey))
    return "supabase";
  // One var set (or a placeholder left behind) is a half-finished
  // config: report it, do not drop into demo mode.
  if (url || anonKey) return "unconfigured";
  if ((process.env.DEMO_MODE ?? "").trim().toLowerCase() === "true")
    return "demo";
  return "unconfigured";
}
