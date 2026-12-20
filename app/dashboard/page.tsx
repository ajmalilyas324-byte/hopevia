"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import LinkedText from "@/components/LinkedText";
import StatusBadge from "@/components/StatusBadge";
import { api, fetchMe } from "@/lib/client/api";
import { daysLeftLabel, formatUSD, supporterLabel } from "@/lib/progress";
import type { CampaignWithProgress } from "@/lib/types";

interface DashboardData {
  totals: {
    raised: number; archivedRaised?: number;
    supporters: number; contributions: number;
    campaigns: number; live: number; funded: number; pending: number;
  };
  weekly: Array<{ weekStart: string; label: string; rangeLabel?: string; amount: number; count: number }>;
  latest: Array<{
    id: string; amount: number; message: string | null;
    supporterName: string; isAnonymous: boolean; createdAt: string;
    isOrganizer?: boolean;
    campaignTitle: string; campaignSlug: string;
  }>;
  campaigns: CampaignWithProgress[];
}

export default function CreatorDashboardPage() {
  const router = useRouter();
  const [data, setData] = useState<DashboardData | null>(null);
  const [name, setName] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const me = await fetchMe();
    if (!me.profile) { router.replace("/login?next=/dashboard"); return; }
    setName(me.profile.name);
    setData(await api<DashboardData>("/api/dashboard"));
  }, [router]);

  useEffect(() => {
    load().catch((e) => setError(e instanceof Error ? e.message : "Could not load."));
  }, [load]);

  if (!data && !error)
    return <p role="status" className="px-4 py-16 text-center text-muted">Loading your dashboard…</p>;

  const maxWeek = Math.max(1, ...(data?.weekly.map((w) => w.amount) ?? [1]));
  const t = data?.totals;
  return (
    <div className="mx-auto max-w-6xl px-4 py-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold text-heading">Creator Dashboard</h1>
          <p className="mt-1 text-muted">
            {name ? `${name} · ` : ""}How your campaigns are doing. Demo
            contributions — no real money moves.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/my-campaigns"
            className="rounded-full border-2 border-teal-brand px-5 py-2.5 font-bold text-teal-dark">
            My campaigns
          </Link>
          <Link href="/create"
            className="rounded-full bg-teal-brand px-5 py-2.5 font-bold text-white hover:bg-teal-dark">
            Start a campaign
          </Link>
        </div>
      </div>
      {error && (
        <p role="alert" className="mt-5 rounded-xl bg-red-50 px-4 py-3 font-medium text-red-700">{error}</p>
      )}

      {t && (
        <section className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4" aria-label="Creator totals">
          {[
            { label: "Total raised (USD)", value: formatUSD(t.raised) },
            { label: "Supporters", value: String(t.supporters) },
            { label: "Contributions received", value: String(t.contributions) },
            { label: "Live / funded campaigns", value: `${t.live} / ${t.funded}` },
          ].map((card) => (
            <div key={card.label} className="rounded-2xl border border-line bg-card p-4 shadow-sm">
              <p className="text-2xl font-bold text-heading">{card.value}</p>
              <p className="mt-1 text-sm text-muted">{card.label}</p>
            </div>
          ))}
        </section>
      )}
      {/* Milestone celebration (UI round 4: Kiva thank-you/impact +
          Buy Me a Coffee supporter-wall pattern). Derived from real
          totals only; highest reached milestone wins, with the next
          one named so the creator knows what to aim for. */}
      {data && t && t.contributions > 0 && (() => {
        const half = data.campaigns.find((c) => c.percent >= 50 && c.status === "live");
        const milestone =
          t.funded > 0
            ? { title: "🎉 Fully funded!", text: `${t.funded} campaign${t.funded === 1 ? "" : "s"} reached the goal. Thank your supporters with an update.`, next: "" }
          : half
            ? { title: "🎉 Halfway there!", text: `“${half.title}” is ${half.percent}% funded.`, next: "Next milestone: 100% funded — share the campaign again." }
          : t.supporters >= 10
            ? { title: "🎉 10 supporters!", text: "Ten people have backed your campaigns.", next: "Next milestone: 50% funded on a live campaign." }
          : { title: "🎉 First supporter!", text: "Your first contribution is in — thank them and post a short update.", next: "Next milestone: 10 supporters." };
        return (
          <section className="mt-6 rounded-2xl border border-teal-brand bg-teal-50 p-5"
            aria-label="Milestone">
            <h2 className="text-lg font-bold text-heading">{milestone.title}</h2>
            <p className="mt-1 text-ink" dir="auto">{milestone.text}</p>
            {milestone.next && <p className="mt-1 text-sm text-muted">{milestone.next}</p>}
          </section>
        );
      })()}
      {t && (t.archivedRaised ?? 0) > 0 && (
        <p className="mt-3 text-sm text-muted">
          Total raised includes {formatUSD(t.archivedRaised ?? 0)} from
          archived campaigns.
        </p>
      )}

      {/* Launch checklist (UI round 3: Patreon Launch Checklist +
          Ko-fi getting-started + LaunchGood pre-launch pattern).
          Steps are derived from real data, never stored; the card
          disappears once a live campaign has its first contribution. */}
      {data && t && !(t.live + t.funded > 0 && t.contributions > 0) && (() => {
        const firstLive = data.campaigns.find((c) => c.status === "live" || c.status === "funded");
        const steps = [
          { label: "Start your first campaign", done: t.campaigns > 0, href: "/create", cta: "Start" },
          { label: "Submit it for admin review and get it live", done: t.live + t.funded > 0, href: "/my-campaigns", cta: "My campaigns" },
          { label: "Share it with 5–10 close people first", done: t.contributions > 0, href: firstLive ? `/campaigns/${firstLive.slug}` : "/my-campaigns", cta: "Share" },
          { label: "Thank supporters and post regular updates", done: false, href: firstLive ? `/campaigns/${firstLive.slug}` : "/my-campaigns", cta: "Open campaign" },
        ];
        const doneCount = steps.filter((s) => s.done).length;
        return (
          <section className="mt-6 rounded-2xl border border-line bg-card p-5 shadow-sm"
            aria-label="Launch checklist">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-bold text-heading">Launch checklist</h2>
              <span className="text-sm font-bold text-teal-dark">{doneCount} of {steps.length} done</span>
            </div>
            <div className="mt-3 h-2.5 overflow-hidden rounded-full bg-line" role="progressbar"
              aria-valuenow={doneCount} aria-valuemin={0} aria-valuemax={steps.length}
              aria-label="Launch checklist progress">
              <div className="h-full rounded-full bg-teal-brand"
                style={{ width: `${(doneCount / steps.length) * 100}%` }} />
            </div>
            <ol className="mt-4 space-y-2">
              {steps.map((s, i) => (
                <li key={s.label} className="flex flex-wrap items-center justify-between gap-2">
                  <span className={s.done ? "text-muted line-through" : "font-medium text-ink"}>
                    <span aria-hidden="true">{s.done ? "✓ " : `${i + 1}. `}</span>{s.label}
                  </span>
                  {!s.done && (
                    <Link href={s.href}
                      className="inline-flex min-h-11 items-center font-bold text-teal-dark underline">
                      {s.cta}
                    </Link>
                  )}
                </li>
              ))}
            </ol>
          </section>
        );
      })()}

      <div className="mt-6 grid min-w-0 gap-6 lg:grid-cols-2">
        <section className="min-w-0 rounded-2xl border border-line bg-card p-5 shadow-sm"
          aria-label="Weekly contributions graph">
          <h2 className="text-lg font-bold text-heading">Contributions — last 8 weeks</h2>
          <p className="mt-1 text-sm text-muted">Completed demo contributions to your campaigns, per week.</p>
          <div className="mt-5 flex h-44 items-end gap-2" role="img"
            aria-label={`Weekly amounts: ${data?.weekly.map((w) => `${w.rangeLabel ?? w.label} ${formatUSD(w.amount)}`).join(", ")}`}>
            {data?.weekly.map((w) => (
              <div key={w.weekStart} className="flex min-w-0 flex-1 flex-col items-center gap-1">
                <span className="text-[11px] font-bold text-teal-dark">
                  {w.amount > 0 ? formatUSD(w.amount) : ""}
                </span>
                <div className="w-full rounded-t-lg bg-teal-brand"
                  style={{ height: `${Math.max(3, (w.amount / maxWeek) * 110)}px` }}
                  title={`${w.rangeLabel ?? w.label}: ${formatUSD(w.amount)} from ${w.count} contribution${w.count === 1 ? "" : "s"}`} />
                <span className="text-center text-[10px] leading-tight text-muted sm:text-[11px]">{w.label}</span>
              </div>
            ))}
          </div>
          {t && t.contributions === 0 && t.campaigns > 0 && (
            <p className="mt-3 text-sm text-muted">
              No contributions yet — share your campaign link to get the first one.
            </p>
          )}
        </section>

        <section className="min-w-0 rounded-2xl border border-line bg-card p-5 shadow-sm"
          aria-label="Latest contributions">
          <h2 className="text-lg font-bold text-heading">Latest contributions</h2>
          {data && data.latest.length === 0 ? (
            <p className="mt-3 text-muted">No contributions to your campaigns yet.</p>
          ) : (
            <ul className="mt-4 space-y-3">
              {data?.latest.map((c) => (
                <li key={c.id} className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-semibold text-ink">
                      <span dir="auto">{c.isAnonymous ? "Anonymous" : c.supporterName}</span>
                      {c.isOrganizer && !c.isAnonymous && (
                        <span className="ml-2 rounded-full bg-teal-50 px-2 py-0.5 align-middle text-xs font-bold text-teal-dark">
                          Organizer
                        </span>
                      )}
                      <span className="font-normal text-muted"> · <span dir="auto">{c.campaignTitle}</span></span>
                    </p>
                    <p className="text-sm text-muted">
                      {new Date(c.createdAt).toLocaleDateString("en-US",
                        { month: "long", day: "numeric", year: "numeric" })}
                      {c.message ? <> · <span dir="auto">“<LinkedText text={c.message} />”</span></> : ""}
                    </p>
                  </div>
                  <span className="shrink-0 font-bold text-teal-dark">{formatUSD(c.amount)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section className="mt-6 rounded-2xl border border-line bg-card p-5 shadow-sm"
        aria-label="My campaigns summary">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-bold text-heading">My campaigns summary</h2>
          <Link href="/my-campaigns" className="font-bold text-teal-dark">
            Manage campaigns →
          </Link>
        </div>
        {data && data.campaigns.length === 0 ? (
          <div className="py-8 text-center">
            <p className="font-semibold text-heading">You have no campaigns yet</p>
            <p className="mt-1 text-muted">Start one and track its progress here.</p>
            <Link href="/create"
              className="mt-4 inline-block rounded-full bg-teal-brand px-6 py-3 font-semibold text-white">
              Start a campaign
            </Link>
          </div>
        ) : (
          <ul className="mt-4 divide-y divide-line">
            {data?.campaigns.map((c) => (
              <li key={c.id} className="py-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p dir="auto" className="min-w-0 font-bold text-heading">{c.title}</p>
                  <StatusBadge status={c.status} />
                </div>
                <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-line"
                  role="progressbar" aria-valuenow={Math.min(100, c.percent)} aria-valuemin={0} aria-valuemax={100}>
                  <div className="h-full rounded-full bg-teal-brand"
                    style={{ width: `${Math.min(100, c.percent)}%` }} />
                </div>
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-sm text-muted">
                  <span>
                    <span className="font-bold text-ink">{formatUSD(c.raised)}</span>
                    {" "}of {formatUSD(c.goalAmount)} · {c.percent}% · {supporterLabel(c.supporters)}
                    {c.status === "live" || c.status === "funded"
                      ? ` · ${daysLeftLabel(c.daysLeft, c.endDate)}` : ""}
                  </span>
                  <span className="flex gap-4 font-bold">
                    {["live", "funded", "closed"].includes(c.status) && (
                      <Link href={`/campaigns/${c.slug}`} className="inline-flex min-h-11 items-center text-teal-dark">
                        View / post update
                      </Link>
                    )}
                    <Link href={`/my-campaigns/${c.id}/edit`} className="inline-flex min-h-11 items-center text-teal-dark">Edit</Link>
                  </span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
