"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import AdminNav from "@/components/AdminNav";
import StatusBadge from "@/components/StatusBadge";
import { api, fetchMe } from "@/lib/client/api";
import { formatUSD } from "@/lib/progress";
import type { CampaignWithProgress } from "@/lib/types";

interface Overview {
  pending: CampaignWithProgress[];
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

  const load = useCallback(async () => {
    const me = await fetchMe();
    if (!me.profile) { router.replace("/login?next=/admin"); return; }
    if (me.profile.role !== "admin") {
      setError("Only an admin can open this page. Your account role is “user”.");
      return;
    }
    setData(await api<Overview>("/api/admin/overview"));
  }, [router]);

  useEffect(() => {
    load().catch((e) => setError(e instanceof Error ? e.message : "Could not load."));
  }, [load]);

  async function act(c: CampaignWithProgress, action: "approve" | "reject" | "archive" | "close") {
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
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
    } finally { setBusyId(""); }
  }

  if (error && !data)
    return (
      <div className="mx-auto max-w-2xl px-4 py-16 text-center">
        <h1 className="text-3xl font-bold text-heading">Admin</h1>
        <p role="alert" className="mt-5 rounded-2xl bg-red-50 px-6 py-8 font-medium text-red-700">{error}</p>
        <Link href="/my-campaigns" className="mt-5 inline-block font-bold text-teal-dark">
          ← Back to My campaigns
        </Link>
      </div>
    );
  if (!data)
    return <p className="px-4 py-16 text-center text-muted">Loading admin approvals…</p>;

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
        Waiting for review ({data.pending.length})
      </h2>
      {data.pending.length === 0 ? (
        <p className="mt-4 rounded-2xl border border-line bg-card px-6 py-10 text-center text-muted">
          Nothing waiting — every submitted campaign has been reviewed.
        </p>
      ) : (
        <section className="mt-4 space-y-5" aria-label="Pending campaigns">
          {data.pending.map((c) => (
            <article key={c.id} className="rounded-2xl border border-line bg-card p-5 shadow-sm sm:p-6">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <h3 className="min-w-0 break-words [overflow-wrap:anywhere] text-xl font-bold text-heading">{c.title}</h3>
                <StatusBadge status={c.status} />
              </div>
              <p className="mt-1 text-sm text-muted">
                {c.categoryName} · by {c.creatorName}
                {c.creatorVerified ? " · ✓ verified creator" : ""} · goal{" "}
                {formatUSD(c.goalAmount)} · ends{" "}
                {new Date(c.endDate).toLocaleDateString("en-US",
                  { year: "numeric", month: "long", day: "numeric" })}
              </p>
              <p className="mt-3 break-words [overflow-wrap:anywhere] leading-relaxed text-muted">{c.story}</p>
              <label className="mt-4 block text-sm font-bold text-heading"
                htmlFor={`reason-${c.id}`}>
                Rejection reason (required only if rejecting)
              </label>
              <textarea id={`reason-${c.id}`} value={reasons[c.id] ?? ""}
                onChange={(e) => setReasons((r) => ({ ...r, [c.id]: e.target.value }))}
                placeholder="Tell the creator exactly what to fix…"
                className="mt-1.5 min-h-20 w-full rounded-xl border border-line bg-page px-4 py-3 outline-none focus:border-teal-brand" />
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
                <h3 className="font-bold break-words [overflow-wrap:anywhere] leading-snug text-heading">{c.title}</h3>
                <StatusBadge status={c.status} />
              </div>
              <p className="mt-2 text-sm text-muted">
                {formatUSD(c.raised)} of {formatUSD(c.goalAmount)} · {c.percent}% ·{" "}
                {c.daysLeft} days left · by {c.creatorName}
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Link href={`/campaigns/${c.slug}`}
                  className="rounded-full border-2 border-line px-4 py-2 text-sm font-bold text-heading">
                  View page
                </Link>
                <button type="button" disabled={busyId === c.id}
                  onClick={() => act(c, "close")}
                  className="rounded-full border-2 border-line px-4 py-2 text-sm font-bold text-muted disabled:opacity-60">
                  Close (policy)
                </button>
                <button type="button" disabled={busyId === c.id}
                  onClick={() => act(c, "archive")}
                  className="rounded-full border-2 border-line px-4 py-2 text-sm font-bold text-muted disabled:opacity-60">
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
