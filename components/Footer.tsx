import Link from "next/link";
import type { SiteBranding } from "@/lib/branding";

export default function Footer({ branding }: { branding: SiteBranding }) {
  return (
    <footer className="border-t border-line bg-card pb-24 lg:pb-0">
      <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-8 text-sm text-muted sm:flex-row sm:items-center sm:justify-between">
        <p>
          <span className="font-bold text-heading">{branding.siteName}</span>
          {branding.tagline ? ` — ${branding.tagline}` : ""}
        </p>
        <nav aria-label="Footer" className="flex flex-wrap gap-x-5 gap-y-2">
          <Link href="/discover" className="inline-flex min-h-11 items-center hover:text-heading">Discover</Link>
          <Link href="/how-it-works" className="inline-flex min-h-11 items-center hover:text-heading">How it works</Link>
          <Link href="/about" className="inline-flex min-h-11 items-center hover:text-heading">About</Link>
          <Link href="/contact" className="inline-flex min-h-11 items-center hover:text-heading">Contact</Link>
          <Link href="/privacy" className="inline-flex min-h-11 items-center hover:text-heading">Privacy</Link>
          <Link href="/terms" className="inline-flex min-h-11 items-center hover:text-heading">Terms</Link>
        </nav>
        <p>Demo project — contributions are simulated, no real money moves.</p>
      </div>
    </footer>
  );
}
