import type { Metadata } from "next";
import type { CSSProperties } from "react";
import Footer from "@/components/Footer";
import Header from "@/components/Header";
import MobileNav from "@/components/MobileNav";
import { darkerShade } from "@/lib/branding";
import { getBranding } from "@/lib/server/branding";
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
  return {
    title: siteTitle,
    description: siteDescription,
    // Admin-set logo doubles as the browser-tab icon; otherwise the
    // built-in app/icon.svg heart is used.
    ...(branding.logoUrl ? { icons: { icon: branding.logoUrl } } : {}),
    // Share preview (Loop 59): og/twitter tags so a shared live-demo link
    // shows a proper title/description card instead of a bare URL.
    openGraph: {
      title: siteTitle, description: siteDescription,
      siteName: branding.siteName, type: "website",
    },
    twitter: { card: "summary", title: siteTitle, description: siteDescription },
  };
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
        <Header branding={branding} />
        <main className="pb-20 md:pb-0">{children}</main>
        <Footer branding={branding} />
        <MobileNav />
      </body>
    </html>
  );
}
