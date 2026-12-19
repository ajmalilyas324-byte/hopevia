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

export function getMode(): Mode {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (url && key && !url.includes("your-project-ref")) return "supabase";
  if ((process.env.DEMO_MODE ?? "").trim().toLowerCase() === "true")
    return "demo";
  return "unconfigured";
}
