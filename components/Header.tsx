"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import type { SiteBranding } from "@/lib/branding";
import { api, fetchMe, notifyAuthChanged, type MeResponse } from "@/lib/client/api";
import ThemeToggle from "@/components/ThemeToggle";

export default function Header({ branding }: { branding: SiteBranding }) {
  const router = useRouter();
  const pathname = usePathname();
  const [me, setMe] = useState<MeResponse | null>(null);
  // Loop 186: a logo that fails to load (host down, 404, hotlink
  // block) falls back to the site-name initial box, keyed by src so
  // a changed logo is tried again.
  const [failedLogoSrc, setFailedLogoSrc] = useState<string | null>(null);
  const refresh = useCallback(() => {
    fetchMe().then(setMe).catch(() => setMe({ profile: null, unread: 0, mode: "unconfigured" }));
  }, []);
  useEffect(() => {
    refresh();
    window.addEventListener("hopevia-auth-changed", refresh);
    // Loop 127: login/logout in another tab writes "hopevia-auth";
    // refresh this tab's header + server-rendered page to match.
    const onStorage = (e: StorageEvent) => {
      if (e.key !== "hopevia-auth") return;
      refresh();
      router.refresh();
    };
    window.addEventListener("storage", onStorage);
    // Loop 217: badge freshness — refetch when the tab regains
    // focus/visibility, not only on mount or auth change.
    const onVisible = () => { if (document.visibilityState === "visible") refresh(); };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", refresh);
    return () => {
      window.removeEventListener("hopevia-auth-changed", refresh);
      window.removeEventListener("storage", onStorage);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", refresh);
    };
  }, [refresh, router]);
  // Loop 217: client navigation keeps the header mounted, so the
  // unread badge went stale until a full reload — refresh per route.
  useEffect(() => { refresh(); }, [pathname, refresh]);
  async function signOut() {
    await api("/api/auth/logout", { method: "POST" }).catch(() => null);
    notifyAuthChanged();
    router.push("/");
    router.refresh();
  }
  const profile = me?.profile;
  return (
    <header className="sticky top-0 z-40 border-b border-line bg-card">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-1.5 gap-y-2 px-2 py-3 min-[360px]:px-3 sm:gap-x-2 sm:px-4">
        <Link href="/" aria-label={`${branding.siteName} home`} className="flex min-h-11 min-w-0 items-center gap-2.5">
          {branding.logoUrl && failedLogoSrc !== branding.logoUrl ? (
            // Plain <img>: the logo may be any https URL or an uploaded
            // data URL chosen by the admin (next/image would need a
            // remote-host allowlist).
            // eslint-disable-next-line @next/next/no-img-element
            <img src={branding.logoUrl} alt=""
              onError={() => setFailedLogoSrc(branding.logoUrl)}
              className="h-9 w-9 shrink-0 rounded-xl object-cover min-[360px]:h-10 min-[360px]:w-10" />
          ) : (
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-teal-brand text-xl font-bold text-white min-[360px]:h-10 min-[360px]:w-10">
              {branding.siteName.charAt(0).toUpperCase() || "H"}
            </span>
          )}
          <span className="hidden min-w-0 max-w-24 truncate text-lg font-bold text-heading min-[360px]:block min-[420px]:max-w-40 sm:max-w-56 sm:text-xl">
            {branding.siteName}
          </span>
        </Link>
        <nav aria-label="Main" className="hidden items-center gap-3 whitespace-nowrap text-sm text-muted lg:flex">
          <Link href="/discover" className="inline-flex min-h-11 items-center hover:text-heading">Discover</Link>
          <Link href="/how-it-works" className="inline-flex min-h-11 items-center hover:text-heading">How it works</Link>
          <Link href="/saved" className="inline-flex min-h-11 items-center hover:text-heading">Saved</Link>
          {profile && <Link href="/dashboard" className="inline-flex min-h-11 items-center hover:text-heading">Dashboard</Link>}
          {profile && <Link href="/my-campaigns" className="inline-flex min-h-11 items-center hover:text-heading">My campaigns</Link>}
          {profile && <Link href="/my-contributions" className="inline-flex min-h-11 items-center hover:text-heading">My Contributions</Link>}
          {profile && <Link href="/settings" className="inline-flex min-h-11 items-center hover:text-heading">Settings</Link>}
          {profile?.role === "admin" && (
            <Link href="/admin" className="inline-flex min-h-11 items-center font-semibold text-teal-dark">Admin</Link>
          )}
        </nav>
        <div className="flex shrink-0 items-center gap-1 min-[360px]:gap-1.5 sm:gap-2">
          {profile ? (
            <>
              <Link href="/notifications" aria-label={`Notifications${me && me.unread ? `, ${me.unread} unread` : ""}`}
                className="relative flex h-11 w-9 items-center justify-center rounded-full border border-line text-lg min-[360px]:w-10">
                <span aria-hidden="true">🔔</span>
                {me && me.unread > 0 && (
                  <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-red-600 px-1 text-[11px] font-bold text-white">
                    {me.unread > 99 ? "99+" : me.unread}
                  </span>
                )}
              </Link>
              <Link href="/settings" aria-label="Settings"
                className="flex h-11 w-9 items-center justify-center rounded-full border border-line text-lg min-[360px]:w-10 lg:hidden">
                <span aria-hidden="true">⚙️</span>
              </Link>
              <span dir="auto" className="hidden max-w-32 truncate font-semibold text-heading 2xl:block">{profile.name}</span>
              <button type="button" onClick={signOut}
                className="hidden rounded-full border-2 border-teal-brand px-4 py-2 font-semibold text-teal-dark sm:block">
                Sign out
              </button>
            </>
          ) : (
            <Link href="/login" className="whitespace-nowrap rounded-full border-2 border-teal-brand px-2.5 py-2 font-semibold text-teal-dark min-[360px]:px-3 sm:px-4">
              Sign in
            </Link>
          )}
          <ThemeToggle />
          <Link href="/create" className="whitespace-nowrap rounded-full bg-teal-brand px-2.5 py-2.5 font-semibold text-white hover:bg-teal-dark min-[360px]:px-3 sm:px-4">
            <span className="sm:hidden">Start</span>
            <span className="hidden sm:inline">Start a campaign</span>
          </Link>
        </div>
      </div>
      {me?.mode === "unconfigured" && (
        <p className="bg-red-50 px-4 py-1.5 text-center text-xs font-semibold text-red-800">
          {branding.siteName} is not configured yet — set the Supabase env vars, or
          DEMO_MODE=true for a deliberate demo. Demo accounts are off.
        </p>
      )}
      {me?.mode === "demo" && (
        <p className="bg-amber-50 px-4 py-1.5 text-center text-xs font-semibold text-amber-800">
          Demo mode — local demo accounts and data (reset on server restart).
          Contributions are simulated, no real money moves.
        </p>
      )}
    </header>
  );
}
