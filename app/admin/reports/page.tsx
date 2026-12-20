"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import AdminNav from "@/components/AdminNav";
import { STATUS_LABELS, api, fetchMe } from "@/lib/client/api";
import { formatUSD, supporterLabel } from "@/lib/progress";

interface Reports {
  totals: {
    users: number; campaigns: number; totalRaised: number;
    contributions: number; supporters: number;
    refunded: number; refundedAmount: number;
  };
  byCategory: Array<{
    slug: string; name: string; campaigns: number; live: number;
    funded: number; goalTotal: number; raised: number;
    contributions: number; supporters: number;
  }>;
  byWeek: Array<{ weekStart: string; label: string; rangeLabel?: string; amount: number; count: number }>;
  byStatus: Array<{ status: string; count: number }>;
}

export default function AdminReportsPage() {
  const router = useRouter();
  const [data, setData] = useState<Reports | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const me = await fetchMe();
    if (!me.profile) { router.replace("/login?next=/admin/reports"); return; }
    if (me.profile.role !== "admin") {
      setError("Only an admin can open this page. Your account role is “user”.");
      return;
    }
    setData(await api<Reports>("/api/admin/reports"));
  }, [router]);

  useEffect(() => {
    load().catch((e) => setError(e instanceof Error ? e.message : "Could not load."));
  }, [load]);

  if (error && !data)
    return (
      <div className="mx-auto max-w-2xl px-4 py-16 text-center">
        <h1 className="text-3xl font-bold text-heading">Admin reports</h1>
        <p role="alert" className="mt-5 rounded-2xl bg-red-50 px-6 py-8 font-medium text-red-700">{error}</p>
        <Link href="/my-campaigns" className="mt-5 inline-flex min-h-11 items-center font-bold text-teal-dark">
          ← Back to My campaigns
        </Link>
      </div>
    );
  if (!data)
    return <p role="status" className="px-4 py-16 text-center text-muted">Loading reports…</p>;

  const maxWeek = Math.max(1, ...data.byWeek.map((w) => w.amount));
  const maxCat = Math.max(1, ...data.byCategory.map((c) => c.raised));
  const stats: Array<[string, string]> = [
    ["Total raised (demo)", formatUSD(data.totals.totalRaised)],
    ["Contributions", String(data.totals.contributions)],
    ["Supporters", String(data.totals.supporters)],
    ["Users", String(data.totals.users)],
    ["Campaigns", String(data.totals.campaigns)],
    ["Refunded", `${data.totals.refunded} (${formatUSD(data.totals.refundedAmount)})`],
  ];

  return (
    <div className="mx-auto max-w-6xl px-4 py-8">
      <h1 className="text-3xl font-bold text-heading">Admin reports</h1>
      <p className="mt-2 text-muted">
        Completed demo contributions only — refunded and failed rows never
        count as raised. Totals are derived from contribution records.
      </p>
      <AdminNav active="reports" />

      <section className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3" aria-label="Totals">
        {stats.map(([label, value]) => (
          <div key={label} className="rounded-2xl border border-line bg-card p-4 text-center shadow-sm">
            <p className="break-words text-2xl font-bold text-heading">{value}</p>
            <p className="mt-1 text-sm text-muted">{label}</p>
          </div>
        ))}
      </section>

      <h2 className="mt-10 text-2xl font-bold text-heading">Raised by category</h2>
      {data.totals.contributions === 0 ? (
        <p className="mt-4 rounded-2xl border border-line bg-card px-6 py-10 text-center text-muted">
          No contributions yet — category totals will appear here.
        </p>
      ) : (
        <section className="mt-4 space-y-3" aria-label="By category">
          {data.byCategory.map((c) => (
            <article key={c.slug} className="rounded-2xl border border-line bg-card p-5 shadow-sm">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="font-bold text-heading">{c.name}</h3>
                <p className="font-bold text-teal-dark">{formatUSD(c.raised)}</p>
              </div>
              <div className="mt-3 h-3 overflow-hidden rounded-full bg-page" aria-hidden="true">
                <div className="h-full rounded-full bg-teal-brand"
                  style={{ width: `${Math.round((c.raised / maxCat) * 100)}%` }} />
              </div>
              <p className="mt-2 text-sm text-muted">
                {`${c.campaigns} campaign${c.campaigns === 1 ? "" : "s"} (${c.live} live, `}
                {c.funded} funded) · {c.contributions} contributions ·{" "}
                {supporterLabel(c.supporters)} · goals total {formatUSD(c.goalTotal)}
              </p>
            </article>
          ))}
        </section>
      )}

      <h2 className="mt-10 text-2xl font-bold text-heading">Contributions by week (last 8 weeks)</h2>
      <section className="mt-4 rounded-2xl border border-line bg-card p-5 shadow-sm"
        aria-label="By week">
        <div className="flex h-44 items-end gap-2 sm:gap-4">
          {data.byWeek.map((w) => (
            <div key={w.weekStart} className="flex min-w-0 flex-1 flex-col items-center gap-2">
              <span className="text-xs font-bold text-heading">
                {w.amount ? formatUSD(w.amount) : "$0"}
              </span>
              <div className="flex h-28 w-full items-end rounded-t-lg bg-page">
                <div className="w-full rounded-t-lg bg-teal-brand"
                  style={{ height: `${Math.max(3, Math.round((w.amount / maxWeek) * 100))}%` }}
                  title={`${w.rangeLabel ?? w.label}: ${formatUSD(w.amount)} from ${w.count} contributions`} />
              </div>
              <span className="text-center text-xs text-muted">{w.label}</span>
            </div>
          ))}
        </div>
        <ul className="mt-4 space-y-1 text-sm text-muted">
          {data.byWeek.map((w) => (
            <li key={`row-${w.weekStart}`} className="flex flex-wrap justify-between gap-2">
              <span>{w.rangeLabel ?? `Week of ${w.label}`}</span>
              <span>{`${formatUSD(w.amount)} · ${w.count} contribution${w.count === 1 ? "" : "s"}`}</span>
            </li>
          ))}
        </ul>
      </section>

      <h2 className="mt-10 text-2xl font-bold text-heading">Campaigns by status</h2>
      <section className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4" aria-label="By status">
        {data.byStatus.map((s) => (
          <div key={s.status} className="rounded-2xl border border-line bg-card p-4 text-center shadow-sm">
            <p className="text-2xl font-bold text-heading">{s.count}</p>
            <p className="mt-1 text-sm text-muted">{STATUS_LABELS[s.status] ?? s.status}</p>
          </div>
        ))}
      </section>
    </div>
  );
}
