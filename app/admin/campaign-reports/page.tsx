"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import AdminNav from "@/components/AdminNav";
import { STATUS_LABELS, api, fetchMe } from "@/lib/client/api";
import { formatUSD } from "@/lib/progress";
import { REPORT_REASONS, type CampaignReportRow } from "@/lib/types";

interface RecentContribution {
  id: string; amount: number; createdAt: string;
  supporterName: string; message: string | null;
  campaignTitle: string; campaignSlug: string;
}
interface Data {
  reports: CampaignReportRow[]; openCount: number;
  recentContributions: RecentContribution[];
}
const REPORT_STATUS_STYLE: Record<string, string> = {
  open: "bg-red-100 text-red-700",
  resolved: "bg-teal-100 text-teal-800",
  dismissed: "bg-gray-100 text-muted",
};

/**
 * Loop 162/163 admin moderation: user reports about campaigns
 * (dismiss / resolve / archive the campaign) and the latest
 * completed contributions with a demo-refund action for spam or
 * abuse messages.
 */
export default function AdminCampaignReportsPage() {
  const router = useRouter();
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState("");
  const [confirmRefund, setConfirmRefund] = useState("");

  const load = useCallback(async () => {
    const me = await fetchMe();
    if (!me.profile) { router.replace("/login?next=/admin/campaign-reports"); return; }
    if (me.profile.role !== "admin") {
      setError("Only an admin can open this page. Your account role is “user”.");
      return;
    }
    setData(await api<Data>("/api/admin/campaign-reports"));
  }, [router]);

  useEffect(() => {
    load().catch((e) => setError(e instanceof Error ? e.message : "Could not load."));
  }, [load]);

  async function act(key: string, fn: () => Promise<{ message: string }>) {
    setBusy(key); setError(""); setNotice("");
    try {
      const result = await fn();
      setNotice(result.message);
      setConfirmRefund("");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong. Please try again.");
    } finally {
      setBusy("");
    }
  }
  const reportAction = (id: string, action: string) =>
    act(`${id}:${action}`, () =>
      api<{ message: string }>(`/api/admin/campaign-reports/${id}`, {
        method: "POST", body: JSON.stringify({ action }),
      }));
  const refund = (id: string) =>
    act(`refund:${id}`, () =>
      api<{ message: string }>(`/api/contributions/${id}/refund`, {
        method: "POST", body: JSON.stringify({}),
      }));

  if (error && !data)
    return (
      <div className="mx-auto max-w-2xl px-4 py-16 text-center">
        <h1 className="text-3xl font-bold text-heading">Campaign reports</h1>
        <p role="alert" className="mt-5 rounded-2xl bg-red-50 px-6 py-8 font-medium text-red-700">{error}</p>
        <Link href="/my-campaigns" className="mt-5 inline-flex min-h-11 items-center font-bold text-teal-dark">
          ← Back to My campaigns
        </Link>
      </div>
    );
  if (!data)
    return <p role="status" className="px-4 py-16 text-center text-muted">Loading campaign reports…</p>;

  const btn =
    "rounded-full border border-line bg-card px-4 py-3 text-sm font-bold text-heading disabled:opacity-50";
  return (
    <div className="mx-auto max-w-6xl px-4 py-8">
      <h1 className="text-3xl font-bold text-heading">Campaign reports</h1>
      <p className="mt-2 text-muted">
        Campaigns users flagged for review
        {data.openCount > 0
          ? ` — ${data.openCount} open ${data.openCount === 1 ? "report" : "reports"} waiting.`
          : " — no open reports right now."}{" "}
        Contact-form messages arrive in your Notifications.
      </p>
      <AdminNav active="campaign-reports" />
      {notice && (
        <p role="status" className="mt-5 rounded-xl bg-teal-50 px-4 py-3 font-medium text-teal-dark">{notice}</p>
      )}
      {error && (
        <p role="alert" className="mt-5 rounded-xl bg-red-50 px-4 py-3 font-medium text-red-700">{error}</p>
      )}

      {data.reports.length === 0 ? (
        <div className="mt-6 rounded-2xl border border-line bg-card px-6 py-14 text-center">
          <p className="text-lg font-semibold text-heading">No campaign reports yet</p>
          <p className="mt-2 text-muted">
            When a signed-in user reports a campaign, it appears here.
          </p>
        </div>
      ) : (
        <ul className="mt-6 space-y-3">
          {data.reports.map((r) => (
            <li key={r.id} className="rounded-2xl border border-line bg-card p-5 shadow-sm">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  {r.campaignSlug &&
                   ["live", "funded", "closed"].includes(r.campaignStatus) ? (
                    <Link href={`/campaigns/${r.campaignSlug}`} dir="auto"
                      className="font-bold text-heading hover:text-teal-dark">
                      {r.campaignTitle}
                    </Link>
                  ) : (
                    <span dir="auto" className="font-bold text-heading">{r.campaignTitle}</span>
                  )}
                  <span className="ml-2 inline-block rounded-full bg-gray-100 px-2.5 py-0.5 align-middle text-xs font-bold text-muted">
                    {STATUS_LABELS[r.campaignStatus] ?? r.campaignStatus}
                  </span>
                  <p className="mt-1 text-sm text-muted">
                    {REPORT_REASONS.find((x) => x.value === r.reason)?.label ?? r.reason}
                    {" · reported by "}
                    <span dir="auto" className="font-semibold">{r.reporterName}</span>
                    {" · "}
                    {new Date(r.createdAt).toLocaleDateString("en-US",
                      { year: "numeric", month: "long", day: "numeric" })}
                  </p>
                  {r.detail && (
                    <p dir="auto" className="mt-2 break-words [overflow-wrap:anywhere] text-sm text-muted">
                      “{r.detail}”
                    </p>
                  )}
                </div>
                <span className={`shrink-0 rounded-full px-3 py-1 text-xs font-bold ${REPORT_STATUS_STYLE[r.status]}`}>
                  {r.status[0].toUpperCase() + r.status.slice(1)}
                </span>
              </div>
              {r.status === "open" && (
                <div className="mt-4 flex flex-wrap gap-2">
                  <button type="button" className={btn}
                    disabled={busy !== ""}
                    onClick={() => {
                      // Loop 206 Minor 1: dismiss is final for this
                      // reporter (they cannot report the campaign
                      // again), so it asks first like archive does.
                      if (window.confirm(
                        `Dismiss the report about “${r.campaignTitle}”? ` +
                        "The reporter will not be able to report this campaign again."))
                        void reportAction(r.id, "dismiss");
                    }}>
                    Dismiss
                  </button>
                  <button type="button" className={btn}
                    disabled={busy !== ""}
                    onClick={() => void reportAction(r.id, "resolve")}>
                    Mark resolved
                  </button>
                  {r.campaignStatus !== "archived" && (
                    <button type="button"
                      className="rounded-full bg-red-700 px-4 py-3 text-sm font-bold text-white disabled:opacity-50"
                      disabled={busy !== ""}
                      onClick={() => {
                        // Loop 206 Minor 1: archiving cannot be
                        // undone, and this button sits beside
                        // Dismiss — confirm with the campaign name,
                        // like the admin and My Campaigns pages do.
                        if (window.confirm(
                          `Archive “${r.campaignTitle}”? It will stop ` +
                          "accepting contributions and cannot be brought back."))
                          void reportAction(r.id, "archive");
                      }}>
                      Archive campaign
                    </button>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      <h2 className="mt-10 text-2xl font-bold text-heading">
        Recent completed contributions
      </h2>
      <p className="mt-2 text-muted">
        Demo refund a contribution here if its message is spam or abuse.
        The supporter and the campaign creator are notified; no real
        money moves.
      </p>
      {data.recentContributions.length === 0 ? (
        <p className="mt-4 text-muted">No completed contributions yet.</p>
      ) : (
        <ul className="mt-4 space-y-3">
          {data.recentContributions.map((c) => (
            <li key={c.id} className="rounded-2xl border border-line bg-card p-5 shadow-sm">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-bold text-heading">
                    {formatUSD(c.amount)}
                    <span className="font-normal text-muted">
                      {" "}from <span dir="auto">{c.supporterName}</span> to{" "}
                    </span>
                    <span dir="auto">{c.campaignTitle}</span>
                  </p>
                  <p className="mt-1 text-sm text-muted">
                    {new Date(c.createdAt).toLocaleDateString("en-US",
                      { year: "numeric", month: "long", day: "numeric" })}
                  </p>
                  {c.message && (
                    <p dir="auto" className="mt-2 break-words [overflow-wrap:anywhere] text-sm italic text-muted">
                      “{c.message}”
                    </p>
                  )}
                </div>
                {confirmRefund === c.id ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-heading">
                      Demo refund — no real money moves.
                    </span>
                    <button type="button"
                      className="rounded-full bg-red-700 px-4 py-3 text-sm font-bold text-white disabled:opacity-50"
                      disabled={busy !== ""}
                      onClick={() => void refund(c.id)}>
                      Confirm refund
                    </button>
                    <button type="button" className={btn} disabled={busy !== ""}
                      onClick={() => setConfirmRefund("")}>
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button type="button" className={btn} disabled={busy !== ""}
                    onClick={() => setConfirmRefund(c.id)}>
                    Refund
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
