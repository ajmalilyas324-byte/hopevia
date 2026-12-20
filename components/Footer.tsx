import Link from "next/link";
import type { SiteBranding } from "@/lib/branding";

// P9: the footer is reassurance space on a trust-sensitive product
// (audit #13) — brand + honest demo note, Explore links, and a Trust
// column (How it works / Privacy / Terms / Contact) instead of one
// thin row. All six links keep min-h-11 tap targets.
export default function Footer({ branding }: { branding: SiteBranding }) {
  return (
    <footer className="border-t border-line bg-card pb-24 lg:pb-0">
      <div className="mx-auto grid max-w-6xl gap-8 px-4 py-10 text-sm text-muted sm:grid-cols-2 lg:grid-cols-4">
        <div className="lg:col-span-2">
          <p className="text-base">
            <span className="font-bold text-heading">{branding.siteName}</span>
            {branding.tagline ? ` — ${branding.tagline}` : ""}
          </p>
          <p className="mt-2 max-w-sm leading-relaxed">
            Every campaign is admin-reviewed before it goes live, and a
            ✓ verified badge means an admin approved the creator.
          </p>
          <p className="mt-3 font-medium">
            Demo project — contributions are simulated, no real money moves.
          </p>
        </div>
        <nav aria-label="Footer" className="flex flex-col items-start">
          <p className="font-bold text-heading">Explore</p>
          <Link href="/discover" className="inline-flex min-h-11 items-center hover:text-heading">Discover</Link>
          <Link href="/about" className="inline-flex min-h-11 items-center hover:text-heading">About</Link>
          <Link href="/saved" className="inline-flex min-h-11 items-center hover:text-heading">Saved campaigns</Link>
          <Link href="/create"
            className="mt-1 inline-flex min-h-11 items-center rounded-full bg-teal-brand px-5 font-semibold text-white hover:bg-teal-dark">
            Start a campaign
          </Link>
        </nav>
        <nav aria-label="Trust and help" className="flex flex-col items-start">
          <p className="font-bold text-heading">Trust &amp; help</p>
          <Link href="/how-it-works" className="inline-flex min-h-11 items-center hover:text-heading">How it works</Link>
          <Link href="/privacy" className="inline-flex min-h-11 items-center hover:text-heading">Privacy</Link>
          <Link href="/terms" className="inline-flex min-h-11 items-center hover:text-heading">Terms</Link>
          <Link href="/contact" className="inline-flex min-h-11 items-center hover:text-heading">Contact</Link>
        </nav>
      </div>
    </footer>
  );
}
