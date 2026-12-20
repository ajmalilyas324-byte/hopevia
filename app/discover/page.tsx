import Link from "next/link";
import CampaignCard from "@/components/CampaignCard";
import ConfigNotice from "@/components/ConfigNotice";
import { CATEGORIES } from "@/lib/categories";
import { getMode } from "@/lib/config";
import { getRepository } from "@/lib/data/repository";
import { pageWindow } from "@/lib/pagination";
import type { CampaignSort } from "@/lib/types";

// Speed: the HTML renders per request (searchParams / slug), so
// it is never a cached copy; the public data fetch underneath is
// cached 30s and cleared at once by any successful write
// (Loop 190, lib/cache-tags.ts).
export const revalidate = 30;

// Loop 149: canonical address (filters/sorts are views of this page).
export const metadata = { alternates: { canonical: "/discover" } };

const SORTS: Array<{ value: CampaignSort; label: string }> = [
  { value: "newest", label: "Newest" },
  { value: "ending-soon", label: "Ending soon" },
  { value: "most-funded", label: "Most funded %" },
  { value: "most-raised", label: "Most raised" },
  { value: "most-supporters", label: "Most supporters" },
];
const STATUSES = [
  { value: undefined, label: "All open" },
  { value: "live", label: "Live" },
  { value: "funded", label: "Funded" },
] as const;
export default async function DiscoverPage({
  searchParams,
}: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const raw = await searchParams;
  // Duplicate params (?q=a&q=b) arrive as arrays — take the first value
  // instead of crashing on .trim() (Loop 06). q is capped at 100 chars.
  const first = (v: string | string[] | undefined) =>
    Array.isArray(v) ? v[0] : v;
  // Loop 152 Note: cap q at 100 chars, dropping a word the cap cuts
  // in half — a partial tail word would become an impossible extra
  // search condition ("maya xxx…" finding nothing).
  const capQ = (v: string | undefined) => {
    if (!v || v.length <= 100) return v;
    const cut = v.slice(0, 100);
    const sp = cut.lastIndexOf(" ");
    return sp > 0 ? cut.slice(0, sp) : cut;
  };
  const params = {
    q: capQ(first(raw.q)),
    category: first(raw.category)?.trim().toLowerCase(),
    sort: first(raw.sort),
    status: first(raw.status),
    page: first(raw.page),
  };
  const sort = (SORTS.some((s) => s.value === params.sort) ? params.sort : "newest") as CampaignSort;
  const status = params.status === "live" || params.status === "funded"
    ? params.status : undefined;
  // Loop 147: category is whitelisted like sort/status — a bogus or stale
  // ?category= value falls back to "All" instead of silently showing 0
  // campaigns with no pill highlighted and the bogus value stuck in the
  // search form's hidden input.
  const category = CATEGORIES.some((c) => c.slug === params.category)
    ? params.category : undefined;
  const hasFilters = Boolean(params.q || category || status || sort !== "newest");
  if (getMode() === "unconfigured") return <ConfigNotice />;
  const repo = getRepository();
  const [categories, result] = await Promise.all([
    repo.listCategories(),
    repo.listCampaigns({
      search: params.q, categorySlug: category, sort, status,
      page: Number(params.page ?? 1) || 1, pageSize: 6,
    }),
  ]);
  const link = (patch: Record<string, string | undefined>) => {
    const merged = { q: params.q, category, sort, status, ...patch };
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(merged)) if (v) qs.set(k, v);
    return `/discover?${qs.toString()}`;
  };
  return (
    <div className="mx-auto max-w-6xl px-4 py-10">
      <h1 className="text-3xl font-bold text-heading">Discover campaigns</h1>
      <p className="mt-2 text-muted">
        {`${result.total} campaign${result.total === 1 ? "" : "s"} found`}
        {params.q ? <> for “{params.q}”</> : null}. Demo — contributions are simulated.
      </p>
      <form action="/discover" method="get" role="search"
        className="mt-6 flex max-w-xl items-center gap-2 rounded-full border border-line bg-card p-1.5 shadow-sm focus-within:border-teal-brand focus-within:ring-2 focus-within:ring-teal-brand/30">
        {/* key remounts the box when q changes, so Back/Forward never
            leaves a stale word that disagrees with the URL (Loop 136). */}
        {/* Loop 158: no maxLength — paste must not be silently cut; the server caps the query. */}
        <input key={params.q ?? ""} name="q" type="search" defaultValue={params.q ?? ""} placeholder="Search campaigns…"
          aria-label="Search campaigns" className="min-w-0 flex-1 bg-transparent px-4 py-2.5 outline-none" />
        {category && <input type="hidden" name="category" value={category} />}
        {status && <input type="hidden" name="status" value={status} />}
        <input type="hidden" name="sort" value={sort} />
        <button type="submit" className="shrink-0 rounded-full bg-teal-brand px-6 py-2.5 font-semibold text-white hover:bg-teal-dark">Search</button>
      </form>

      <div className="mt-6 flex flex-wrap gap-2" id="categories">
        <Link href={link({ category: undefined, page: undefined })}
          aria-current={!category ? "true" : undefined}
          className={`rounded-full px-5 py-2.5 font-semibold ${!category ? "bg-navy text-white" : "border border-line bg-card text-muted"}`}>All</Link>
        {categories.map((c) => (
          <Link key={c.id} href={link({ category: c.slug, page: undefined })}
            aria-current={category === c.slug ? "true" : undefined}
            className={`rounded-full px-5 py-2.5 font-semibold ${category === c.slug ? "bg-navy text-white" : "border border-line bg-card text-muted"}`}>{c.name}</Link>
        ))}
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <span className="text-sm font-medium text-muted">Status:</span>
        {STATUSES.map((st) => (
          <Link key={st.label} href={link({ status: st.value, page: undefined })}
            aria-current={status === st.value ? "true" : undefined}
            className={`rounded-full px-4 py-3 text-sm font-semibold ${status === st.value ? "bg-teal-brand text-white" : "border border-line bg-card text-muted"}`}>{st.label}</Link>
        ))}
        {hasFilters && (
          <Link href="/discover" className="px-2 py-3 text-sm font-bold text-red-700">
            Clear all filters
          </Link>
        )}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <span className="text-sm font-medium text-muted">Sort by:</span>
        {SORTS.map((s) => (
          <Link key={s.value} href={link({ sort: s.value, page: undefined })}
            aria-current={sort === s.value ? "true" : undefined}
            className={`rounded-full px-4 py-3 text-sm font-semibold ${sort === s.value ? "bg-teal-brand text-white" : "border border-line bg-card text-muted"}`}>{s.label}</Link>
        ))}
      </div>

      {result.items.length === 0 ? (
        <div className="mt-8 rounded-2xl border border-line bg-card px-6 py-14 text-center">
          <p className="text-lg font-semibold text-heading">No campaigns found</p>
          {result.suggestion ? (
            <p className="mt-2 text-muted">
              Did you mean{" "}
              <Link href={link({ q: result.suggestion, page: undefined })}
                className="font-bold text-teal-dark underline">
                {result.suggestion}
              </Link>
              ?
            </p>
          ) : (
            <p className="mt-2 text-muted">Try a different search word or category.</p>
          )}
          <Link href="/discover" className="mt-5 inline-block rounded-full bg-teal-brand px-6 py-3 font-semibold text-white">Clear filters</Link>
        </div>
      ) : (
        <section className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-3" aria-label="Campaign results">
          {result.items.map((c) => <CampaignCard key={c.id} campaign={c} />)}
        </section>
      )}

      {result.total > 0 && (
        <p className="mt-8 text-center text-sm text-muted">
          Showing {(result.page - 1) * 6 + 1}–
          {Math.min(result.total, result.page * 6)} of {result.total} campaigns
        </p>
      )}
      {result.totalPages > 1 && (
        <nav className="mt-4 flex flex-wrap items-center justify-center gap-2" aria-label="Pagination">
          {result.page > 1 && (
            <Link href={link({ page: String(result.page - 1) })}
              className="rounded-full border border-line bg-card px-4 py-2.5 font-semibold text-muted">
              ← Previous
            </Link>
          )}
          {/* Loop 185: windowed numbers (first/last/current ±2, "…"
              between) — never one link per page at scale. */}
          {pageWindow(result.page, result.totalPages).map((p, i) =>
            p === "ellipsis" ? (
              <span key={`gap-${i}`} aria-hidden="true"
                className="flex h-11 w-11 items-center justify-center font-semibold text-muted">
                …
              </span>
            ) : (
              <Link key={p} href={link({ page: String(p) })}
                aria-current={p === result.page ? "page" : undefined}
                className={`flex h-11 min-w-11 items-center justify-center rounded-full px-2 font-semibold ${p === result.page ? "bg-navy text-white" : "border border-line bg-card text-muted"}`}>
                {p}
              </Link>
            ),
          )}
          {result.page < result.totalPages && (
            <Link href={link({ page: String(result.page + 1) })}
              className="rounded-full border border-line bg-card px-4 py-2.5 font-semibold text-muted">
              Next →
            </Link>
          )}
        </nav>
      )}
    </div>
  );
}
