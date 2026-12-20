import Link from "next/link";
import { daysLeftLabel, formatUSD } from "@/lib/progress";
import type { CampaignWithProgress } from "@/lib/types";
import CampaignImage from "./CampaignImage";

export default function CampaignCard({ campaign }: { campaign: CampaignWithProgress }) {
  const barWidth = Math.min(100, campaign.percent);
  return (
    <Link href={`/campaigns/${campaign.slug}`}
      className="block overflow-hidden rounded-2xl border border-line bg-card shadow-sm transition hover:shadow-md">
      <CampaignImage imageUrl={campaign.imageUrl} categorySlug={campaign.categorySlug}
        categoryName={campaign.categoryName} alt={campaign.title} />
      <div className="p-5">
        <h2 dir="auto" className="min-h-14 break-words [overflow-wrap:anywhere] text-lg font-bold leading-snug text-heading">{campaign.title}</h2>
        {/* Loop 170 Note: the verified badge must show where the
            supporter decides — on the card, not only after clicking. */}
        <p className="mt-1 truncate text-sm text-muted">
          by <span dir="auto" className="font-semibold text-ink">{campaign.creatorName}</span>
          {campaign.creatorVerified && (
            <span className="ml-1.5 rounded-full bg-teal-50 px-2 py-0.5 text-xs font-bold text-teal-dark">
              ✓ Verified
            </span>
          )}
        </p>
        <div className="mt-4 h-2.5 overflow-hidden rounded-full bg-line" role="progressbar"
          aria-valuenow={Math.min(100, campaign.percent)} aria-valuemin={0} aria-valuemax={100}>
          <div className="h-full rounded-full bg-teal-brand" style={{ width: `${barWidth}%` }} />
        </div>
        <div className="mt-3 flex items-baseline justify-between gap-2">
          <span className="text-lg font-bold">{formatUSD(campaign.raised)}</span>
          <span className="font-bold text-teal-dark">{campaign.percent}%</span>
        </div>
        <div className="mt-1 flex items-center justify-between gap-2 text-sm text-muted">
          <span>of {formatUSD(campaign.goalAmount)} goal</span>
          <span>{campaign.status === "funded" ? "Funded" : campaign.status === "closed" ? "Closed" : daysLeftLabel(campaign.daysLeft)}</span>
        </div>
      </div>
    </Link>
  );
}
