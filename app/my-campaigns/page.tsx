"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useState } from "react";
import StatusBadge from "@/components/StatusBadge";
import { api, fetchMe, notifyAuthChanged, STATUS_LABELS, type Mode } from "@/lib/client/api";
import { daysLeftLabel, formatUSD, supporterLabel } from "@/lib/progress";
import type {
  CampaignHistoryEntry, CampaignWithProgress, Profile,
} from "@/lib/types";

type MyCampaign = CampaignWithProgress & { history: CampaignHistoryEntry[] };

function MyCampaignsInner() {
  const router = useRouter();
  const params = useSearchParams();
  const banner = params.get("msg");
  const [profile, setProfile] = useState<Profile | null>(null);
  const [mode, setMode] = useState<Mode>("unconfigured");
  const [items, setItems] = useState<MyCampaign[] | null>(null);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState("");

  const load = useCallback(async () => {
    const me = await fetchMe();
    if (!me.profile) { router.replace("/login?next=/my-campaigns"); return; }
    setProfile(me.profile); setMode(me.mode);
    const data = await api<{ items: MyCampaign[]; total: number }>(
      "/api/campaigns/mine?page=1&pageSize=50");
    setItems(data.items); setTotal(data.total); setPage(1);
  }, [router]);

  useEffect(() => {
    load().catch((e) => setError(e instanceof Error ? e.message : "Could not load."));
  }, [load]);

  async function showMore() {
    const next = page + 1;
    const data = await api<{ items: MyCampaign[]; total: number }>(
      `/api/campaigns/mine?page=${next}&pageSize=50`);
    setItems((prev) => [...(prev ?? []), ...data.items]);
    setTotal(data.total); setPage(next);
  }

  async function act(c: MyCampaign, action: "submit" | "archive" | "delete") {
    const confirmText =
      action === "delete" ? `Delete the draft “${c.title}” permanently?`
      : action === "archive" && c.status === "pending"
        ? `Withdraw “${c.title}” from review? It will be archived permanently and cannot be brought back — you would need to create a new campaign.`
      : action === "archive" && c.status === "rejected"
        ? `Withdraw “${c.title}”? It will be archived permanently and cannot be brought back.`
      : action === "archive" ? `Archive “${c.title}”? It will stop accepting contributions and cannot be brought back.`
      : null;
    if (confirmText && !window.confirm(confirmText)) return;
    setBusyId(c.id); setError("");
    try {
      // Loop 129: send the version this list loaded so a stale list
      // cannot submit/archive/delete a campaign changed elsewhere.
      if (action === "delete")
        await api(`/api/campaigns/${c.id}?expectedUpdatedAt=${
          encodeURIComponent(c.updatedAt)}`, { method: "DELETE" });
      else
        await api(`/api/campaigns/${c.id}`, {
          method: "PATCH",
          body: JSON.stringify({ action, expectedUpdatedAt: c.updatedAt }),
        });
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
    } finally { setBusyId(""); }
  }

  async function signOut() {
    await api("/api/auth/logout", { method: "POST" }).catch(() => null);
    notifyAuthChanged();
    router.push("/");
    router.refresh();
  }

  if (!items && !error)
    return <p role="status" className="px-4 py-16 text-center text-muted">Loading your campaigns…</p>;

  return (
    <div className="mx-auto max-w-6xl px-4 py-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold text-heading">My campaigns</h1>
          {profile && (
            <p className="mt-1 text-muted">
              {profile.name} · {profile.email} · role: {profile.role}
              {mode === "demo" ? " · demo mode" : ""}
            </p>
          )}
        </div>
        <div className="flex gap-2">
          <Link href="/create"
            className="rounded-full bg-teal-brand px-5 py-2.5 font-bold text-white hover:bg-teal-dark">
            Start a campaign
          </Link>
          <button type="button" onClick={signOut}
            className="rounded-full border-2 border-line bg-card px-5 py-2.5 font-bold text-heading">
            Sign out
          </button>
        </div>
      </div>

      {banner && (
        <p role="status" className="mt-5 rounded-xl bg-teal-50 px-4 py-3 font-medium text-teal-dark">
          {banner}
        </p>
      )}
      {error && (
        <p role="alert" className="mt-5 rounded-xl bg-red-50 px-4 py-3 font-medium text-red-700">
          {error}
        </p>
      )}

      {/* Creator tips (UI round 4: LaunchGood/Ko-fi share-regularly
          pattern). Shown only when a campaign is live/funded. */}
      {items && items.some((c) => c.status === "live" || c.status === "funded") && (
        <section className="mt-6 rounded-2xl border border-line bg-card p-5 shadow-sm"
          aria-label="Creator tips">
          <h2 className="text-lg font-bold text-heading">Grow your campaign</h2>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-muted">
            <li>Share again — only a few people see each post. WhatsApp and status work well.</li>
            <li>Post an update every few days; supporters return when a campaign looks alive.</li>
            <li>Thank each supporter by name in an update — people share campaigns that thank them.</li>
          </ul>
        </section>
      )}

      {items && items.length === 0 ? (
        <div className="mt-8 rounded-2xl border border-line bg-card px-6 py-14 text-center">
          <p className="text-lg font-semibold text-heading">No campaigns yet</p>
          <p className="mt-2 text-muted">
            Start your first campaign — save a draft, then submit it for review.
          </p>
          <Link href="/create"
            className="mt-5 inline-block rounded-full bg-teal-brand px-6 py-3 font-bold text-white">
            Start a campaign
          </Link>
        </div>
      ) : (
        <section className="mt-7 grid gap-5 md:grid-cols-2" aria-label="My campaigns">
          {items?.map((c) => (
            <article key={c.id}
              className="flex flex-col rounded-2xl border border-line bg-card p-5 shadow-sm">
              <div className="flex items-start justify-between gap-3">
                <h2 dir="auto" className="text-lg font-bold leading-snug text-heading">{c.title}</h2>
                <StatusBadge status={c.status} />
              </div>
              <p className="mt-1 text-sm text-muted">
                {c.categoryName} · ends{" "}
                {new Date(c.endDate).toLocaleDateString("en-US",
                  { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" })}
                {["live", "funded"].includes(c.status) ? ` · ${daysLeftLabel(c.daysLeft, c.endDate)}` : ""}
              </p>
              <div className="mt-4 h-2.5 overflow-hidden rounded-full bg-line">
                <div className="h-full rounded-full bg-teal-brand"
                  style={{ width: `${Math.min(100, c.percent)}%` }} />
              </div>
              <p className="mt-2 text-sm text-muted">
                <strong className="text-ink">{formatUSD(c.raised)}</strong> raised of{" "}
                {formatUSD(c.goalAmount)} goal · {c.percent}% · {supporterLabel(c.supporters)}
              </p>

              {c.status === "rejected" && c.rejectionReason && (
                <p className="mt-3 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-800">
                  <strong>Admin feedback:</strong> <span dir="auto">{c.rejectionReason}</span>
                </p>
              )}
              {c.status === "pending" && (
                <p className="mt-3 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-800">
                  Waiting for admin review. You will get a notification when it is decided.
                </p>
              )}
              {c.status === "closed" && (
                <p className="mt-3 rounded-xl bg-page px-4 py-3 text-sm text-muted">
                  Closed — this campaign stays visible as a record for
                  its supporters and cannot be archived.
                </p>
              )}
              {c.status === "archived" && (
                <p className="mt-3 rounded-xl bg-page px-4 py-3 text-sm text-muted">
                  Archived — this campaign no longer accepts contributions.
                </p>
              )}

              <div className="mt-4 flex flex-wrap gap-2">
                {["draft", "rejected", "live", "funded"].includes(c.status) && (
                  <Link href={`/my-campaigns/${c.id}/edit`}
                    className="rounded-full border-2 border-teal-brand px-4 py-3 text-sm font-bold text-teal-dark">
                    Edit
                  </Link>
                )}
                {["draft", "rejected"].includes(c.status) && (
                  <button type="button" disabled={busyId === c.id}
                    onClick={() => act(c, "submit")}
                    className="rounded-full bg-teal-brand px-4 py-3 text-sm font-bold text-white disabled:opacity-60">
                    {c.status === "rejected" ? "Resubmit" : "Submit for review"}
                  </button>
                )}
                {["live", "funded", "closed"].includes(c.status) && (
                  <Link href={`/campaigns/${c.slug}`}
                    className="rounded-full border-2 border-line px-4 py-3 text-sm font-bold text-heading">
                    View page
                  </Link>
                )}
                {["pending", "rejected", "live", "funded"].includes(c.status) && (
                  <button type="button" disabled={busyId === c.id}
                    onClick={() => act(c, "archive")}
                    className="rounded-full border-2 border-line px-4 py-3 text-sm font-bold text-muted disabled:opacity-60">
                    {["pending", "rejected"].includes(c.status)
                      ? "Withdraw" : "Archive"}
                  </button>
                )}
                {c.status === "draft" && (
                  <button type="button" disabled={busyId === c.id}
                    onClick={() => act(c, "delete")}
                    className="rounded-full border-2 border-red-200 px-4 py-3 text-sm font-bold text-red-700 disabled:opacity-60">
                    Delete draft
                  </button>
                )}
              </div>

              {c.history.length > 0 && (
                <details className="mt-4 border-t border-line pt-3 text-sm text-muted">
                  <summary className="cursor-pointer font-semibold text-heading">
                    Status history
                  </summary>
                  <ul className="mt-2 space-y-1.5">
                    {c.history.map((h) => (
                      <li key={h.id}>
                        {h.oldStatus ? `${STATUS_LABELS[h.oldStatus] ?? h.oldStatus} → ` : ""}
                        <strong>{STATUS_LABELS[h.newStatus] ?? h.newStatus}</strong>
                        {/* Loop 166 Note: who acted, as a plain label
                            (You / Hopevia team / A supporter / System)
                            — never a raw user id — plus date and time. */}
                        {` · by ${h.changedByLabel} · `}
                        {new Date(h.createdAt).toLocaleString("en-US",
                          { month: "short", day: "numeric", year: "numeric",
                            hour: "numeric", minute: "2-digit" })}
                        {h.reason ? ` — ${h.reason}` : ""}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </article>
          ))}
        </section>
      )}
      {items && total > items.length && (
        <div className="mt-7 text-center">
          <button type="button" onClick={() => showMore().catch(
            (e) => setError(e instanceof Error ? e.message : "Could not load."))}
            className="rounded-full border-2 border-teal-brand px-6 py-2.5 font-bold text-teal-dark">
            Show more ({items.length} of {total})
          </button>
        </div>
      )}
    </div>
  );
}

export default function MyCampaignsPage() {
  return (
    <Suspense fallback={<p role="status" className="px-4 py-16 text-center text-muted">Loading…</p>}>
      <MyCampaignsInner />
    </Suspense>
  );
}
