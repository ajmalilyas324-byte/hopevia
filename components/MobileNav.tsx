"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { fetchMe } from "@/lib/client/api";

// P8: icon + label bottom nav with an active state (audit #6 — it was
// five text labels, no icons, no way to tell where you are, and
// Dashboard/Giving were shown to signed-out visitors who only hit a
// login wall). Auth comes from the same /api/me + hopevia-auth-changed
// signal the Header uses, so the two never disagree. Until the first
// /api/me answer lands, guest items show — the same default the
// Header renders (Sign in) before its fetch resolves.
type Item = { href: string; label: string; icon: React.ReactNode; match: (path: string) => boolean };

const iconCls = "h-6 w-6";
const icons = {
  home: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
      strokeLinecap="round" strokeLinejoin="round" className={iconCls} aria-hidden="true">
      <path d="M3 10.5 12 3l9 7.5" /><path d="M5 9.5V21h14V9.5" />
      <path d="M9.5 21v-6h5v6" />
    </svg>
  ),
  discover: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
      strokeLinecap="round" strokeLinejoin="round" className={iconCls} aria-hidden="true">
      <circle cx="12" cy="12" r="9" /><path d="m15.5 8.5-2 5-5 2 2-5z" />
    </svg>
  ),
  create: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4"
      strokeLinecap="round" className={iconCls} aria-hidden="true">
      <path d="M12 5v14M5 12h14" />
    </svg>
  ),
  dashboard: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
      strokeLinecap="round" strokeLinejoin="round" className={iconCls} aria-hidden="true">
      <rect x="3.5" y="3.5" width="7" height="7" rx="1.5" />
      <rect x="13.5" y="3.5" width="7" height="7" rx="1.5" />
      <rect x="3.5" y="13.5" width="7" height="7" rx="1.5" />
      <rect x="13.5" y="13.5" width="7" height="7" rx="1.5" />
    </svg>
  ),
  giving: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
      strokeLinecap="round" strokeLinejoin="round" className={iconCls} aria-hidden="true">
      <path d="M12 20.5s-7.5-4.6-9.3-9C1.4 8 3.6 4.9 6.9 4.9c2 0 3.9 1.1 5.1 2.9 1.2-1.8 3.1-2.9 5.1-2.9 3.3 0 5.5 3.1 4.2 6.6-1.8 4.4-9.3 9-9.3 9z" />
    </svg>
  ),
  how: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
      strokeLinecap="round" strokeLinejoin="round" className={iconCls} aria-hidden="true">
      <circle cx="12" cy="12" r="9" /><path d="M12 11v5" /><path d="M12 8h.01" />
    </svg>
  ),
  signIn: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
      strokeLinecap="round" strokeLinejoin="round" className={iconCls} aria-hidden="true">
      <circle cx="12" cy="8" r="4" /><path d="M4.5 20.5c1.2-3.4 4-5 7.5-5s6.3 1.6 7.5 5" />
    </svg>
  ),
};

const startsWith = (prefix: string) => (path: string) =>
  path === prefix || path.startsWith(`${prefix}/`);

export default function MobileNav() {
  const pathname = usePathname() ?? "/";
  const [signedIn, setSignedIn] = useState(false);
  const refresh = useCallback(() => {
    fetchMe()
      .then((me) => setSignedIn(Boolean(me.profile)))
      .catch(() => setSignedIn(false));
  }, []);
  useEffect(() => {
    refresh();
    window.addEventListener("hopevia-auth-changed", refresh);
    // Loop 127: login/logout in another tab writes "hopevia-auth".
    const onStorage = (e: StorageEvent) => {
      if (e.key === "hopevia-auth") refresh();
    };
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener("hopevia-auth-changed", refresh);
      window.removeEventListener("storage", onStorage);
    };
  }, [refresh]);

  const items: Item[] = [
    { href: "/", label: "Home", icon: icons.home, match: (p) => p === "/" },
    {
      href: "/discover", label: "Discover", icon: icons.discover,
      match: (p) => startsWith("/discover")(p) || startsWith("/campaigns")(p),
    },
    { href: "/create", label: "Start", icon: icons.create, match: startsWith("/create") },
    ...(signedIn
      ? [
          { href: "/dashboard", label: "Dashboard", icon: icons.dashboard, match: startsWith("/dashboard") },
          { href: "/my-contributions", label: "Giving", icon: icons.giving, match: startsWith("/my-contributions") },
        ]
      : [
          { href: "/how-it-works", label: "How it works", icon: icons.how, match: startsWith("/how-it-works") },
          { href: "/login", label: "Sign in", icon: icons.signIn, match: startsWith("/login") },
        ]),
  ];
  return (
    <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-card pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] lg:hidden" aria-label="Mobile">
      <div className="grid grid-cols-5">
        {items.map((item) => {
          const active = item.match(pathname);
          const isStart = item.href === "/create";
          return (
            <Link key={item.href} href={item.href}
              aria-current={active ? "page" : undefined}
              className={`flex min-h-14 flex-col items-center justify-center gap-0.5 whitespace-nowrap px-0.5 py-1.5 text-center text-[12px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-teal-brand ${
                active ? "font-bold text-teal-dark" : "font-medium text-muted"
              }`}>
              {isStart ? (
                <span className="flex h-9 w-9 items-center justify-center rounded-full bg-teal-brand text-white">
                  {item.icon}
                </span>
              ) : (
                item.icon
              )}
              {item.label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
