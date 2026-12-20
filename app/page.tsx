import Link from "next/link";
import CampaignCard from "@/components/CampaignCard";
import ConfigNotice from "@/components/ConfigNotice";
import { CATEGORIES } from "@/lib/categories";
import { getMode } from "@/lib/config";
import { getRepository } from "@/lib/data/repository";
import { formatUSD, supporterLabel } from "@/lib/progress";

// Speed: the HTML renders per request (searchParams / slug), so
// it is never a cached copy; the public data fetch underneath is
// cached 30s and cleared at once by any successful write
// (Loop 190, lib/cache-tags.ts).
export const revalidate = 30;

// Loop 149: canonical address, so duplicate-URL variants never split
// search ranking (middleware also 308-redirects them here).
export const metadata = { alternates: { canonical: "/" } };

export default async function HomePage({
  searchParams,
}: { searchParams: Promise<{ category?: string | string[] }> }) {
  const rawCategory = (await searchParams).category;
  // Loop 147 (same class as Discover): whitelist the category — a bogus
  // ?category= falls back to "All" with its pill highlighted, and case/
  // spaces fold the same way the data layer already did for results.
  const normalized = (Array.isArray(rawCategory) ? rawCategory[0] : rawCategory)
    ?.trim().toLowerCase();
  const category = CATEGORIES.some((c) => c.slug === normalized)
    ? normalized : undefined;
  if (getMode() === "unconfigured") return <ConfigNotice />;
  const repo = getRepository();
  const [categories, page, stats] = await Promise.all([
    repo.listCategories(),
    repo.listCampaigns({ categorySlug: category, sort: "most-funded", pageSize: 6 }),
    repo.getStats(),
  ]);
  return (
    <div className="mx-auto max-w-6xl px-4">
      <section className="py-10 text-center sm:py-14">
        <h1 className="text-4xl font-bold leading-tight text-heading sm:text-5xl">
          Small help. <span className="text-teal-dark">Big change.</span>
        </h1>
        <p className="mx-auto mt-3 max-w-xl text-lg text-muted">
          Support real campaigns for education, health and community.
        </p>
        <form action="/discover" method="get" role="search"
          className="mx-auto mt-7 flex max-w-xl items-center gap-2 rounded-full border border-line bg-card p-1.5 shadow-sm focus-within:border-teal-brand focus-within:ring-2 focus-within:ring-teal-brand/30">
          <input name="q" type="search" placeholder="Search campaigns…"
            aria-label="Search campaigns"
            className="min-w-0 flex-1 bg-transparent px-4 py-2.5 outline-none" />
          <button type="submit"
            className="shrink-0 rounded-full bg-teal-brand px-6 py-2.5 font-semibold text-white hover:bg-teal-dark">
            Search
          </button>
        </form>
        <div className="mt-6 flex flex-wrap justify-center gap-2" id="categories">
          <Link href="/" aria-current={!category ? "true" : undefined}
            className={`rounded-full px-5 py-2.5 font-semibold ${!category ? "bg-navy text-white" : "border border-line bg-card text-muted"}`}>
            All
          </Link>
           {/* Loop 159: all six categories, not slice(0,4) — two categories'
              campaigns were unreachable from home, and which two depended
              on backend ordering. Chips wrap (flex-wrap above). */}
          {categories.map((c) => (
            <Link key={c.id} href={`/?category=${c.slug}`} aria-current={category === c.slug ? "true" : undefined}
              className={`rounded-full px-5 py-2.5 font-semibold ${category === c.slug ? "bg-navy text-white" : "border border-line bg-card text-muted"}`}>
              {c.name}
            </Link>
          ))}
        </div>
      </section>

      {page.items.length === 0 ? (
        <p className="rounded-2xl border border-line bg-card px-6 py-12 text-center text-muted">
          No campaigns yet in this category. <Link href="/" className="font-semibold text-teal-dark">See all campaigns</Link>
        </p>
      ) : (
        <section className="grid gap-6 pb-4 sm:grid-cols-2 lg:grid-cols-3" aria-label="Campaigns">
          {page.items.map((c) => <CampaignCard key={c.id} campaign={c} />)}
        </section>
      )}

      <div className="py-8 text-center">
        <Link href="/discover"
          className="inline-block rounded-full bg-teal-brand px-8 py-3.5 font-bold text-white hover:bg-teal-dark">
          Discover all campaigns
        </Link>
        <p className="mt-8 text-lg font-bold text-heading">
          {supporterLabel(stats.supporters)}
          <span className="mx-2 text-muted">•</span>
          {formatUSD(stats.raised)} raised
          <span className="mx-2 text-muted">•</span>
          {`${stats.campaignsFunded.toLocaleString("en-US")} campaign${stats.campaignsFunded === 1 ? "" : "s"} funded`}
        </p>
        <p className="mt-2 text-sm text-muted">
          {stats.isSampleData ? "Sample demo data — " : ""}
          contributions are simulated, no real money moves.
        </p>
      </div>
    </div>
  );
}
