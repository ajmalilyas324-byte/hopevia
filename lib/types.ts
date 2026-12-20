export type Role = "user" | "admin";
export type CampaignStatus =
  | "draft" | "pending" | "live" | "funded" | "closed" | "rejected" | "archived";
export type ContributionStatus = "completed" | "failed" | "refunded";

export interface Profile {
  id: string; name: string; email: string; role: Role;
  isVerified: boolean; verifiedAt: string | null;
  isActive: boolean; createdAt: string;
}
export interface Category { id: string; name: string; slug: string; }
export interface Campaign {
  id: string; slug: string; creatorId: string; creatorName: string;
  creatorVerified: boolean; categoryId: string; categoryName: string;
  categorySlug: string; title: string; story: string;
  imageUrl: string | null; goalAmount: number; currency: "USD";
  status: CampaignStatus; rejectionReason: string | null;
  endDate: string; createdAt: string; updatedAt: string;
  /** Loop 164: set when title/story/image changes AFTER launch
   * (live/funded/closed edit). Draft/rejected edits never set it.
   * Shown on the detail page as "Edited after launch" + date, and
   * supporters/admins get a campaign_edited notification. Editing
   * does NOT send the campaign back to pending review — whether a
   * big change should need re-review is an owner decision still
   * pending; until then notification + marker are the safeguard. */
  contentEditedAt?: string | null;
  /** Client-generated create key (Loop 132): a retry/double-submit
   * returns the original campaign instead of a duplicate. Internal
   * only — stripped before any API/public response. */
  idempotencyKey?: string | null;
}
export interface Contribution {
  id: string; campaignId: string; userId: string;
  supporterName: string; amount: number; message: string | null;
  isAnonymous: boolean; status: ContributionStatus; createdAt: string;
  /** True when the contributor is the campaign organizer (owner
   * decision 19 Dec 2026: self-contribution allowed, always labelled). */
  isOrganizer?: boolean;
  /** Client-generated key so a retry/double-click never double-charges. */
  idempotencyKey?: string | null;
  /** Payment provider intent id (Loop 163): internal only, needed so
   * a refund goes through the same provider that took the demo
   * contribution. Stripped before any API/public response. */
  providerIntentId?: string | null;
}
/** Loop 162: a user report that a campaign looks wrong. One report
 * per user per campaign; an admin dismisses, resolves, or archives
 * the campaign from the admin list. */
export const REPORT_REASONS = [
  { value: "fraud", label: "Fraud or misleading claims" },
  { value: "spam", label: "Spam" },
  { value: "inappropriate", label: "Inappropriate content" },
  { value: "other", label: "Other" },
] as const;
export type ReportReason = (typeof REPORT_REASONS)[number]["value"];
export type CampaignReportStatus = "open" | "resolved" | "dismissed";
export interface CampaignReport {
  id: string; campaignId: string; reporterId: string;
  reason: ReportReason; detail: string | null;
  status: CampaignReportStatus; createdAt: string;
  reviewedBy: string | null; reviewedAt: string | null;
}
/** Admin list row: report joined with campaign + reporter label.
 * Reporter is a display name only — never an email or email prefix. */
export interface CampaignReportRow extends CampaignReport {
  campaignTitle: string; campaignSlug: string;
  campaignStatus: CampaignStatus; reporterName: string;
}
/** Campaign updates shown per page (Loop 142): a long-lived campaign
 * must not ship every update to every visitor. */
export const UPDATES_PAGE_SIZE = 5;
export interface CampaignUpdate {
  id: string; campaignId: string; title: string; body: string;
  createdAt: string; updatedAt?: string | null;
}
/** A contribution joined with its campaign, for My Contributions. */
export interface ContributionWithCampaign extends Contribution {
  campaignTitle: string; campaignSlug: string;
  campaignStatus: CampaignStatus; categoryName: string;
}
export interface CampaignStatusHistory {
  id: string; campaignId: string; contributionId: string | null;
  oldStatus: string | null; newStatus: string;
  /** Server-side only (Loop 166 Note): the raw user id is stored so
   * the server can label the row, but it is NEVER sent in an API
   * response — see CampaignHistoryEntry. */
  changedBy: string | null; // null = system (expiry)
  reason: string | null; createdAt: string;
}
/** What the API/UI may see of a history row (Loop 166 Note privacy
 * decision): who acted is a plain label — "You" (the campaign
 * owner), "Hopevia team" (an admin; individual admins are not named
 * to creators), "A supporter" (the contribution that funded it), or
 * "System" (expiry). Raw user ids never leave the server. */
export interface CampaignHistoryEntry {
  id: string; campaignId: string;
  oldStatus: string | null; newStatus: string;
  changedByLabel: string;
  reason: string | null; createdAt: string;
}
/** Loop 166: one admin decision on record — who, what, whom, when.
 * Written for every successful admin user action (verify / unverify
 * / promote / demote / deactivate / reactivate / delete) and every
 * branding save. Campaign approve/reject/close/archive already live
 * in campaign_status_history, so they are not duplicated here.
 * Labels are stored at write time so the record stays readable even
 * if the account is later renamed or deleted. Admin-only reading. */
export interface AdminAuditEntry {
  id: string;
  actorId: string; actorLabel: string;
  action: string;
  // Loop 203: campaign_report joins (report dismiss/resolve/archive).
  targetType: "user" | "site_settings" | "contribution" | "campaign_report";
  targetId: string; targetLabel: string;
  detail: string;
  createdAt: string;
}
export interface AppNotification {
  id: string; userId: string; campaignId: string | null;
  type: string; title: string; body: string; isRead: boolean; createdAt: string;
  /** Resolved server-side so the UI can link to the right place. */
  campaignSlug?: string | null; campaignTitle?: string | null;
  campaignStatus?: CampaignStatus | null;
  /** Loop 140: true when the reader owns the campaign, so archive/
   * close notices link the creator to My Campaigns and supporters
   * to My Contributions instead. */
  isCampaignOwner?: boolean;
}
/** Campaign plus values DERIVED from contribution records — never stored. */
export interface CampaignWithProgress extends Campaign {
  raised: number; supporters: number; percent: number; daysLeft: number;
}
/** The ONLY campaign fields the public detail page may send to the
 * browser (Loop 137): an allowlist, so a future private field on
 * Campaign can never leak into the public payload by accident. */
export type PublicCampaignPanel = Pick<CampaignWithProgress,
  "slug" | "title" | "creatorId" | "creatorName" | "creatorVerified" |
  "goalAmount" | "status" | "raised" | "supporters" | "daysLeft" | "endDate">;
export type CampaignSort = "newest" | "ending-soon" | "most-funded" | "most-raised" | "most-supporters";
export interface CampaignQuery {
  search?: string; categorySlug?: string; sort?: CampaignSort;
  status?: "live" | "funded";
  page?: number; pageSize?: number;
}
export interface CampaignPage {
  items: CampaignWithProgress[]; total: number; page: number; totalPages: number;
  /** Loop 152: corrected search words when a search found nothing
   * but a near spelling would ("libary" -> "library"). */
  suggestion?: string;
}
export interface PlatformStats {
  supporters: number; raised: number; campaignsFunded: number; isSampleData: boolean;
}
