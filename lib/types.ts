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
}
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
  changedBy: string | null; // null = system (expiry)
  reason: string | null; createdAt: string;
}
export interface AppNotification {
  id: string; userId: string; campaignId: string | null;
  type: string; title: string; body: string; isRead: boolean; createdAt: string;
  /** Resolved server-side so the UI can link to the right place. */
  campaignSlug?: string | null; campaignTitle?: string | null;
  campaignStatus?: CampaignStatus | null;
}
/** Campaign plus values DERIVED from contribution records — never stored. */
export interface CampaignWithProgress extends Campaign {
  raised: number; supporters: number; percent: number; daysLeft: number;
}
export type CampaignSort = "newest" | "ending-soon" | "most-funded" | "most-raised" | "most-supporters";
export interface CampaignQuery {
  search?: string; categorySlug?: string; sort?: CampaignSort;
  status?: "live" | "funded";
  page?: number; pageSize?: number;
}
export interface CampaignPage {
  items: CampaignWithProgress[]; total: number; page: number; totalPages: number;
}
export interface PlatformStats {
  supporters: number; raised: number; campaignsFunded: number; isSampleData: boolean;
}
