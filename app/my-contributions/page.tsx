"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { api, fetchMe } from "@/lib/client/api";
import { formatUSD } from "@/lib/progress";
import type { ContributionWithCampaign } from "@/lib/types";

interface Totals {
  totalGiven: number; completedCount: number; campaignsSupported: number;
  refundedTotal: number; refundedCount: number; failedCount: number;
}
interface PageData {
  items: ContributionWithCampaign[]; totals: Totals;
  total: number; page: number; totalPages: number;
}
const FILTERS = [
  { value: "all", label: "All" },
  { value: "completed", label: "Completed" },
  { value: "refunded", label: "Refunded" },
  { value: "failed", label: "Failed" },
];
const STATUS_STYLE: Record<string, string> = {
  completed: "bg-teal-100 text-teal-800",
  refunded: "bg-amber-100 text-amber-800",
  failed: "bg-red-100 text-red-700",
};

export default function MyContributionsPage() {
  const router = useRouter();
  const [data, setData] = useState<PageData | null>(null);
  const [filter, setFilter] = useState("all");
  const [page, setPage] = useState(1);
  const [error, setError] = useState("");

  const load = useCallback(async (status: string, p: number) => {
    const me = await fetchMe();
    if (!me.profile) { router.replace("/login?next=/my-contributions"); return; }
    const result = await api<PageData>(
      `/api/contributions/mine?status=${status}&page=${p}&pageSize=10`);
    setData(result);
  }, [router]);

  useEffect(() => {
    load(filter, page).catch((e) =>
      setError(e instanceof Error ? e.message : "Could not load."));
  }, [load, filter, page]);

  if (!data && !error)
    return <p className="px-4 py-16 text-center text-muted">Loading your contributions…</p>;

  const t = data?.totals;
  return (
    <div className="mx-auto max-w-4xl px-4 py-8">
      <h1 className="text-3xl font-bold text-heading">My Contributions</h1>
      <p className="mt-1 text-muted">
        Every contribution you made, with its status. Demo contribution — no
        real money was charged.
      </p>
      {error && (
        <p role="alert" className="mt-5 rounded-xl bg-red-50 px-4 py-3 font-medium text-red-700">{error}</p>
      )}

      {t && (
        <section className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4" aria-label="Your giving totals">
          {[
            { label: "Total given", value: formatUSD(t.totalGiven) },
            { label: "Contributions", value: String(t.completedCount) },
            { label: "Campaigns supported", value: String(t.campaignsSupported) },
            { label: "Refunded (not counted)", value: formatUSD(t.refundedTotal) },
          ].map((card) => (
            <div key={card.label} className="rounded-2xl border border-line bg-card p-4 shadow-sm">
              <p className="text-2xl font-bold text-heading">{card.value}</p>
              <p className="mt-1 text-sm text-muted">{card.label}</p>
            </div>
          ))}
        </section>
      )}

      <div className="mt-6 flex flex-wrap gap-2" role="group" aria-label="Filter by status">
        {FILTERS.map((f) => (
          <button key={f.value} type="button"
            onClick={() => { setFilter(f.value); setPage(1); }}
            aria-pressed={filter === f.value}
            className={`rounded-full px-4 py-2 text-sm font-semibold ${filter === f.value
              ? "bg-navy text-white" : "border border-line bg-card text-muted"}`}>
            {f.label}
          </button>
        ))}
      </div>

      {data && data.items.length === 0 ? (
        <div className="mt-6 rounded-2xl border border-line bg-card px-6 py-14 text-center">
          <p className="text-lg font-semibold text-heading">
            {filter === "all" ? "No contributions yet" : `No ${filter} contributions`}
          </p>
          <p className="mt-2 text-muted">
            Find a campaign you care about and make your first demo contribution.
          </p>
          <Link href="/discover"
            className="mt-5 inline-block rounded-full bg-teal-brand px-6 py-3 font-semibold text-white">
            Discover campaigns
          </Link>
        </div>
      ) : (
        <ul className="mt-6 space-y-3">
          {data?.items.map((c) => (
            <li key={c.id} className="rounded-2xl border border-line bg-card p-5 shadow-sm">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  {c.campaignSlug ? (
                    <Link href={`/campaigns/${c.campaignSlug}`}
                      className="font-bold text-heading hover:text-teal-dark">
                      {c.campaignTitle}
                    </Link>
                  ) : (
                    <span className="font-bold text-heading">{c.campaignTitle}</span>
                  )}
                  <p className="mt-1 text-sm text-muted">
                    {new Date(c.createdAt).toLocaleDateString("en-US",
                      { year: "numeric", month: "long", day: "numeric" })}
                    {c.categoryName ? ` · ${c.categoryName}` : ""}
                    {c.isAnonymous ? " · shown as Anonymous" : ` · shown as ${c.supporterName}`}
                  </p>
                  {c.message && (
                    <p className="mt-2 text-sm italic text-muted">“{c.message}”</p>
                  )}
                </div>
                <div className="shrink-0 text-right">
                  <p className="text-xl font-bold text-teal-dark">{formatUSD(c.amount)}</p>
                  <span className={`mt-1 inline-block rounded-full px-3 py-1 text-xs font-bold ${STATUS_STYLE[c.status]}`}>
                    {c.status[0].toUpperCase() + c.status.slice(1)}
                  </span>
                </div>
              </div>
              {c.status === "refunded" && (
                <p className="mt-2 text-sm text-muted">
                  This contribution was refunded and is not counted in the campaign total.
                </p>
              )}
              {c.status === "failed" && (
                <p className="mt-2 text-sm text-muted">
                  This contribution did not complete and is not counted in the campaign total.
                </p>
              )}
            </li>
          ))}
        </ul>
      )}

      {data && data.totalPages > 1 && (
        <nav className="mt-8 flex items-center justify-center gap-2" aria-label="Pagination">
          <button type="button" disabled={data.page <= 1}
            onClick={() => setPage(data.page - 1)}
            className="rounded-full border border-line bg-card px-4 py-2 font-semibold text-muted disabled:opacity-40">
            Previous
          </button>
          <span className="text-sm font-medium text-muted">
            Page {data.page} of {data.totalPages}
          </span>
          <button type="button" disabled={data.page >= data.totalPages}
            onClick={() => setPage(data.page + 1)}
            className="rounded-full border border-line bg-card px-4 py-2 font-semibold text-muted disabled:opacity-40">
            Next
          </button>
        </nav>
      )}
    </div>
  );
}
