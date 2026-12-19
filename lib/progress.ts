import type { Campaign, CampaignWithProgress, Contribution } from "./types";

/** Derived values only: raised = sum of COMPLETED contributions. */
export function withProgress(
  campaign: Campaign, contributions: Contribution[], now = new Date(),
): CampaignWithProgress {
  const completed = contributions.filter(
    (c) => c.campaignId === campaign.id && c.status === "completed",
  );
  const raised = completed.reduce((sum, c) => sum + c.amount, 0);
  const supporters = new Set(completed.map((c) => c.userId)).size;
  const percent = campaign.goalAmount > 0
    ? Math.round((raised / campaign.goalAmount) * 100) : 0;
  const daysLeft = Math.max(
    0, Math.ceil((new Date(campaign.endDate).getTime() - now.getTime()) / 86_400_000),
  );
  // Lazy transitions (research 6.1): past end date => Closed; a live
  // campaign that reached its goal => Funded (contributions continue
  // until the end date, then it closes).
  const expired = new Date(campaign.endDate).getTime() < now.getTime();
  const status =
    (campaign.status === "live" || campaign.status === "funded") && expired
      ? "closed"
      : campaign.status === "live" && raised >= campaign.goalAmount
        ? "funded"
        : campaign.status;
  return { ...campaign, status, raised, supporters, percent, daysLeft };
}
/** "1 supporter" / "2 supporters" — never "1 supporters" (Live Verify Note 1). */
export const supporterLabel = (n: number) =>
  `${n.toLocaleString("en-US")} supporter${n === 1 ? "" : "s"}`;
export const formatUSD = (n: number) =>
  new Intl.NumberFormat("en-US", {
    style: "currency", currency: "USD", maximumFractionDigits: 0,
  }).format(n);
