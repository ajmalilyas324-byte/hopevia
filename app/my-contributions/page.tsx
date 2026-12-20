"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import LinkedText from "@/components/LinkedText";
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
  // Loop 163: demo refund with a confirm step, per completed row.
  const [confirmRefund, setConfirmRefund] = useState("");
  const [refunding, setRefunding] = useState(false);
  // Loop 191: remove your own support message (incl. anonymous).
  const [confirmRemoveMsg, setConfirmRemoveMsg] = useState("");
  const [removingMsg, setRemovingMsg] = useState(false);
  const [notice, setNotice] = useState("");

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

  async function refund(id: string) {
    setRefunding(true); setError(""); setNotice("");
    try {
      const result = await api<{ message: string }>(
        `/api/contributions/${id}/refund`, {
          method: "POST", body: JSON.stringify({}),
        });
      setNotice(`${result.message} Totals below are updated.`);
      setConfirmRefund("");
      await load(filter, page);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong. Please try again.");
    } finally {
      setRefunding(false);
    }
  }

  async function removeMessage(id: string) {
    setRemovingMsg(true); setError(""); setNotice("");
    try {
      const result = await api<{ message: string }>(
        `/api/contributions/${id}/hide-message`, {
          method: "POST", body: JSON.stringify({}),
        });
      setNotice(result.message);
      setConfirmRemoveMsg("");
      await load(filter, page);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong. Please try again.");
    } finally {
      setRemovingMsg(false);
    }
  }

  if (!data && !error)
    return <p role="status" className="px-4 py-16 text-center text-muted">Loading your contributions…</p>;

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
      {notice && (
        <p role="status" className="mt-5 rounded-xl bg-teal-50 px-4 py-3 font-medium text-teal-dark">{notice}</p>
      )}

      {/* UIR16: supporter-dashboard thank-you (Kiva/BMC pattern),
          derived from real totals only; demo label kept. */}
      {t && t.completedCount > 0 && (
        <p className="mt-5 rounded-2xl border border-line bg-teal-50 px-5 py-4 font-medium text-teal-dark">
          Thank you — you have supported {t.campaignsSupported}{" "}
          {t.campaignsSupported === 1 ? "campaign" : "campaigns"} with{" "}
          {formatUSD(t.totalGiven)} in demo contributions.{" "}
          <Link href="/discover" className="font-bold underline">
            Discover more campaigns
          </Link>{" "}
          or{" "}
          <Link href="/saved" className="font-bold underline">
            see your saved campaigns
          </Link>
          .
        </p>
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

      {/* UIR16: counts on filter chips (GlobalGiving pattern) so a
          tab never looks empty before it is opened. Counts come
          from the same totals the cards above use. */}
      <div className="mt-6 flex flex-wrap gap-2" role="group" aria-label="Filter by status">
        {FILTERS.map((f) => {
          const count = !t ? null
            : f.value === "all"
              ? t.completedCount + t.refundedCount + t.failedCount
              : f.value === "completed" ? t.completedCount
              : f.value === "refunded" ? t.refundedCount
              : t.failedCount;
          return (
            <button key={f.value} type="button"
              onClick={() => { setFilter(f.value); setPage(1); }}
              aria-pressed={filter === f.value}
              className={`min-h-11 rounded-full px-4 py-3 text-sm font-semibold ${filter === f.value
                ? "bg-navy text-white" : "border border-line bg-card text-muted"}`}>
              {f.label}{count !== null ? ` (${count})` : ""}
            </button>
          );
        })}
      </div>
      <p className="mt-3 text-sm text-muted">
        This page is your contribution record. For a copy of everything
        stored about you, use{" "}
        <Link href="/settings" className="font-bold text-teal-dark">
          Download my data in Settings
        </Link>
        . Demo contributions have no tax receipt — no real money moves.
      </p>

      {data && data.items.length === 0 ? (
        <div className="mt-6 rounded-2xl border border-line bg-card px-6 py-14 text-center">
          <p className="text-lg font-semibold text-heading">
            {filter === "all" ? "No contributions yet" : `No ${filter} contributions`}
          </p>
          <p className="mt-2 text-muted">
            {filter === "all"
              ? "Find a campaign you care about and make your first demo contribution."
              : `Nothing here yet — contributions with ${filter} status will appear on this tab.`}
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
                  {/* Loop 140: only public campaigns have a page to
                      link to — an archived campaign 404s for
                      supporters, so show plain text + a label. */}
                  {c.campaignSlug &&
                   ["live", "funded", "closed"].includes(c.campaignStatus) ? (
                    <Link href={`/campaigns/${c.campaignSlug}`}
                      dir="auto" className="font-bold text-heading hover:text-teal-dark">
                      {c.campaignTitle}
                    </Link>
                  ) : (
                    <span dir="auto" className="font-bold text-heading">
                      {c.campaignTitle}
                      {c.campaignStatus === "archived" && (
                        <span className="ml-2 inline-block rounded-full bg-gray-100 px-2.5 py-0.5 align-middle text-xs font-bold text-muted">
                          Archived
                        </span>
                      )}
                    </span>
                  )}
                  <p className="mt-1 text-sm text-muted">
                    {new Date(c.createdAt).toLocaleDateString("en-US",
                      { year: "numeric", month: "long", day: "numeric" })}
                    {c.categoryName ? ` · ${c.categoryName}` : ""}
                    {c.isAnonymous ? " · shown as Anonymous" : ` · shown as ${c.supporterName}`}
                  </p>
                  {c.message && (
                    <p dir="auto" className="mt-2 break-words [overflow-wrap:anywhere] text-sm italic text-muted">“<LinkedText text={c.message} />”</p>
                  )}
                  {c.message && (confirmRemoveMsg === c.id ? (
                    <span className="mt-2 flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-heading">
                        Remove this message from the public wall? Your
                        contribution stays.
                      </span>
                      <button type="button" disabled={removingMsg}
                        onClick={() => void removeMessage(c.id)}
                        className="min-h-11 rounded-full bg-red-700 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">
                        {removingMsg ? "Removing…" : "Confirm remove"}
                      </button>
                      <button type="button" disabled={removingMsg}
                        onClick={() => setConfirmRemoveMsg("")}
                        className="min-h-11 rounded-full border border-line bg-card px-4 py-2 text-sm font-bold text-heading disabled:opacity-50">
                        Cancel
                      </button>
                    </span>
                  ) : (
                    <button type="button" disabled={removingMsg}
                      onClick={() => setConfirmRemoveMsg(c.id)}
                      className="mt-2 min-h-11 rounded-full border border-line bg-card px-4 py-2 text-sm font-bold text-heading disabled:opacity-50">
                      Remove my message
                    </button>
                  ))}
                </div>
                <div className="shrink-0 text-right">
                  <p className="text-xl font-bold text-teal-dark">{formatUSD(c.amount)}</p>
                  <span className={`mt-1 inline-block rounded-full px-3 py-1 text-xs font-bold ${STATUS_STYLE[c.status]}`}>
                    {c.status[0].toUpperCase() + c.status.slice(1)}
                  </span>
                </div>
              </div>
              {c.status === "completed" && (
                confirmRefund === c.id ? (
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-heading">
                      Refund {formatUSD(c.amount)}? Demo refund — no real
                      money moves. The campaign total will drop by this amount.
                    </span>
                    <button type="button" disabled={refunding}
                      onClick={() => void refund(c.id)}
                      className="rounded-full bg-red-700 px-4 py-3 text-sm font-bold text-white disabled:opacity-50">
                      {refunding ? "Refunding…" : "Confirm refund"}
                    </button>
                    <button type="button" disabled={refunding}
                      onClick={() => setConfirmRefund("")}
                      className="rounded-full border border-line bg-card px-4 py-3 text-sm font-bold text-heading disabled:opacity-50">
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button type="button" disabled={refunding}
                    onClick={() => setConfirmRefund(c.id)}
                    className="mt-3 rounded-full border border-line bg-card px-4 py-3 text-sm font-bold text-heading disabled:opacity-50">
                    Refund
                  </button>
                )
              )}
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
            className="rounded-full border border-line bg-card px-4 py-2.5 font-semibold text-muted disabled:opacity-40">
            Previous
          </button>
          <span className="text-sm font-medium text-muted">
            Page {data.page} of {data.totalPages}
          </span>
          <button type="button" disabled={data.page >= data.totalPages}
            onClick={() => setPage(data.page + 1)}
            className="rounded-full border border-line bg-card px-4 py-2.5 font-semibold text-muted disabled:opacity-40">
            Next
          </button>
        </nav>
      )}
    </div>
  );
}
