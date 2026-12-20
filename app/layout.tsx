import type { Metadata, Viewport } from "next";
import type { CSSProperties } from "react";
import Footer from "@/components/Footer";
import Header from "@/components/Header";
import MobileNav from "@/components/MobileNav";
import ServiceWorkerRegister from "@/components/ServiceWorkerRegister";
import { darkerShade } from "@/lib/branding";
import { getBranding } from "@/lib/server/branding";
import { siteBaseUrl } from "@/lib/site-url";
import "./globals.css";

// Branding (name/tagline/logo/colour) is admin-editable; refresh the
// ready copy at most every 30 seconds (the save route also
// revalidates the branding cache tag immediately).
export const revalidate = 30;

export async function generateMetadata(): Promise<Metadata> {
  const branding = await getBranding();
  const siteTitle = branding.tagline
    ? `${branding.siteName} — ${branding.tagline}` : branding.siteName;
  const siteDescription =
    `${branding.siteName} is a crowdfunding platform for education, health and community campaigns. Demo project: contributions are simulated, no real money moves.`;
  const base = siteBaseUrl();
  return {
    title: siteTitle,
    description: siteDescription,
    // Absolute share-image URLs need the deployed origin (Loop 116);
    // locally relative paths still resolve against the dev origin.
    ...(base ? { metadataBase: new URL(base) } : {}),
    // Admin-set logo doubles as the browser-tab icon; otherwise the
    // built-in app/icon.svg heart is used.
    ...(branding.logoUrl ? { icons: { icon: branding.logoUrl } } : {}),
    // Share preview (Loop 59): og/twitter tags so a shared live-demo link
    // shows a proper title/description card instead of a bare URL.
    openGraph: {
      title: siteTitle, description: siteDescription,
      siteName: branding.siteName, type: "website",
      images: [{ url: "/og-image.png", width: 1200, height: 630,
        alt: `${branding.siteName} — ${branding.tagline}` }],
    },
    twitter: { card: "summary_large_image", title: siteTitle,
      description: siteDescription, images: ["/og-image.png"] },
  };
}

// Mobile browser chrome colour follows the admin primary colour (Loop 116).
export async function generateViewport(): Promise<Viewport> {
  const branding = await getBranding();
  // viewportFit cover (Loop181): page extends into notch/home-indicator
  // areas; MobileNav pads itself with env(safe-area-inset-*) to match.
  return { themeColor: branding.primaryColor, viewportFit: "cover" };
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const branding = await getBranding();
  // Primary colour override: Tailwind's teal-brand/teal-dark utilities
  // read these CSS variables, so setting them here recolours the site.
  const brandVars = {
    "--color-teal-brand": branding.primaryColor,
    "--color-teal-dark": darkerShade(branding.primaryColor),
  } as CSSProperties;
  return (
    <html lang="en" style={brandVars} suppressHydrationWarning>
      <head>
        {/* Appearance before first paint: saved choice, else System. */}
        <script dangerouslySetInnerHTML={{ __html:
          "try{var t=localStorage.getItem('hopevia-theme')||'system';" +
          "if(t==='dark'||(t==='system'&&matchMedia('(prefers-color-scheme: dark)').matches))" +
          "document.documentElement.classList.add('dark')}catch(e){}" }} />
      </head>
      <body className="min-h-screen font-sans antialiased">
        <a href="#main"
          className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-full focus:bg-teal-brand focus:px-5 focus:py-2.5 focus:font-semibold focus:text-white">
          Skip to content
        </a>
        {/* Loop 124: without JavaScript the auth/contribute panels can
            never load — say so plainly instead of a stuck "Loading…".
            Browsing campaigns works without JS (server-rendered). */}
        <noscript>
          <p className="bg-amber-50 px-4 py-3 text-center text-sm font-medium text-amber-900">
            JavaScript is off. You can browse campaigns, but signing in
            and contributing need JavaScript turned on.
          </p>
        </noscript>
        <Header branding={branding} />
        <main id="main" className="pb-20 lg:pb-0">{children}</main>
        <Footer branding={branding} />
        <MobileNav />
        <ServiceWorkerRegister />
      </body>
    </html>
  );
}
