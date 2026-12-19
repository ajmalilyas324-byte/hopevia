import Link from "next/link";
import type { SiteBranding } from "@/lib/branding";

export default function Footer({ branding }: { branding: SiteBranding }) {
  return (
    <footer className="border-t border-line bg-card pb-24 md:pb-0">
      <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-8 text-sm text-muted sm:flex-row sm:items-center sm:justify-between">
        <p>
          <span className="font-bold text-heading">{branding.siteName}</span>
          {branding.tagline ? ` — ${branding.tagline}` : ""}
        </p>
        <nav className="flex flex-wrap gap-x-5 gap-y-2">
          <Link href="/discover" className="hover:text-heading">Discover</Link>
          <Link href="/how-it-works" className="hover:text-heading">How it works</Link>
          <Link href="/about" className="hover:text-heading">About</Link>
        </nav>
        <p>Demo project — contributions are simulated, no real money moves.</p>
      </div>
    </footer>
  );
}
