"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import type { SiteBranding } from "@/lib/branding";
import { api, fetchMe, notifyAuthChanged, type MeResponse } from "@/lib/client/api";
import ThemeToggle from "@/components/ThemeToggle";

export default function Header({ branding }: { branding: SiteBranding }) {
  const router = useRouter();
  const [me, setMe] = useState<MeResponse | null>(null);
  const refresh = useCallback(() => {
    fetchMe().then(setMe).catch(() => setMe({ profile: null, unread: 0, mode: "unconfigured" }));
  }, []);
  useEffect(() => {
    refresh();
    window.addEventListener("hopevia-auth-changed", refresh);
    return () => window.removeEventListener("hopevia-auth-changed", refresh);
  }, [refresh]);
  async function signOut() {
    await api("/api/auth/logout", { method: "POST" }).catch(() => null);
    notifyAuthChanged();
    router.push("/");
    router.refresh();
  }
  const profile = me?.profile;
  return (
    <header className="sticky top-0 z-40 border-b border-line bg-card">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-4 py-3">
        <Link href="/" className="flex shrink-0 items-center gap-2.5">
          {branding.logoUrl ? (
            // Plain <img>: the logo may be any https URL or an uploaded
            // data URL chosen by the admin (next/image would need a
            // remote-host allowlist).
            // eslint-disable-next-line @next/next/no-img-element
            <img src={branding.logoUrl} alt=""
              className="h-10 w-10 rounded-xl object-cover" />
          ) : (
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-brand text-xl font-bold text-white">
              {branding.siteName.charAt(0).toUpperCase() || "H"}
            </span>
          )}
          <span className="max-w-40 truncate text-xl font-bold text-heading sm:max-w-56">
            {branding.siteName}
          </span>
        </Link>
        <nav className="hidden items-center gap-3 whitespace-nowrap text-sm text-muted lg:flex">
          <Link href="/discover" className="hover:text-heading">Discover</Link>
          <Link href="/how-it-works" className="hover:text-heading">How it works</Link>
          {profile && <Link href="/dashboard" className="hover:text-heading">Dashboard</Link>}
          {profile && <Link href="/my-campaigns" className="hover:text-heading">My campaigns</Link>}
          {profile && <Link href="/my-contributions" className="hover:text-heading">My Contributions</Link>}
          {profile && <Link href="/settings" className="hover:text-heading">Settings</Link>}
          {profile?.role === "admin" && (
            <Link href="/admin" className="font-semibold text-teal-dark">Admin</Link>
          )}
        </nav>
        <div className="flex shrink-0 items-center gap-2">
          {profile ? (
            <>
              <Link href="/notifications" aria-label={`Notifications${me && me.unread ? `, ${me.unread} unread` : ""}`}
                className="relative flex h-10 w-10 items-center justify-center rounded-full border border-line text-lg">
                <span aria-hidden="true">🔔</span>
                {me && me.unread > 0 && (
                  <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-red-600 px-1 text-[11px] font-bold text-white">
                    {me.unread}
                  </span>
                )}
              </Link>
              <Link href="/settings" aria-label="Settings"
                className="flex h-10 w-10 items-center justify-center rounded-full border border-line text-lg lg:hidden">
                <span aria-hidden="true">⚙️</span>
              </Link>
              <span className="hidden max-w-32 truncate font-semibold text-heading 2xl:block">{profile.name}</span>
              <button type="button" onClick={signOut}
                className="hidden rounded-full border-2 border-teal-brand px-4 py-2 font-semibold text-teal-dark sm:block">
                Sign out
              </button>
            </>
          ) : (
            <Link href="/login" className="rounded-full border-2 border-teal-brand px-4 py-2 font-semibold text-teal-dark">
              Sign in
            </Link>
          )}
          <ThemeToggle />
          <Link href="/create" className="whitespace-nowrap rounded-full bg-teal-brand px-4 py-2.5 font-semibold text-white hover:bg-teal-dark">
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
