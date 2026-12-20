import Link from "next/link";
import { daysLeftLabel, formatUSD, supporterLabel } from "@/lib/progress";
import type { CampaignWithProgress } from "@/lib/types";
import CampaignImage from "./CampaignImage";

export default function CampaignCard({ campaign }: { campaign: CampaignWithProgress }) {
  const barWidth = Math.min(100, campaign.percent);
  const initial = [...campaign.creatorName.trim()][0]?.toUpperCase() ?? "?";
  // P3: urgency colour only when the deadline is genuinely close
  // (<=7 days on a live campaign) — colouring every card amber
  // teaches supporters to ignore it.
  const urgent = campaign.status === "live" && campaign.daysLeft <= 7;
  const timeLabel = campaign.status === "funded" ? "Funded"
    : campaign.status === "closed" ? "Closed"
    : daysLeftLabel(campaign.daysLeft, campaign.endDate);
  return (
    <Link href={`/campaigns/${campaign.slug}`}
      className="block h-full overflow-hidden rounded-2xl border border-line bg-card shadow-sm transition hover:-translate-y-0.5 hover:shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-brand focus-visible:ring-offset-2">
      <div className="relative">
        <CampaignImage imageUrl={campaign.imageUrl} categorySlug={campaign.categorySlug}
          categoryName={campaign.categoryName} alt={campaign.title} />
        {/* Loop 170 Note: the verified badge must show where the
            supporter decides — on the card, not only after clicking.
            P3: on the image itself (top-right, opposite the category
            chip), so it is seen before the title is even read. */}
        {campaign.creatorVerified && (
          <span className="absolute right-4 top-4 rounded-full bg-teal-brand px-3 py-1 text-xs font-bold text-white shadow-sm">
            ✓ Verified
          </span>
        )}
      </div>
      <div className="flex flex-col p-5">
        {/* No min-h: a one-line title used to leave a dead gap above
            the progress bar (audit #5). The mt-auto spacer below
            aligns the money rows across a grid row instead. */}
        <h2 dir="auto" className="break-words [overflow-wrap:anywhere] text-lg font-bold leading-snug text-heading">{campaign.title}</h2>
        <p className="mt-2.5 flex min-w-0 items-center gap-2 text-sm text-muted">
          <span aria-hidden="true"
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-navy text-xs font-bold text-white">
            {initial}
          </span>
          <span className="truncate">
            by <span dir="auto" className="font-semibold text-ink">{campaign.creatorName}</span>
          </span>
        </p>
        <div className="mt-auto pt-4">
          <div className="h-2.5 overflow-hidden rounded-full bg-line" role="progressbar"
            aria-valuenow={Math.min(100, campaign.percent)} aria-valuemin={0} aria-valuemax={100}>
            <div className="h-full rounded-full bg-teal-brand" style={{ width: `${barWidth}%` }} />
          </div>
          <div className="mt-3 flex items-baseline justify-between gap-2">
            <span className="text-lg font-bold">{formatUSD(campaign.raised)}</span>
            <span className="font-bold text-teal-dark">{campaign.percent}%</span>
          </div>
          <div className="mt-1 flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-sm text-muted">
            <span>of {formatUSD(campaign.goalAmount)} goal</span>
            <span>
              {supporterLabel(campaign.supporters)}
              <span aria-hidden="true"> · </span>
              <span className={urgent ? "font-bold text-amber-700" : undefined}>
                {timeLabel}
              </span>
            </span>
          </div>
        </div>
      </div>
    </Link>
  );
}
