import type { Metadata } from "next";
import Link from "next/link";
import { CATEGORIES } from "@/lib/categories";

// Loop 115 Minor: this root page used to say "Campaign not found" for
// every wrong URL. Generic wording here; campaign wording lives in
// app/campaigns/[slug]/not-found.tsx.
export const metadata: Metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <div className="mx-auto max-w-xl px-4 py-20 text-center">
      <h1 className="text-3xl font-bold text-heading">Page not found</h1>
      <p className="mt-3 text-muted">This page may have been removed or the link is wrong.</p>
      {/* UI Round 7: a dead end becomes a way back in — search by
          theme/name (GoFundMe discovery guidance) or jump to a
          category, instead of one lone button (audit #10). */}
      <form action="/discover" method="get" role="search"
        className="mx-auto mt-7 flex max-w-md items-center gap-2 rounded-full border border-line bg-card p-1.5 shadow-sm focus-within:border-teal-brand focus-within:ring-2 focus-within:ring-teal-brand/30">
        <input name="q" type="search" placeholder="Search campaigns…"
          aria-label="Search campaigns"
          className="min-w-0 flex-1 bg-transparent px-4 py-2.5 text-ink outline-none" />
        <button type="submit"
          className="shrink-0 rounded-full bg-teal-brand px-6 py-2.5 font-semibold text-white hover:bg-teal-dark">
          Search
        </button>
      </form>
      <div className="mt-5 flex flex-wrap justify-center gap-2">
        {CATEGORIES.map((c) => (
          <Link key={c.id} href={`/discover?category=${c.slug}`}
            className="inline-flex min-h-11 items-center rounded-full border border-line bg-card px-4 text-sm font-semibold text-muted hover:text-heading focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-brand">
            {c.name}
          </Link>
        ))}
      </div>
      <Link href="/discover" className="mt-7 inline-flex min-h-11 items-center rounded-full bg-teal-brand px-8 py-3.5 font-bold text-white hover:bg-teal-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-brand focus-visible:ring-offset-2">
        Browse campaigns
      </Link>
    </div>
  );
}
