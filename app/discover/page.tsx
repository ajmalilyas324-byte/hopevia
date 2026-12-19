import Link from "next/link";
import CampaignCard from "@/components/CampaignCard";
import ConfigNotice from "@/components/ConfigNotice";
import { getMode } from "@/lib/config";
import { getRepository } from "@/lib/data/repository";
import type { CampaignSort } from "@/lib/types";

// Always fresh: newly approved campaigns and contributions show at once.
export const dynamic = "force-dynamic";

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
  const params = {
    q: first(raw.q)?.slice(0, 100),
    category: first(raw.category)?.toLowerCase(),
    sort: first(raw.sort),
    status: first(raw.status),
    page: first(raw.page),
  };
  const sort = (SORTS.some((s) => s.value === params.sort) ? params.sort : "newest") as CampaignSort;
  const status = params.status === "live" || params.status === "funded"
    ? params.status : undefined;
  const hasFilters = Boolean(params.q || params.category || status || sort !== "newest");
  if (getMode() === "unconfigured") return <ConfigNotice />;
  const repo = getRepository();
  const [categories, result] = await Promise.all([
    repo.listCategories(),
    repo.listCampaigns({
      search: params.q, categorySlug: params.category, sort, status,
      page: Number(params.page ?? 1) || 1, pageSize: 6,
    }),
  ]);
  const link = (patch: Record<string, string | undefined>) => {
    const merged = { q: params.q, category: params.category, sort, status, ...patch };
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(merged)) if (v) qs.set(k, v);
    return `/discover?${qs.toString()}`;
  };
  return (
    <div className="mx-auto max-w-6xl px-4 py-10">
      <h1 className="text-3xl font-bold text-navy">Discover campaigns</h1>
      <p className="mt-2 text-muted">
        {result.total} campaign{result.total === 1 ? "" : "s"} found
        {params.q ? <> for “{params.q}”</> : null}. Demo — contributions are simulated.
      </p>
      <form action="/discover" method="get"
        className="mt-6 flex max-w-xl items-center gap-2 rounded-full border border-line bg-white p-1.5 shadow-sm">
        <input name="q" type="search" maxLength={100} defaultValue={params.q ?? ""} placeholder="Search campaigns…"
          aria-label="Search campaigns" className="min-w-0 flex-1 bg-transparent px-4 py-2.5 outline-none" />
        {params.category && <input type="hidden" name="category" value={params.category} />}
        {status && <input type="hidden" name="status" value={status} />}
        <input type="hidden" name="sort" value={sort} />
        <button type="submit" className="shrink-0 rounded-full bg-teal-brand px-6 py-2.5 font-semibold text-white hover:bg-teal-dark">Search</button>
      </form>

      <div className="mt-6 flex flex-wrap gap-2" id="categories">
        <Link href={link({ category: undefined, page: undefined })}
          className={`rounded-full px-5 py-2.5 font-semibold ${!params.category ? "bg-navy text-white" : "border border-line bg-white text-muted"}`}>All</Link>
        {categories.map((c) => (
          <Link key={c.id} href={link({ category: c.slug, page: undefined })}
            className={`rounded-full px-5 py-2.5 font-semibold ${params.category === c.slug ? "bg-navy text-white" : "border border-line bg-white text-muted"}`}>{c.name}</Link>
        ))}
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <span className="text-sm font-medium text-muted">Status:</span>
        {STATUSES.map((st) => (
          <Link key={st.label} href={link({ status: st.value, page: undefined })}
            aria-current={status === st.value ? "true" : undefined}
            className={`rounded-full px-4 py-2 text-sm font-semibold ${status === st.value ? "bg-teal-brand text-white" : "border border-line bg-white text-muted"}`}>{st.label}</Link>
        ))}
        {hasFilters && (
          <Link href="/discover" className="px-2 py-2 text-sm font-bold text-red-700">
            Clear all filters
          </Link>
        )}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <span className="text-sm font-medium text-muted">Sort by:</span>
        {SORTS.map((s) => (
          <Link key={s.value} href={link({ sort: s.value, page: undefined })}
            className={`rounded-full px-4 py-2 text-sm font-semibold ${sort === s.value ? "bg-teal-brand text-white" : "border border-line bg-white text-muted"}`}>{s.label}</Link>
        ))}
      </div>

      {result.items.length === 0 ? (
        <div className="mt-8 rounded-2xl border border-line bg-white px-6 py-14 text-center">
          <p className="text-lg font-semibold text-navy">No campaigns found</p>
          <p className="mt-2 text-muted">Try a different search word or category.</p>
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
              className="rounded-full border border-line bg-white px-4 py-2.5 font-semibold text-muted">
              ← Previous
            </Link>
          )}
          {Array.from({ length: result.totalPages }, (_, i) => i + 1).map((p) => (
            <Link key={p} href={link({ page: String(p) })}
              aria-current={p === result.page ? "page" : undefined}
              className={`flex h-11 w-11 items-center justify-center rounded-full font-semibold ${p === result.page ? "bg-navy text-white" : "border border-line bg-white text-muted"}`}>
              {p}
            </Link>
          ))}
          {result.page < result.totalPages && (
            <Link href={link({ page: String(result.page + 1) })}
              className="rounded-full border border-line bg-white px-4 py-2.5 font-semibold text-muted">
              Next →
            </Link>
          )}
        </nav>
      )}
    </div>
  );
}
