import Link from "next/link";
import CampaignCard from "@/components/CampaignCard";
import CampaignImage from "@/components/CampaignImage";
import ConfigNotice from "@/components/ConfigNotice";
import SearchSuggestions from "@/components/SearchSuggestions";
import { CATEGORIES } from "@/lib/categories";
import { getMode } from "@/lib/config";
import { getRepository } from "@/lib/data/repository";
import { daysLeftLabel, formatUSD, supporterLabel } from "@/lib/progress";
import { getBranding } from "@/lib/server/branding";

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
  const [categories, page, stats, branding] = await Promise.all([
    repo.listCategories(),
    // Loop 208: fetch one extra so Trending can show six campaigns
    // that are not the Featured one (no duplicate on the first screen).
    repo.listCampaigns({ categorySlug: category, sort: "most-funded", pageSize: 7 }),
    repo.getStats(),
    getBranding(),
  ]);
  const siteName = branding.siteName;
  // P4 + Loop 208: the featured campaign is the strongest LIVE one in
  // the current view (the list is already most-funded first) — a
  // funded campaign sits at 100%+ and would otherwise always win the
  // hero, sending Contribute clicks to a goal already met. Only when
  // nothing is live does the strongest funded one feature. Trending
  // below excludes the featured campaign so the first screen never
  // shows the same campaign twice. With no campaigns at all the hero
  // keeps a plain Start/Browse pair instead.
  const featured = page.items.find((c) => c.status === "live") ?? page.items[0];
  const trending = page.items.filter((c) => c.id !== featured?.id).slice(0, 6);
  const trustItems = [
    { mark: "✓", title: "Admin-reviewed", body: "Every campaign is checked before it goes live." },
    // UI-Deploy-Verify Minor 2: verified is an admin toggle (Loop 170),
    // not an identity-confirmation step — say admin-approved, matching
    // the detail page, never claim an identity check that does not exist.
    { mark: "✓", title: "Verified creators", body: "A ✓ badge means an admin approved the creator." },
    { mark: "↩", title: "Refund support", body: "If a campaign is removed, demo contributions are refunded." },
    {
      mark: "♥",
      title: supporterLabel(stats.supporters),
      body: stats.isSampleData
        ? "Sample demo data — contributions are simulated."
        : `${formatUSD(stats.raised)} raised in simulated demo contributions.`,
    },
  ];
  const steps = [
    { n: "1", title: "Start a campaign", body: "Tell your story, set a goal in USD and an end date." },
    { n: "2", title: "Admin review", body: "We check the creator and campaign details before it goes live." },
    { n: "3", title: "Get support", body: "Supporters contribute (demo — no real money) and follow your updates." },
  ];
  return (
    <div>
      {/* P4 hero: navy band (stays navy in dark mode too, like the
          navy buttons), headline + search + category chips on the
          left, featured campaign card on the right. */}
      <section className="bg-navy text-white">
        {/* UI-Deploy-Verify Minor 1: minmax(0,1fr) + min-w-0 children —
            a plain grid track sizes to min-content and pushed the hero
            42px past a 360px phone (side scroll, cut search button). */}
        <div className="mx-auto grid max-w-6xl grid-cols-[minmax(0,1fr)] items-center gap-10 px-4 py-12 sm:py-16 lg:grid-cols-2">
          <div className="min-w-0">
            <h1 className="text-4xl font-bold leading-tight sm:text-5xl">
              Small help. <span className="text-teal-light">Big change.</span>
            </h1>
            <p className="mt-3 max-w-xl text-lg text-slate-200">
              Support campaigns for education, health and community —
              every campaign is reviewed before it goes live.
            </p>
            <form action="/discover" method="get" role="search"
              className="mt-7 flex max-w-xl items-center gap-2 rounded-full border border-line bg-card p-1.5 shadow-sm focus-within:border-teal-brand focus-within:ring-2 focus-within:ring-teal-brand/30">
              <input name="q" type="search" placeholder="Search campaigns…"
                aria-label="Search campaigns" list="home-search-suggestions"
                autoComplete="off"
                className="min-w-0 flex-1 bg-transparent px-4 py-2.5 text-ink outline-none" />
              <SearchSuggestions id="home-search-suggestions" values={[
                ...page.items.map((c) => c.title),
                ...page.items.map((c) => c.creatorName),
                ...categories.map((c) => c.name),
              ]} />
              <button type="submit"
                className="shrink-0 rounded-full bg-teal-brand px-6 py-2.5 font-semibold text-white hover:bg-teal-dark">
                Search
              </button>
            </form>
            {/* UI Round 7: theme quick-searches under the box —
                GoFundMe's own guidance is to search a general theme
                ("animal shelters"); a blank box gives no starting
                point. Labelled "Try", not "Popular": Hopevia has no
                search-volume data to claim popularity honestly. */}
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <span className="text-sm font-semibold text-slate-300">Try:</span>
              {["water", "school", "surgery", "trees"].map((term) => (
                <Link key={term} href={`/discover?q=${term}`}
                  className="inline-flex min-h-11 items-center rounded-full bg-white/10 px-4 text-sm font-semibold text-slate-100 hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-light">
                  {term}
                </Link>
              ))}
            </div>
            <div className="mt-6 flex flex-wrap gap-2" id="categories">
              <Link href="/" aria-current={!category ? "true" : undefined}
                className={`inline-flex min-h-11 items-center rounded-full px-5 font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-light ${!category ? "bg-teal-brand text-white" : "bg-white/10 text-slate-100 hover:bg-white/20"}`}>
                All
              </Link>
               {/* Loop 159: all six categories, not slice(0,4) — two categories'
                  campaigns were unreachable from home, and which two depended
                  on backend ordering. Chips wrap (flex-wrap above). */}
              {categories.map((c) => (
                <Link key={c.id} href={`/?category=${c.slug}`} aria-current={category === c.slug ? "true" : undefined}
                  className={`inline-flex min-h-11 items-center rounded-full px-5 font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-light ${category === c.slug ? "bg-teal-brand text-white" : "bg-white/10 text-slate-100 hover:bg-white/20"}`}>
                  {c.name}
                </Link>
              ))}
            </div>
            <p className="mt-6 text-sm font-semibold text-teal-light">
              ✓ Admin-reviewed · Verified creators · Demo — no real money moves
            </p>
          </div>

          {featured ? (
            <article className="min-w-0 overflow-hidden rounded-3xl bg-card text-ink shadow-lg">
              <div className="relative">
                <CampaignImage imageUrl={featured.imageUrl} categorySlug={featured.categorySlug}
                  categoryName={featured.categoryName} alt={featured.title} />
                <span className="absolute bottom-4 left-4 rounded-full bg-card px-3 py-1 text-xs font-bold text-amber-700 shadow-sm">
                  ★ Featured
                </span>
                {featured.creatorVerified && (
                  <span className="absolute right-4 top-4 rounded-full bg-teal-brand px-3 py-1 text-xs font-bold text-white shadow-sm">
                    ✓ Verified
                  </span>
                )}
              </div>
              <div className="p-5 sm:p-6">
                <h2 dir="auto" className="break-words [overflow-wrap:anywhere] text-xl font-bold leading-snug text-heading">
                  {featured.title}
                </h2>
                <div className="mt-4 h-2.5 overflow-hidden rounded-full bg-line" role="progressbar"
                  aria-valuenow={Math.min(100, featured.percent)} aria-valuemin={0} aria-valuemax={100}>
                  <div className="h-full rounded-full bg-teal-brand"
                    style={{ width: `${Math.min(100, featured.percent)}%` }} />
                </div>
                <div className="mt-3 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                  <span className="font-bold text-teal-dark">
                    {formatUSD(featured.raised)} raised
                    <span className="font-semibold text-muted"> of {formatUSD(featured.goalAmount)} goal</span>
                  </span>
                  <span className="text-sm text-muted">
                    {supporterLabel(featured.supporters)} ·{" "}
                    {featured.status === "funded" ? "Funded" : daysLeftLabel(featured.daysLeft, featured.endDate)}
                  </span>
                </div>
                <Link href={`/campaigns/${featured.slug}`}
                  className="mt-4 inline-flex min-h-11 items-center rounded-full bg-teal-brand px-7 font-bold text-white hover:bg-teal-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-brand focus-visible:ring-offset-2">
                  Contribute
                </Link>
              </div>
            </article>
          ) : (
            <div className="min-w-0 rounded-3xl bg-white/10 p-6 sm:p-8">
              <h2 className="text-2xl font-bold">Be the first to start a campaign</h2>
              <p className="mt-2 text-slate-200">
                No campaigns are live in this category yet. Start one and
                an admin will review it before it goes live.
              </p>
              <Link href="/create"
                className="mt-5 inline-flex min-h-11 items-center rounded-full bg-teal-brand px-7 font-bold text-white hover:bg-teal-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-light">
                Start a campaign
              </Link>
            </div>
          )}
        </div>
      </section>

      <div className="mx-auto max-w-6xl px-4">
        {/* Trust strip: honest demo copy only — no guarantee wording,
            sample stats labelled as sample (plan: Honest limits). */}
        <section aria-label="Why supporters trust us"
          className="mt-8 grid gap-4 rounded-2xl border border-line bg-card p-5 shadow-sm sm:grid-cols-2 sm:p-6 lg:grid-cols-4">
          {trustItems.map((t) => (
            <div key={t.title} className="flex gap-3">
              <span aria-hidden="true"
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-teal-50 text-lg font-bold text-teal-dark">
                {t.mark}
              </span>
              <div className="min-w-0">
                <p className="font-bold text-heading">{t.title}</p>
                <p className="mt-0.5 text-sm leading-relaxed text-muted">{t.body}</p>
              </div>
            </div>
          ))}
        </section>

        <div className="mt-12 flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-3xl font-bold text-heading">Trending campaigns</h2>
          <Link href="/discover"
            className="inline-flex min-h-11 items-center font-bold text-teal-dark hover:underline">
            See all →
          </Link>
        </div>
        {page.items.length === 0 ? (
          <p className="mt-6 rounded-2xl border border-line bg-card px-6 py-12 text-center text-muted">
            No campaigns yet in this category. <Link href="/" className="font-semibold text-teal-dark">See all campaigns</Link>
          </p>
        ) : trending.length === 0 ? (
          <p className="mt-6 rounded-2xl border border-line bg-card px-6 py-12 text-center text-muted">
            The featured campaign above is the only one in this category so far.{" "}
            <Link href="/discover" className="font-semibold text-teal-dark">See all campaigns</Link>
          </p>
        ) : (
          <section className="mt-6 grid gap-6 sm:grid-cols-2 lg:grid-cols-3" aria-label="Campaigns">
            {trending.map((c) => <CampaignCard key={c.id} campaign={c} />)}
          </section>
        )}

        <section aria-label={`How ${siteName} works`} className="mt-14">
          <h2 className="text-3xl font-bold text-heading">How {siteName} works</h2>
          <div className="mt-6 grid gap-6 sm:grid-cols-3">
            {steps.map((s) => (
              <div key={s.n} className="rounded-2xl border border-line bg-card p-6 shadow-sm">
                <span aria-hidden="true"
                  className="flex h-11 w-11 items-center justify-center rounded-full bg-teal-brand text-lg font-bold text-white">
                  {s.n}
                </span>
                <h3 className="mt-4 text-lg font-bold text-heading">{s.title}</h3>
                <p className="mt-1.5 leading-relaxed text-muted">{s.body}</p>
              </div>
            ))}
          </div>
          <Link href="/how-it-works"
            className="mt-4 inline-flex min-h-11 items-center font-bold text-teal-dark hover:underline">
            Read the full guide →
          </Link>
        </section>

        {/* Success-story band, plainly labelled a sample story — it is
            illustrative demo copy, not a real person's testimonial. */}
        <section aria-label="Sample success story"
          className="mt-10 rounded-3xl bg-teal-50 p-6 sm:p-10">
          <p className="text-xs font-bold uppercase tracking-wide text-teal-dark">
            Sample story — demo data
          </p>
          <div className="mt-4 flex flex-col gap-6 sm:flex-row sm:items-center">
            <span aria-hidden="true"
              className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-navy text-2xl font-bold text-white">
              M
            </span>
            <figure className="min-w-0 flex-1">
              <blockquote className="text-xl font-bold leading-snug text-heading sm:text-2xl">
                “My final semester fee was covered in 12 days. Supporters
                could see every update and receipt I posted.”
              </blockquote>
              <figcaption className="mt-2 text-muted">
                — Maya Chen, nursing student · Sample campaign, funded
              </figcaption>
            </figure>
            <Link href="/create"
              className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-full bg-teal-brand px-7 font-bold text-white hover:bg-teal-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-brand focus-visible:ring-offset-2">
              Start yours
            </Link>
          </div>
        </section>

        <div className="py-10 text-center">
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
    </div>
  );
}
