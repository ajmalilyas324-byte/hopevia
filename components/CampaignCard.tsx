import Link from "next/link";
import { formatUSD } from "@/lib/progress";
import type { CampaignWithProgress } from "@/lib/types";
import CampaignArt from "./CampaignArt";

export default function CampaignCard({ campaign }: { campaign: CampaignWithProgress }) {
  const barWidth = Math.min(100, campaign.percent);
  return (
    <Link href={`/campaigns/${campaign.slug}`}
      className="block overflow-hidden rounded-2xl border border-line bg-card shadow-sm transition hover:shadow-md">
      <CampaignArt categorySlug={campaign.categorySlug} categoryName={campaign.categoryName} />
      <div className="p-5">
        <h3 className="min-h-14 break-words [overflow-wrap:anywhere] text-lg font-bold leading-snug text-heading">{campaign.title}</h3>
        <div className="mt-4 h-2.5 overflow-hidden rounded-full bg-line" role="progressbar"
          aria-valuenow={campaign.percent} aria-valuemin={0} aria-valuemax={100}>
          <div className="h-full rounded-full bg-teal-brand" style={{ width: `${barWidth}%` }} />
        </div>
        <div className="mt-3 flex items-baseline justify-between gap-2">
          <span className="text-lg font-bold">{formatUSD(campaign.raised)}</span>
          <span className="font-bold text-teal-dark">{campaign.percent}%</span>
        </div>
        <div className="mt-1 flex items-center justify-between gap-2 text-sm text-muted">
          <span>of {formatUSD(campaign.goalAmount)} goal</span>
          <span>{campaign.status === "funded" ? "Funded" : `${campaign.daysLeft} days left`}</span>
        </div>
      </div>
    </Link>
  );
}
