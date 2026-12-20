import Link from "next/link";
import CampaignCard from "@/components/CampaignCard";
import ConfigNotice from "@/components/ConfigNotice";
import SearchSuggestions from "@/components/SearchSuggestions";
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
// P6 "Ending soon" chip: live campaigns closing within a week — the
// same <=7-day line the card urgency colour uses.
const ENDING_SOON_DAYS = 7;
const PAGE_SIZE = 6;
// UIR12: category landing intro (Kickstarter category-page pattern) —
// one honest line per locked category, shown when filtered.
const CATEGORY_INTROS: Record<string, string> = {
  education: "Fees, books, classrooms and scholarships — help someone keep learning.",
  health: "Treatment, surgery and recovery costs for people who need care now.",
  community: "Neighbourhood projects that lift a whole street, village or town.",
  business: "Small shops, tools and ideas getting their first real chance.",
  emergency: "Urgent help after floods, fires and sudden loss — time matters here.",
  environment: "Trees, clean water and cleaner air for the places we all share.",
};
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
    verified: first(raw.verified),
    ending: first(raw.ending),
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
  // P6 chips: only the exact "1" turns them on — a bogus value is
  // ignored, same whitelist habit as category/sort/status.
  const verifiedOnly = params.verified === "1";
  const endingSoon = params.ending === "1";
  const hasFilters = Boolean(
    params.q || category || status || verifiedOnly || endingSoon || sort !== "newest",
  );
  if (getMode() === "unconfigured") return <ConfigNotice />;
  const repo = getRepository();
  const requestedPage = Number(params.page ?? 1) || 1;
  // CampaignQuery has no verified/ending filter, so those two chips
  // filter the full matching set here and this page slices it — the
  // result count and pagination stay exact (never a filtered page of
  // six with a wrong total). Without the chips the repository pages
  // as before. Load-more was skipped: it would need client state and
  // would break the URL-paged contract the tests pin (Loop 183).
  const [categories, fetched] = await Promise.all([
    repo.listCategories(),
    repo.listCampaigns({
      search: params.q, categorySlug: category, sort, status,
      page: verifiedOnly || endingSoon ? 1 : requestedPage,
      pageSize: verifiedOnly || endingSoon ? Number.MAX_SAFE_INTEGER : PAGE_SIZE,
    }),
  ]);
  const result = verifiedOnly || endingSoon
    ? (() => {
        const items = fetched.items.filter((c) =>
          (!verifiedOnly || c.creatorVerified) &&
          (!endingSoon || (c.status === "live" && c.daysLeft <= ENDING_SOON_DAYS)));
        const total = items.length;
        const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
        const page = Math.min(Math.max(1, Math.floor(requestedPage) || 1), totalPages);
        return {
          items: items.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
          total, page, totalPages,
          ...(fetched.suggestion ? { suggestion: fetched.suggestion } : {}),
        };
      })()
    : fetched;
  const link = (patch: Record<string, string | undefined>) => {
    const merged = {
      q: params.q, category, sort, status,
      verified: verifiedOnly ? "1" : undefined,
      ending: endingSoon ? "1" : undefined,
      ...patch,
    };
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(merged)) if (v) qs.set(k, v);
    return `/discover?${qs.toString()}`;
  };
  const chip = (active: boolean) =>
    `inline-flex min-h-11 items-center rounded-full px-4 py-3 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-brand focus-visible:ring-offset-2 ${
      active ? "bg-navy text-white" : "border border-line bg-card text-muted hover:text-heading"
    }`;
  return (
    <div className="mx-auto max-w-6xl px-4 py-10">
      <h1 className="text-3xl font-bold text-heading">
        {category ? `${CATEGORIES.find((c) => c.slug === category)?.name ?? ""} campaigns` : "Discover campaigns"}
      </h1>
      {category && CATEGORY_INTROS[category] && (
        <p className="mt-2 max-w-2xl text-muted">{CATEGORY_INTROS[category]}</p>
      )}
      <p className="mt-2 text-muted" aria-live="polite">
        {`${result.total} campaign${result.total === 1 ? "" : "s"} found`}
        {params.q ? <> for “{params.q}”</> : null}
        {verifiedOnly ? " · verified creators only" : ""}
        {endingSoon ? ` · ending within ${ENDING_SOON_DAYS} days` : ""}
        . Demo — contributions are simulated.
        {/* Loop 208 Note 1: Funded + Ending soon can never match
            (ending-soon only keeps live campaigns) — say why instead
            of leaving a bare 0 with both chips highlighted. */}
        {status === "funded" && endingSoon
          ? " Funded campaigns have already met their goal, so none of them are ending soon — remove the Ending soon filter to see them."
          : ""}
      </p>

      {/* UIR14: active-filter chips with one-tap remove (Kickstarter
          filter pattern) — each chip drops only its own filter. */}
      {hasFilters && (
        <div className="mt-4 flex flex-wrap items-center gap-2" aria-label="Active filters">
          <span className="text-sm font-semibold text-muted">Active filters:</span>
          {[
            params.q ? { label: `Search: ${params.q}`, href: link({ q: undefined }) } : null,
            category ? { label: CATEGORIES.find((c) => c.slug === category)?.name ?? category, href: link({ category: undefined }) } : null,
            status ? { label: status === "live" ? "Live" : "Funded", href: link({ status: undefined }) } : null,
            verifiedOnly ? { label: "Verified only", href: link({ verified: undefined }) } : null,
            endingSoon ? { label: "Ending soon", href: link({ ending: undefined }) } : null,
            sort !== "newest" ? { label: `Sort: ${SORTS.find((s) => s.value === sort)?.label ?? sort}`, href: link({ sort: "newest" }) } : null,
          ].filter(Boolean).map((f) => (
            <Link key={f!.label} href={f!.href}
              aria-label={`Remove filter ${f!.label}`}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-navy px-4 py-3 text-sm font-semibold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-brand focus-visible:ring-offset-2">
              {f!.label} <span aria-hidden="true">×</span>
            </Link>
          ))}
          <Link href="/discover" className="inline-flex min-h-11 items-center px-2 text-sm font-semibold text-teal-dark underline">
            Clear all
          </Link>
        </div>
      )}

      {/* Search + sort on one line (stacked on mobile): sort is a
          proper dropdown, visually separate from the filter chips
          (audit #7 — sort pills looked identical to filters). Both
          are plain GET forms, so every view stays a shareable URL. */}
      <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center">
        <form action="/discover" method="get" role="search"
          className="flex min-w-0 flex-1 items-center gap-2 rounded-full border border-line bg-card p-1.5 shadow-sm focus-within:border-teal-brand focus-within:ring-2 focus-within:ring-teal-brand/30">
          {/* key remounts the box when q changes, so Back/Forward never
              leaves a stale word that disagrees with the URL (Loop 136). */}
          {/* Loop 158: no maxLength — paste must not be silently cut; the server caps the query. */}
          <input key={params.q ?? ""} name="q" type="search" defaultValue={params.q ?? ""} placeholder="Search by cause, name or keyword…"
            aria-label="Search campaigns" list="discover-search-suggestions"
            autoComplete="off"
            className="min-w-0 flex-1 bg-transparent px-4 py-2.5 outline-none" />
          <SearchSuggestions id="discover-search-suggestions" values={[
            ...result.items.map((c) => c.title),
            ...result.items.map((c) => c.creatorName),
            ...categories.map((c) => c.name),
          ]} />
          {category && <input type="hidden" name="category" value={category} />}
          {status && <input type="hidden" name="status" value={status} />}
          {verifiedOnly && <input type="hidden" name="verified" value="1" />}
          {endingSoon && <input type="hidden" name="ending" value="1" />}
          <input type="hidden" name="sort" value={sort} />
          <button type="submit" className="shrink-0 rounded-full bg-teal-brand px-6 py-2.5 font-semibold text-white hover:bg-teal-dark">Search</button>
        </form>
        <form action="/discover" method="get" className="flex shrink-0 items-center gap-2">
          {params.q && <input type="hidden" name="q" value={params.q} />}
          {category && <input type="hidden" name="category" value={category} />}
          {status && <input type="hidden" name="status" value={status} />}
          {verifiedOnly && <input type="hidden" name="verified" value="1" />}
          {endingSoon && <input type="hidden" name="ending" value="1" />}
          <label htmlFor="discover-sort" className="text-sm font-semibold text-muted">
            Sort
          </label>
          <select id="discover-sort" name="sort" defaultValue={sort}
            className="min-h-11 rounded-full border border-line bg-card px-4 py-2.5 font-semibold text-heading shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-brand">
            {SORTS.map((s) => (
              <option key={s.value} value={s.value}>{s.label}</option>
            ))}
          </select>
          <button type="submit"
            className="min-h-11 shrink-0 rounded-full border border-line bg-card px-5 font-semibold text-teal-dark shadow-sm hover:text-heading focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-brand">
            Apply
          </button>
        </form>
      </div>

      {/* One filter row: categories + Verified only + Ending soon.
          Status keeps its own small row below — it answers a
          different question (open vs funded) than the chips. */}
      <div className="mt-5 flex flex-wrap gap-2" id="categories" role="group" aria-label="Campaign filters">
        <Link href={link({ category: undefined, page: undefined })}
          aria-current={!category ? "true" : undefined}
          className={chip(!category)}>All</Link>
        {categories.map((c) => (
          <Link key={c.id} href={link({ category: c.slug, page: undefined })}
            aria-current={category === c.slug ? "true" : undefined}
            className={chip(category === c.slug)}>{c.name}</Link>
        ))}
        <Link href={link({ verified: verifiedOnly ? undefined : "1", page: undefined })}
          aria-current={verifiedOnly ? "true" : undefined}
          className={chip(verifiedOnly)}>✓ Verified only</Link>
        <Link href={link({ ending: endingSoon ? undefined : "1", page: undefined })}
          aria-current={endingSoon ? "true" : undefined}
          className={chip(endingSoon)}>Ending soon</Link>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <span className="text-sm font-medium text-muted">Status:</span>
        {STATUSES.map((st) => (
          <Link key={st.label} href={link({ status: st.value, page: undefined })}
            aria-current={status === st.value ? "true" : undefined}
            className={`inline-flex min-h-11 items-center rounded-full px-4 py-3 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-brand focus-visible:ring-offset-2 ${status === st.value ? "bg-teal-brand text-white" : "border border-line bg-card text-muted hover:text-heading"}`}>{st.label}</Link>
        ))}
        {hasFilters && (
          <Link href="/discover" className="inline-flex min-h-11 items-center px-2 py-3 text-sm font-bold text-red-700">
            Clear all filters
          </Link>
        )}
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
          <p className="mt-6 text-sm font-semibold text-heading">Or browse a category</p>
          <div className="mt-3 flex flex-wrap justify-center gap-2">
            {CATEGORIES.map((cat) => (
              <Link key={cat.id} href={link({ category: cat.slug, q: undefined, page: undefined })}
                className="inline-flex min-h-11 items-center rounded-full border border-line bg-card px-4 py-2.5 text-sm font-semibold text-muted hover:text-heading focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-brand">{cat.name}</Link>
            ))}
          </div>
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
              className="inline-flex min-h-11 items-center rounded-full border border-line bg-card px-4 py-2.5 font-semibold text-muted hover:text-heading focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-brand">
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
                className={`flex h-11 min-w-11 items-center justify-center rounded-full px-2 font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-brand ${p === result.page ? "bg-navy text-white" : "border border-line bg-card text-muted hover:text-heading"}`}>
                {p}
              </Link>
            ),
          )}
          {result.page < result.totalPages && (
            <Link href={link({ page: String(result.page + 1) })}
              className="inline-flex min-h-11 items-center rounded-full border border-line bg-card px-4 py-2.5 font-semibold text-muted hover:text-heading focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-brand">
              Next →
            </Link>
          )}
        </nav>
      )}
    </div>
  );
}
