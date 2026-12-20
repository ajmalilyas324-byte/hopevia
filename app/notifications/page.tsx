"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { api, fetchMe, notifyAuthChanged } from "@/lib/client/api";
import type { AppNotification } from "@/lib/types";

const TYPE_LABELS: Record<string, string> = {
  campaign_submitted: "⏳ Waiting for review",
  campaign_approved: "✅ Campaign live",
  campaign_rejected: "✏️ Needs changes",
  campaign_archived: "🗄️ Archived",
  campaign_closed: "🔒 Campaign closed",
  campaign_update: "📣 Campaign update",
  contribution_received: "💚 New contribution",
  contribution_recorded: "🧾 Your contribution",
  contribution_refunded: "↩️ Contribution refunded",
  support_message_hidden: "🧹 Support message removed",
  campaign_reported: "🚩 Campaign reported",
  contact_message: "✉️ Contact message",
  goal_reached: "🎉 Goal reached",
  campaign_edited: "✏️ Campaign edited after launch",
  account_deactivated: "🔒 Account deactivated",
  account_reactivated: "✅ Account active again",
  role_changed: "🛡️ Role changed",
  creator_verified: "✅ Verified creator",
  creator_unverified: "✏️ Verified label removed",
  account_email_changed: "📧 Sign-in email changed",
  account_password_changed: "🔑 Password changed",
};
/** Where each notification should take you — never a dead end. */
function targetFor(n: AppNotification): { href: string; label: string } {
  if (n.type === "campaign_submitted")
    return { href: "/admin", label: "Open admin approvals" };
  // Loop 162: report + contact notices land in the admin inbox.
  if (n.type === "campaign_reported")
    return { href: "/admin/campaign-reports", label: "Open campaign reports" };
  if (n.type === "contact_message")
    return { href: "/admin/campaign-reports", label: "Open admin moderation" };
  if (n.type === "support_message_hidden")
    return { href: "/my-contributions", label: "Open My Contributions" };
  if (n.type === "contribution_recorded")
    return { href: "/my-contributions", label: "Open My Contributions" };
  // Loop 163: refund notice goes to the supporter (My Contributions)
  // and to the creator (dashboard) — never a duplicate for both.
  if (n.type === "contribution_refunded")
    return n.isCampaignOwner
      ? { href: "/dashboard", label: "Open Creator Dashboard" }
      : { href: "/my-contributions", label: "Open My Contributions" };
  if (n.type === "contribution_received" || n.type === "goal_reached")
    return { href: "/dashboard", label: "Open Creator Dashboard" };
  // Loop 166: a deactivation notice (read after reactivation)
  // points at the contact route named in its body.
  if (n.type === "account_deactivated")
    return { href: "/contact", label: "Contact Hopevia" };
  // Loop 214: credential-change notices point at Settings.
  if (n.type === "account_email_changed" ||
      n.type === "account_password_changed")
    return { href: "/settings", label: "Open Settings" };
  if (n.campaignSlug && ["live", "funded", "closed"].includes(n.campaignStatus ?? ""))
    return { href: `/campaigns/${n.campaignSlug}`, label: "View campaign" };
  // Loop 140: update/archive/close notices reach supporters too.
  // When the campaign page is no longer public (archived), the
  // creator goes to My Campaigns, a supporter to My Contributions.
  if (["campaign_update", "campaign_archived", "campaign_closed"]
      .includes(n.type) && !n.isCampaignOwner)
    return { href: "/my-contributions", label: "Open My Contributions" };
  return { href: "/my-campaigns", label: "Open My campaigns" };
}

export default function NotificationsPage() {
  const router = useRouter();
  const [items, setItems] = useState<AppNotification[] | null>(null);
  const [unread, setUnread] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState<"all" | "unread">("all");

  const load = useCallback(async () => {
    const me = await fetchMe();
    if (!me.profile) { router.replace("/login?next=/notifications"); return; }
    const data = await api<{
      items: AppNotification[]; unread: number; hasMore: boolean;
    }>("/api/notifications");
    setItems(data.items); setUnread(data.unread); setHasMore(data.hasMore);
  }, [router]);

  useEffect(() => {
    load().catch((e) => setError(e instanceof Error ? e.message : "Could not load."));
  }, [load]);

  async function loadMore() {
    if (!items) return;
    setLoadingMore(true);
    try {
      const data = await api<{
        items: AppNotification[]; unread: number; hasMore: boolean;
      }>(`/api/notifications?offset=${items.length}`);
      setItems([...items, ...data.items]);
      setUnread(data.unread); setHasMore(data.hasMore);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load more.");
    } finally { setLoadingMore(false); }
  }
  async function markAllRead() {
    const data = await api<{
      items: AppNotification[]; unread: number; hasMore: boolean;
    }>("/api/notifications", { method: "POST", body: JSON.stringify({}) });
    setItems(data.items); setUnread(data.unread); setHasMore(data.hasMore);
    notifyAuthChanged();
  }
  async function markOneRead(id: string) {
    const data = await api<{ unread: number }>(
      "/api/notifications", { method: "POST", body: JSON.stringify({ id }) });
    // Keep any extra pages already loaded; just flip this one locally.
    setItems((prev) => prev?.map((n) =>
      n.id === id ? { ...n, isRead: true } : n) ?? prev);
    setUnread(data.unread);
    notifyAuthChanged();
  }

  if (!items && !error)
    return <p role="status" className="px-4 py-16 text-center text-muted">Loading notifications…</p>;

  return (
    <div className="mx-auto max-w-3xl px-4 py-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold text-heading">Notifications</h1>
          <p className="mt-1 text-muted">
            {unread > 0 ? `${unread} unread` : "All caught up."}
          </p>
        </div>
        {unread > 0 && (
          <button type="button" onClick={markAllRead}
            className="rounded-full border-2 border-teal-brand px-5 py-2.5 font-bold text-teal-dark">
            Mark all read
          </button>
        )}
      </div>

      {error && (
        <p role="alert" className="mt-5 rounded-xl bg-red-50 px-4 py-3 font-medium text-red-700">{error}</p>
      )}

      <div className="mt-5 flex gap-2" role="group" aria-label="Filter notifications">
        {([["all", "All"], ["unread", `Unread${unread ? ` (${unread})` : ""}`]] as const).map(
          ([value, label]) => (
            <button key={value} type="button" onClick={() => setFilter(value)}
              aria-pressed={filter === value}
              className={`rounded-full px-4 py-3 text-sm font-semibold ${filter === value
                ? "bg-navy text-white" : "border border-line bg-card text-muted"}`}>
              {label}
            </button>
          ))}
      </div>

      {items && items.filter((n) => filter === "all" || !n.isRead).length === 0 ? (
        <div className="mt-8 rounded-2xl border-2 border-dashed border-line bg-card px-6 py-14 text-center">
          <p aria-hidden="true" className="text-4xl">🔔</p>
          <p className="mt-3 font-semibold text-heading">
            {filter === "unread" ? "All caught up" : "No notifications yet"}
          </p>
          <p className="mx-auto mt-2 max-w-md text-muted">
            {filter === "unread"
              ? "No unread notifications — all caught up."
              : "Campaign approvals, rejections, contributions and goal milestones will appear here."}
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-3">
            <Link href="/discover" className="inline-flex min-h-11 items-center rounded-full bg-teal-brand px-6 py-3 font-semibold text-white">Discover campaigns</Link>
            <Link href="/campaigns/new" className="inline-flex min-h-11 items-center rounded-full border-2 border-teal-brand px-6 py-3 font-bold text-teal-dark">Start a campaign</Link>
          </div>
        </div>
      ) : (
        <ul className="mt-6 space-y-3">
          {items?.filter((n) => filter === "all" || !n.isRead).map((n) => (
            <li key={n.id}
              className={`rounded-2xl border p-5 shadow-sm ${n.isRead
                ? "border-line bg-card" : "border-teal-brand bg-teal-50"}`}>
              <p className="text-xs font-bold uppercase tracking-wide text-teal-dark">
                {TYPE_LABELS[n.type] ?? "Notification"}
              </p>
              <div className="mt-1 flex items-start justify-between gap-3">
                <h2 dir="auto" className="font-bold break-words [overflow-wrap:anywhere] text-heading">{n.title}</h2>
                {!n.isRead && (
                  <span className="shrink-0 rounded-full bg-teal-brand px-2.5 py-0.5 text-xs font-bold text-white">
                    New
                  </span>
                )}
              </div>
              <p dir="auto" className="mt-1 break-words [overflow-wrap:anywhere] leading-relaxed text-muted">{n.body}</p>
              <div className="mt-3 flex flex-wrap items-center gap-4 text-sm">
                <span className="text-muted">
                  {new Date(n.createdAt).toLocaleDateString("en-US",
                    { year: "numeric", month: "long", day: "numeric" })}
                </span>
                <Link href={targetFor(n).href} className="font-bold text-teal-dark">
                  {targetFor(n).label}
                </Link>
                {!n.isRead && (
                  <button type="button" onClick={() => markOneRead(n.id)}
                    className="font-bold text-muted">
                    Mark read
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {hasMore && filter === "all" && (
        <button type="button" onClick={loadMore} disabled={loadingMore}
          className="mt-6 w-full rounded-full border-2 border-teal-brand px-5 py-3 font-bold text-teal-dark disabled:opacity-60">
          {loadingMore ? "Loading…" : "Load older notifications"}
        </button>
      )}
    </div>
  );
}
