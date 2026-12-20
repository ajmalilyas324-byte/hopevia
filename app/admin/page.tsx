"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import AdminNav from "@/components/AdminNav";
import CampaignImage from "@/components/CampaignImage";
import CharCount from "@/components/CharCount";
import LinkedText from "@/components/LinkedText";
import StatusBadge from "@/components/StatusBadge";
import { api, fetchMe } from "@/lib/client/api";
import { daysLeftLabel, formatUSD } from "@/lib/progress";
import type { CampaignWithProgress } from "@/lib/types";

interface PendingCampaign extends CampaignWithProgress {
  storyTruncated: boolean;
  review: {
    attempts: number; resubmitted: boolean;
    previousRejection: { reason: string | null; at: string } | null;
    submittedAt: string;
    creatorCampaigns: number; creatorRejected: number;
    isOwnCampaign: boolean;
  };
}
interface Overview {
  pending: PendingCampaign[];
  pendingPage: { total: number; page: number; totalPages: number; pageSize: number; q: string };
  live: CampaignWithProgress[];
  counts: { pending: number; live: number; funded: number; totalCampaigns: number; users: number };
  metrics: {
    users: number; live: number; funded: number; pending: number;
    totalCampaigns: number; totalRaised: number; contributions: number;
    supporters: number; refunded: number;
  };
}

export default function AdminPage() {
  const router = useRouter();
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState("");
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState("");
  const [notice, setNotice] = useState("");
  // Loop 167: review-queue search + pagination + full-story on demand.
  const [queueQ, setQueueQ] = useState("");
  const [appliedQ, setAppliedQ] = useState("");
  const [fullStories, setFullStories] = useState<Record<string, string>>({});

  const load = useCallback(async (q = "", page = 1) => {
    const me = await fetchMe();
    if (!me.profile) { router.replace("/login?next=/admin"); return; }
    if (me.profile.role !== "admin") {
      setError("Only an admin can open this page. Your account role is “user”.");
      return;
    }
    const params = new URLSearchParams({ page: String(page) });
    if (q.trim()) params.set("q", q.trim());
    setData(await api<Overview>(`/api/admin/overview?${params}`));
  }, [router]);

  useEffect(() => {
    load().catch((e) => setError(e instanceof Error ? e.message : "Could not load."));
  }, [load]);

  async function searchQueue(e: React.FormEvent) {
    e.preventDefault();
    setAppliedQ(queueQ);
    try { await load(queueQ, 1); }
    catch (err) { setError(err instanceof Error ? err.message : "Could not load."); }
  }
  async function queuePage(page: number) {
    try { await load(appliedQ, page); }
    catch (err) { setError(err instanceof Error ? err.message : "Could not load."); }
  }
  async function toggleFullStory(c: PendingCampaign) {
    if (fullStories[c.id]) {
      setFullStories((m) => { const next = { ...m }; delete next[c.id]; return next; });
      return;
    }
    try {
      const r = await api<{ campaign: { story: string } }>(`/api/campaigns/${c.id}`);
      setFullStories((m) => ({ ...m, [c.id]: r.campaign.story }));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load the full story.");
    }
  }

  async function act(c: CampaignWithProgress, action: "approve" | "reject" | "archive" | "close") {
    // Loop 206 Note 1: Approve sits beside Reject and puts the
    // campaign live at once — a light confirm with the name stops a
    // misclick (Reject already protects itself via the required
    // reason).
    if (action === "approve" &&
        !window.confirm(`Approve “${c.title}”? It will go live and start accepting contributions.`))
      return;
    if (action === "archive" &&
        !window.confirm(`Archive “${c.title}”? It will stop accepting contributions.`))
      return;
    if (action === "close" &&
        !window.confirm(`Close “${c.title}” for policy reasons? The page stays visible but contributions stop.`))
      return;
    setBusyId(c.id); setError(""); setNotice("");
    try {
      await api(`/api/admin/campaigns/${c.id}`, {
        method: "POST",
        body: JSON.stringify({ action, reason: reasons[c.id] ?? "" }),
      });
      setNotice(
        action === "approve" ? `“${c.title}” is now live. Goal and end date are locked.`
        : action === "reject" ? `“${c.title}” was sent back with your reason.`
        : action === "close" ? `“${c.title}” was closed. The creator was notified.`
        : `“${c.title}” was archived.`);
      await load(appliedQ, data?.pendingPage.page ?? 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
    } finally { setBusyId(""); }
  }

  if (error && !data)
    return (
      <div className="mx-auto max-w-2xl px-4 py-16 text-center">
        <h1 className="text-3xl font-bold text-heading">Admin</h1>
        <p role="alert" className="mt-5 rounded-2xl bg-red-50 px-6 py-8 font-medium text-red-700">{error}</p>
        <Link href="/my-campaigns" className="mt-5 inline-flex min-h-11 items-center font-bold text-teal-dark">
          ← Back to My campaigns
        </Link>
      </div>
    );
  if (!data)
    return <p role="status" className="px-4 py-16 text-center text-muted">Loading admin approvals…</p>;

  const stats: Array<[string, string]> = [
    ["Total raised (demo)", formatUSD(data.metrics.totalRaised)],
    ["Contributions", String(data.metrics.contributions)],
    ["Users", String(data.metrics.users)],
    ["Live campaigns", String(data.metrics.live)],
    ["Waiting for review", String(data.metrics.pending)],
    ["Funded", String(data.metrics.funded)],
    ["All campaigns", String(data.metrics.totalCampaigns)],
    ["Supporters", String(data.metrics.supporters)],
  ];

  return (
    <div className="mx-auto max-w-6xl px-4 py-8">
      <h1 className="text-3xl font-bold text-heading">Admin</h1>
      <p className="mt-2 text-muted">
        Platform overview and campaign approvals. Approving locks the goal
        amount and end date. Money is simulated — demo contributions only.
      </p>
      <AdminNav active="approvals" />

      <section className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4" aria-label="Platform metrics">
        {stats.map(([label, value]) => (
          <div key={label} className="rounded-2xl border border-line bg-card p-4 text-center shadow-sm">
            <p className="break-words text-2xl font-bold text-heading sm:text-3xl">{value}</p>
            <p className="mt-1 text-sm text-muted">{label}</p>
          </div>
        ))}
      </section>

      {notice && (
        <p role="status" className="mt-5 rounded-xl bg-teal-50 px-4 py-3 font-medium text-teal-dark">{notice}</p>
      )}
      {error && (
        <p role="alert" className="mt-5 rounded-xl bg-red-50 px-4 py-3 font-medium text-red-700">{error}</p>
      )}

      <h2 className="mt-9 text-2xl font-bold text-heading">
        Waiting for review ({data.counts.pending})
      </h2>
      {data.counts.pending > 0 && (
        <form onSubmit={searchQueue} className="mt-4 flex flex-wrap gap-2"
          role="search" aria-label="Search the review queue">
          <label className="sr-only" htmlFor="queue-search">
            Search waiting campaigns by title or creator
          </label>
          <input id="queue-search" type="search" value={queueQ}
            onChange={(e) => setQueueQ(e.target.value)}
            placeholder="Search by campaign title or creator…"
            className="min-w-0 flex-1 rounded-full border border-line bg-card px-5 py-2.5 outline-none focus:border-teal-brand" />
          <button type="submit"
            className="rounded-full bg-teal-brand px-5 py-2.5 font-bold text-white hover:bg-teal-dark">
            Search
          </button>
          {appliedQ && (
            <button type="button"
              onClick={() => { setQueueQ(""); setAppliedQ(""); load("", 1).catch((err) => setError(err instanceof Error ? err.message : "Could not load.")); }}
              className="rounded-full border-2 border-line px-5 py-2.5 font-bold text-heading">
              Clear
            </button>
          )}
        </form>
      )}
      {data.counts.pending > 0 && (
        <p className="mt-3 text-sm text-muted" role="status">
          {data.pendingPage.total === 0
            ? "No waiting campaign matches your search."
            : `Showing ${(data.pendingPage.page - 1) * data.pendingPage.pageSize + 1}–${(data.pendingPage.page - 1) * data.pendingPage.pageSize + data.pending.length} of ${data.pendingPage.total} waiting, oldest submission first.`}
        </p>
      )}
      {data.pending.length === 0 ? (
        <p className="mt-4 rounded-2xl border border-line bg-card px-6 py-10 text-center text-muted">
          {data.counts.pending === 0
            ? "Nothing waiting — every submitted campaign has been reviewed."
            : "Try a different search, or clear it to see the whole queue."}
        </p>
      ) : (
        <section className="mt-4 space-y-5" aria-label="Pending campaigns">
          {data.pending.map((c) => (
            <article key={c.id} className="rounded-2xl border border-line bg-card p-5 shadow-sm sm:p-6">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <h3 dir="auto" className="min-w-0 break-words [overflow-wrap:anywhere] text-xl font-bold text-heading">{c.title}</h3>
                <span className="flex shrink-0 flex-wrap gap-2">
                  {c.review.isOwnCampaign && (
                    <span className="rounded-full bg-purple-100 px-3 py-1 text-xs font-bold text-purple-800">
                      Your campaign
                    </span>
                  )}
                  {c.review.resubmitted && (
                    <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-bold text-amber-800">
                      Resubmitted · attempt {c.review.attempts}
                    </span>
                  )}
                  <StatusBadge status={c.status} />
                </span>
              </div>
              <p className="mt-1 text-sm text-muted">
                {c.categoryName} · by <span dir="auto">{c.creatorName}</span>
                {c.creatorVerified ? " · ✓ verified creator" : ""} · goal{" "}
                {formatUSD(c.goalAmount)} · ends{" "}
                {new Date(c.endDate).toLocaleDateString("en-US",
                  { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" })}
              </p>
              <p className="mt-1 text-sm text-muted">
                Submitted{" "}
                {new Date(c.review.submittedAt).toLocaleDateString("en-US",
                  { year: "numeric", month: "long", day: "numeric" })}
                {" · "}{waitingLabel(c.review.submittedAt)}
                {" · creator has "}{c.review.creatorCampaigns}{" "}
                {c.review.creatorCampaigns === 1 ? "campaign" : "campaigns"}
                {c.review.creatorRejected > 0
                  ? ` (${c.review.creatorRejected} currently rejected)` : ""}
              </p>
              {c.review.previousRejection && (
                <p className="mt-3 rounded-xl bg-red-50 px-4 py-3 text-sm font-medium text-red-700">
                  Previously rejected{" "}
                  {new Date(c.review.previousRejection.at).toLocaleDateString("en-US",
                    { year: "numeric", month: "long", day: "numeric" })}
                  {c.review.previousRejection.reason
                    ? <>: <span dir="auto">“{c.review.previousRejection.reason}”</span></>
                    : ""}
                </p>
              )}
              {c.imageUrl ? (
                <div className="mt-4 max-w-md">
                  <div className="overflow-hidden rounded-2xl">
                    <CampaignImage imageUrl={c.imageUrl}
                      categorySlug={c.categorySlug} categoryName={c.categoryName}
                      alt={`Campaign image for ${c.title}`} />
                  </div>
                  <a href={c.imageUrl} target="_blank" rel="noreferrer noopener"
                    className="mt-1.5 block break-all text-sm font-medium text-teal-dark underline">
                    {c.imageUrl}
                  </a>
                </div>
              ) : (
                <p className="mt-3 text-sm text-muted">
                  No campaign image — the category artwork will show.
                </p>
              )}
              <p dir="auto" className="mt-3 whitespace-pre-line break-words [overflow-wrap:anywhere] leading-relaxed text-muted"><LinkedText text={fullStories[c.id] ?? c.story} />
                {c.storyTruncated && !fullStories[c.id] ? "…" : ""}
              </p>
              {c.storyTruncated && (
                <button type="button" onClick={() => toggleFullStory(c)}
                  aria-expanded={!!fullStories[c.id]}
                  className="mt-2 font-bold text-teal-dark underline">
                  {fullStories[c.id] ? "Show less" : "Show full story"}
                </button>
              )}
              {c.review.isOwnCampaign && (
                <p className="mt-3 rounded-xl bg-purple-50 px-4 py-3 text-sm font-medium text-purple-800">
                  This is your own campaign. Approving or rejecting it
                  yourself is recorded as a self-review and the other
                  admins are notified.
                </p>
              )}
              <label className="mt-4 block text-sm font-bold text-heading"
                htmlFor={`reason-${c.id}`}>
                Rejection reason (required only if rejecting)
              </label>
              <textarea id={`reason-${c.id}`} dir="auto" value={reasons[c.id] ?? ""}
                onChange={(e) => setReasons((r) => ({ ...r, [c.id]: e.target.value }))}
                placeholder="Tell the creator exactly what to fix…"
                className="mt-1.5 min-h-20 w-full rounded-xl border border-line bg-page px-4 py-3 outline-none focus:border-teal-brand" />
              <CharCount value={reasons[c.id] ?? ""} max={500} />
              <div className="mt-4 flex flex-wrap gap-3">
                <button type="button" disabled={busyId === c.id}
                  onClick={() => act(c, "approve")}
                  className="rounded-full bg-teal-brand px-6 py-3 font-bold text-white hover:bg-teal-dark disabled:opacity-60">
                  Approve — go live
                </button>
                <button type="button" disabled={busyId === c.id}
                  onClick={() => act(c, "reject")}
                  className="rounded-full border-2 border-red-200 px-6 py-3 font-bold text-red-700 disabled:opacity-60">
                  Reject with reason
                </button>
              </div>
            </article>
          ))}
        </section>
      )}

      {data.pendingPage.totalPages > 1 && (
        <nav className="mt-5 flex items-center justify-between gap-3"
          aria-label="Review queue pages">
          <button type="button" disabled={data.pendingPage.page <= 1}
            onClick={() => queuePage(data.pendingPage.page - 1)}
            className="rounded-full border-2 border-line px-5 py-2.5 font-bold text-heading disabled:opacity-50">
            ← Previous
          </button>
          <span className="text-sm font-medium text-muted">
            Page {data.pendingPage.page} of {data.pendingPage.totalPages}
          </span>
          <button type="button"
            disabled={data.pendingPage.page >= data.pendingPage.totalPages}
            onClick={() => queuePage(data.pendingPage.page + 1)}
            className="rounded-full border-2 border-line px-5 py-2.5 font-bold text-heading disabled:opacity-50">
            Next →
          </button>
        </nav>
      )}

      <h2 className="mt-10 text-2xl font-bold text-heading">Live & funded campaigns ({data.live.length})</h2>
      {data.live.length === 0 ? (
        <p className="mt-4 rounded-2xl border border-line bg-card px-6 py-10 text-center text-muted">
          No live campaigns right now.
        </p>
      ) : (
        <section className="mt-4 grid gap-4 md:grid-cols-2" aria-label="Live campaigns">
          {data.live.map((c) => (
            <article key={c.id} className="rounded-2xl border border-line bg-card p-5 shadow-sm">
              <div className="flex items-start justify-between gap-3">
                <h3 dir="auto" className="font-bold break-words [overflow-wrap:anywhere] leading-snug text-heading">{c.title}</h3>
                <StatusBadge status={c.status} />
              </div>
              <p className="mt-2 text-sm text-muted">
                {formatUSD(c.raised)} of {formatUSD(c.goalAmount)} · {c.percent}% ·{" "}
                {daysLeftLabel(c.daysLeft, c.endDate)} · by <span dir="auto">{c.creatorName}</span>
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Link href={`/campaigns/${c.slug}`}
                  className="rounded-full border-2 border-line px-4 py-3 text-sm font-bold text-heading">
                  View page
                </Link>
                <button type="button" disabled={busyId === c.id}
                  onClick={() => act(c, "close")}
                  className="rounded-full border-2 border-line px-4 py-3 text-sm font-bold text-muted disabled:opacity-60">
                  Close (policy)
                </button>
                <button type="button" disabled={busyId === c.id}
                  onClick={() => act(c, "archive")}
                  className="rounded-full border-2 border-line px-4 py-3 text-sm font-bold text-muted disabled:opacity-60">
                  Archive
                </button>
              </div>
            </article>
          ))}
        </section>
      )}
    </div>
  );
}

/** "waiting since today" / "waiting 1 day" / "waiting N days" (Loop 167). */
function waitingLabel(submittedAt: string) {
  const days = Math.floor(
    (Date.now() - new Date(submittedAt).getTime()) / 86_400_000);
  return days <= 0 ? "waiting since today"
    : days === 1 ? "waiting 1 day" : `waiting ${days} days`;
}
