"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import AdminNav from "@/components/AdminNav";
import { api, fetchMe } from "@/lib/client/api";
import type { AdminAuditEntry } from "@/lib/types";

const ACTION_LABELS: Record<string, string> = {
  verify: "Verified creator",
  unverify: "Removed verified label",
  promote: "Promoted to admin",
  demote: "Demoted to user",
  deactivate: "Deactivated account",
  reactivate: "Reactivated account",
  delete: "Deleted account",
  branding_update: "Changed site branding",
  hide_message: "Removed a support message",
  admin_refund: "Refunded a contribution (admin)",
  owner_refund: "Refunded own contribution",
  report_dismiss: "Dismissed a campaign report",
  report_resolve: "Resolved a campaign report",
  report_archive: "Archived campaign from a report",
};

/**
 * Loop 166: admin audit trail — every admin user action and
 * branding save, with who did it, whom it affected, what changed
 * (old -> new) and when. Any admin can read it; nobody can edit
 * or delete rows. Campaign approve/reject/close/archive decisions
 * live in each campaign's status history instead. Loop 203 adds
 * refunds (admin + owner, separate labels) and campaign-report
 * dismiss/resolve/archive decisions.
 */
export default function AdminActivityPage() {
  const router = useRouter();
  const [items, setItems] = useState<AdminAuditEntry[] | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [action, setAction] = useState("");
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const me = await fetchMe();
    if (!me.profile) { router.replace("/login?next=/admin/activity"); return; }
    if (me.profile.role !== "admin") {
      setError("Only an admin can open this page. Your account role is “user”.");
      return;
    }
    const data = await api<{ items: AdminAuditEntry[]; hasMore: boolean }>(
      "/api/admin/activity?limit=50");
    setItems(data.items); setHasMore(data.hasMore);
  }, [router]);
  // Loop 220: filter/search server-side + Load older pagination,
  // so entries past the first page are never silently hidden.
  const fetchPage = async (offset: number, act: string, q: string) => {
    const sp = new URLSearchParams({ limit: "50", offset: String(offset) });
    if (act) sp.set("action", act);
    if (q.trim()) sp.set("q", q.trim());
    return api<{ items: AdminAuditEntry[]; hasMore: boolean }>(
      `/api/admin/activity?${sp}`);
  };
  const applyFilter = async (act: string, q: string) => {
    setBusy(true);
    try {
      const data = await fetchPage(0, act, q);
      setItems(data.items); setHasMore(data.hasMore);
    } catch (e) { setError(e instanceof Error ? e.message : "Could not load."); }
    finally { setBusy(false); }
  };
  const loadOlder = async () => {
    if (!items) return;
    setBusy(true);
    try {
      const data = await fetchPage(items.length, action, query);
      setItems([...items, ...data.items]); setHasMore(data.hasMore);
    } catch (e) { setError(e instanceof Error ? e.message : "Could not load."); }
    finally { setBusy(false); }
  };

  useEffect(() => {
    load().catch((e) => setError(e instanceof Error ? e.message : "Could not load."));
  }, [load]);

  if (error && !items)
    return (
      <div className="mx-auto max-w-2xl px-4 py-16 text-center">
        <h1 className="text-3xl font-bold text-heading">Admin activity</h1>
        <p role="alert" className="mt-5 rounded-2xl bg-red-50 px-6 py-8 font-medium text-red-700">{error}</p>
        <Link href="/my-campaigns" className="mt-5 inline-flex min-h-11 items-center font-bold text-teal-dark">
          ← Back to My campaigns
        </Link>
      </div>
    );
  if (!items)
    return <p role="status" className="px-4 py-16 text-center text-muted">Loading admin activity…</p>;

  return (
    <div className="mx-auto max-w-6xl px-4 py-8">
      <h1 className="text-3xl font-bold text-heading">Admin activity</h1>
      <p className="mt-2 text-muted">
        Every admin decision about user accounts, site branding,
        refunds and campaign reports — who did it, what it affected,
        and when. Campaign approvals and rejections are in each
        campaign&apos;s status history.
      </p>
      <AdminNav active="activity" />
      <div className="mt-5 flex flex-wrap gap-3">
        <label className="text-sm font-bold text-heading">Action
          <select value={action} disabled={busy}
            onChange={(e) => { setAction(e.target.value); applyFilter(e.target.value, query); }}
            className="mt-1 block min-h-11 rounded-xl border border-line bg-card px-3 py-2 font-normal">
            <option value="">All actions</option>
            {Object.entries(ACTION_LABELS).map(([v, l]) =>
              <option key={v} value={v}>{l}</option>)}
          </select>
        </label>
        <form className="flex-1 min-w-52" onSubmit={(e) => { e.preventDefault(); applyFilter(action, query); }}>
          <label className="text-sm font-bold text-heading">Search person or detail
            <span className="mt-1 flex gap-2">
              <input value={query} onChange={(e) => setQuery(e.target.value)}
                placeholder="Name or keyword" maxLength={120}
                className="min-h-11 w-full rounded-xl border border-line bg-card px-3 py-2 font-normal" />
              <button type="submit" disabled={busy}
                className="min-h-11 shrink-0 rounded-xl bg-teal-brand px-4 font-bold text-white disabled:opacity-60">
                Search</button>
            </span>
          </label>
        </form>
      </div>
      <p role="status" className="mt-3 text-sm text-muted">
        Showing {items.length} {items.length === 1 ? "entry" : "entries"}
        {hasMore ? " — older entries exist below." : "."}
      </p>
      {items.length === 0 ? (
        <div className="mt-6 rounded-2xl border border-line bg-card px-6 py-14 text-center">
          <p className="text-lg font-semibold text-heading">{action || query ? "No matching activity" : "No admin activity yet"}</p>
          <p className="mt-2 text-muted">
            When an admin verifies, promotes, deactivates or deletes a
            user, changes the site branding, refunds a contribution or
            decides a campaign report — it will appear here.
          </p>
        </div>
      ) : (
        <ul className="mt-6 space-y-3">
          {items.map((entry) => (
            <li key={entry.id}
              className="rounded-2xl border border-line bg-card p-5 shadow-sm">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-bold text-heading">
                    {ACTION_LABELS[entry.action] ?? entry.action}
                    {" · "}
                    <span dir="auto" className="break-words [overflow-wrap:anywhere]">
                      {entry.targetLabel}
                    </span>
                  </p>
                  <p dir="auto"
                    className="mt-1 break-words [overflow-wrap:anywhere] text-sm text-muted">
                    {entry.detail}
                  </p>
                  <p className="mt-1 text-sm text-muted">
                    by{" "}
                    <span dir="auto" className="font-semibold">{entry.actorLabel}</span>
                    {" · "}
                    {new Date(entry.createdAt).toLocaleString("en-US",
                      { month: "short", day: "numeric", year: "numeric",
                        hour: "numeric", minute: "2-digit" })}
                  </p>
                </div>
                <span className="shrink-0 rounded-full bg-gray-100 px-3 py-1 text-xs font-bold text-muted">
                  {entry.targetType === "site_settings" ? "Branding"
                    : entry.targetType === "campaign_report"
                      ? "Campaign report"
                      : entry.targetType === "contribution"
                        ? entry.action === "hide_message"
                          ? "Support message" : "Contribution"
                        : "User"}
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}
      {hasMore && (
        <button type="button" disabled={busy} onClick={loadOlder}
          className="mt-5 min-h-11 rounded-2xl border-2 border-line bg-card px-6 py-3 font-bold text-heading disabled:opacity-60">
          {busy ? "Loading…" : "Load older entries"}
        </button>
      )}
    </div>
  );
}
