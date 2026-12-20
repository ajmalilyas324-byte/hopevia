import type { Campaign, CampaignWithProgress, Contribution } from "./types";

/** Derived values only: raised = sum of COMPLETED contributions. */
export function withProgress(
  campaign: Campaign, contributions: Contribution[], now = new Date(),
): CampaignWithProgress {
  const completed = contributions.filter(
    (c) => c.campaignId === campaign.id && c.status === "completed",
  );
  const raised = completed.reduce((sum, c) => sum + c.amount, 0);
  // Loop 168: the organizer's own contribution is labelled Organizer
  // everywhere, so it must not inflate the supporters count — that
  // count is the OTHER people who helped.
  const supporters = new Set(
    completed.filter((c) => c.userId !== campaign.creatorId)
      .map((c) => c.userId),
  ).size;
  const percent = percentOf(raised, campaign.goalAmount);
  const daysLeft = Math.max(
    0, Math.ceil((new Date(campaign.endDate).getTime() - now.getTime()) / 86_400_000),
  );
  // Lazy transitions (research 6.1): past end date => Closed; a live
  // campaign that reached its goal => Funded (contributions continue
  // until the end date, then it closes).
  const expired = new Date(campaign.endDate).getTime() < now.getTime();
  // Loop 163 refund decision: a refund that drops a funded campaign
  // below its goal before the end date returns it to Live (the stored
  // status is flipped too, with a history entry; this derivation keeps
  // the display right even if that write is blocked by RLS). Closed /
  // archived campaigns keep their status after a refund.
  const status =
    (campaign.status === "live" || campaign.status === "funded") && expired
      ? "closed"
      : campaign.status === "live" && raised >= campaign.goalAmount
        ? "funded"
        : campaign.status === "funded" && raised < campaign.goalAmount
          ? "live"
          : campaign.status;
  // Loop 132: the create idempotency key is internal — never public.
  const { idempotencyKey: _key, ...publicCampaign } = campaign;
  void _key;
  return { ...publicCampaign, status, raised, supporters, percent, daysLeft };
}
/** Percent shown: never 100% before the goal is actually met
 * ($9,950 of $10,000 is 99%, not 100% — Loop 121). Overfunded may
 * exceed 100. Single source for card/detail/dashboard/panel. */
export const percentOf = (raised: number, goal: number) => {
  if (!(goal > 0)) return 0;
  const rounded = Math.round((raised / goal) * 100);
  return raised < goal ? Math.min(99, rounded) : rounded;
};
/** "1 supporter" / "2 supporters" — never "1 supporters" (Live Verify Note 1). */
export const supporterLabel = (n: number) =>
  `${n.toLocaleString("en-US")} supporter${n === 1 ? "" : "s"}`;
/** "Ends today" / "1 day left" / "2 days left" — never "1 days left" (Loop 120). */
export const daysLeftLabel = (n: number, endDate?: string) => {
  // Loop 216: ceil daysLeft is 1 for the whole final day, so a live
  // campaign never showed "Ends today". With the end date known,
  // under 24 hours left reads "Ends today".
  if (endDate) {
    const ms = new Date(endDate).getTime() - Date.now();
    if (ms > 0 && ms < 86_400_000) return "Ends today";
  }
  return n <= 0 ? "Ends today" : n === 1 ? "1 day left" : `${n} days left`;
};
export const formatUSD = (n: number) =>
  new Intl.NumberFormat("en-US", {
    style: "currency", currency: "USD", maximumFractionDigits: 0,
  }).format(n);
