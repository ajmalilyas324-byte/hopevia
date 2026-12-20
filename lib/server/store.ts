import { createHash, randomUUID } from "node:crypto";
import { DEFAULT_BRANDING, type SiteBranding } from "../branding";
import { seedCampaigns, seedContributions, seedUpdates } from "../data/seed";
import type {
  AdminAuditEntry, AppNotification, Campaign, CampaignReport,
  CampaignStatusHistory, CampaignUpdate, Contribution, Profile,
} from "../types";

/**
 * LOCAL DEMO STORE — used only when Supabase env vars are absent.
 *
 * Clearly-labelled fallback so the full flow (auth, create/edit, admin
 * approval, lifecycle, notifications, contributions, creator dashboard,
 * campaign updates) can be demoed and tested
 * before the owner creates a Supabase project. Data lives in server
 * memory: consistent across every page and API route while the server
 * runs, and reset to the seed state on restart. That limit is stated in
 * the UI ("Demo mode") and README — it is NOT the production database.
 * With Supabase configured, lib/server/service.ts uses Supabase Auth +
 * PostgREST with row-level security instead, and this store is unused.
 *
 * Demo accounts (demo-only passwords, documented in README — not real
 * secrets, never use them anywhere else):
 *   user@hopevia.demo / demo1234   (role: user)
 *   admin@hopevia.demo / admin1234 (role: admin)
 *   deactivated@hopevia.demo / demo1234 (is_active = false, blocked)
 */
export interface DemoUser extends Profile { passwordHash: string; }

export interface DemoStore {
  users: DemoUser[];
  sessions: Map<string, string>; // token -> userId
  campaigns: Campaign[];
  contributions: Contribution[];
  updates: CampaignUpdate[];
  history: CampaignStatusHistory[];
  notifications: AppNotification[];
  /** Loop 162: user reports about campaigns (admin moderation queue). */
  campaignReports: CampaignReport[];
  /** Loop 166: admin user-action + branding audit trail. */
  adminAuditLog: AdminAuditEntry[];
  /** Admin Branding settings (demo mode: in-memory, resets on restart). */
  branding: SiteBranding;
}

export const hashPassword = (password: string) =>
  createHash("sha256").update(`hopevia-demo:${password}`).digest("hex");
export const newId = () => randomUUID();
export const nowIso = () => new Date().toISOString();
const day = 86_400_000;
const fromNow = (d: number) => new Date(Date.now() + d * day).toISOString();
const ago = (d: number) => new Date(Date.now() - d * day).toISOString();

function seedStore(): DemoStore {
  const users: DemoUser[] = [
    { id: "demo-user", name: "Demo Creator", email: "user@hopevia.demo",
      role: "user", isVerified: true, verifiedAt: ago(20), isActive: true,
      createdAt: ago(30), passwordHash: hashPassword("demo1234") },
    { id: "demo-admin", name: "Hopevia Admin", email: "admin@hopevia.demo",
      role: "admin", isVerified: true, verifiedAt: ago(30), isActive: true,
      createdAt: ago(30), passwordHash: hashPassword("admin1234") },
    { id: "demo-other", name: "Lena Fischer", email: "other@hopevia.demo",
      role: "user", isVerified: false, verifiedAt: null, isActive: true,
      createdAt: ago(14), passwordHash: hashPassword("demo1234") },
    { id: "demo-inactive", name: "Deactivated User", email: "deactivated@hopevia.demo",
      role: "user", isVerified: false, verifiedAt: null, isActive: false,
      createdAt: ago(25), passwordHash: hashPassword("demo1234") },
  ];

  const extra: Campaign[] = [
    { id: "camp-draft-1", slug: "school-bags-for-200-children-draft",
      creatorId: "demo-user", creatorName: "Demo Creator", creatorVerified: true,
      categoryId: "cat-education", categoryName: "Education", categorySlug: "education",
      title: "School bags for 200 children",
      story: "Two hundred children in our district carry books in plastic bags. We will buy strong school bags, notebooks and pencils before the new term starts, and publish the delivery list in updates.",
      imageUrl: null, goalAmount: 3000, currency: "USD", status: "draft",
      rejectionReason: null, endDate: fromNow(30), createdAt: ago(2), updatedAt: ago(1) },
    { id: "camp-rejected-1", slug: "community-kitchen-rejected",
      creatorId: "demo-user", creatorName: "Demo Creator", creatorVerified: true,
      categoryId: "cat-community", categoryName: "Community", categorySlug: "community",
      title: "Community kitchen weekend meals",
      story: "Our volunteers cook weekend meals for elderly neighbours. The goal covers ingredients and gas for three months so nobody in the street goes hungry on weekends.",
      imageUrl: null, goalAmount: 1800, currency: "USD", status: "rejected",
      rejectionReason: "Please add more detail: how many people, where the kitchen is, and a simple cost breakdown.",
      endDate: fromNow(25), createdAt: ago(6), updatedAt: ago(4) },
    { id: "camp-pending-1", slug: "mobile-clinic-remote-villages",
      creatorId: "demo-other", creatorName: "Lena Fischer", creatorVerified: false,
      categoryId: "cat-health", categoryName: "Health", categorySlug: "health",
      title: "Mobile clinic for remote villages",
      story: "A nurse and a driver will visit six remote villages every week with basic medicine, blood-pressure checks and maternal care. The goal covers fuel, medicine and equipment for six months.",
      imageUrl: null, goalAmount: 12000, currency: "USD", status: "pending",
      rejectionReason: null, endDate: fromNow(40), createdAt: ago(1), updatedAt: ago(1) },
    { id: "camp-live-own", slug: "library-corner-demo",
      creatorId: "demo-user", creatorName: "Demo Creator", creatorVerified: true,
      categoryId: "cat-education", categoryName: "Education", categorySlug: "education",
      title: "A reading corner for our street library",
      story: "Our street library lends books from one small room. This campaign buys a rug, two low shelves and 150 children's books so young readers have a corner of their own.",
      imageUrl: null, goalAmount: 500, currency: "USD", status: "live",
      rejectionReason: null, endDate: fromNow(18), createdAt: ago(45), updatedAt: ago(2) },
  ];

  const extraContributions: Contribution[] = [
    // To the demo creator's live campaign, spread over weeks so the
    // Creator Dashboard weekly graph has real shape (total $235 of $500).
    { id: "cont-own-1", campaignId: "camp-live-own", userId: "demo-other",
      supporterName: "Lena F.", amount: 70, message: "Happy to help the library!",
      isAnonymous: false, status: "completed", createdAt: ago(3) },
    { id: "cont-own-2", campaignId: "camp-live-own", userId: "user-supporter-x",
      supporterName: "Anonymous", amount: 50, message: null, isAnonymous: true,
      status: "completed", createdAt: ago(2) },
    { id: "cont-own-3", campaignId: "camp-live-own", userId: "user-supporter-y",
      supporterName: "Omar S.", amount: 40, message: null, isAnonymous: false,
      status: "completed", createdAt: ago(10) },
    { id: "cont-own-4", campaignId: "camp-live-own", userId: "user-supporter-z",
      supporterName: "Eva K.", amount: 30, message: null, isAnonymous: false,
      status: "completed", createdAt: ago(17) },
    { id: "cont-own-5", campaignId: "camp-live-own", userId: "demo-other",
      supporterName: "Lena F.", amount: 25, message: null, isAnonymous: false,
      status: "completed", createdAt: ago(24) },
    { id: "cont-own-6", campaignId: "camp-live-own", userId: "user-supporter-w",
      supporterName: "Anonymous", amount: 20, message: null, isAnonymous: true,
      status: "completed", createdAt: ago(38) },
    // By the demo user, so My Contributions is not empty on first sign-in
    // ($150 completed across 3 campaigns + one refunded, not counted).
    { id: "cont-mine-1", campaignId: "camp-1", userId: "demo-user",
      supporterName: "Demo Creator", amount: 75,
      message: "Good luck with the final semester, Maya!",
      isAnonymous: false, status: "completed", createdAt: ago(5) },
    { id: "cont-mine-2", campaignId: "camp-3", userId: "demo-user",
      supporterName: "Anonymous", amount: 50, message: null,
      isAnonymous: true, status: "completed", createdAt: ago(12) },
    { id: "cont-mine-3", campaignId: "camp-6", userId: "demo-user",
      supporterName: "Demo Creator", amount: 25, message: null,
      isAnonymous: false, status: "completed", createdAt: ago(20) },
    { id: "cont-mine-4", campaignId: "camp-2", userId: "demo-user",
      supporterName: "Demo Creator", amount: 40, message: null,
      isAnonymous: false, status: "refunded", createdAt: ago(9) },
  ];

  const history: CampaignStatusHistory[] = [
    { id: "hist-1", campaignId: "camp-draft-1", contributionId: null,
      oldStatus: null, newStatus: "draft", changedBy: "demo-user",
      reason: null, createdAt: ago(2) },
    { id: "hist-2", campaignId: "camp-rejected-1", contributionId: null,
      oldStatus: null, newStatus: "draft", changedBy: "demo-user",
      reason: null, createdAt: ago(6) },
    { id: "hist-3", campaignId: "camp-rejected-1", contributionId: null,
      oldStatus: "draft", newStatus: "pending", changedBy: "demo-user",
      reason: null, createdAt: ago(5) },
    { id: "hist-4", campaignId: "camp-rejected-1", contributionId: null,
      oldStatus: "pending", newStatus: "rejected", changedBy: "demo-admin",
      reason: "Please add more detail: how many people, where the kitchen is, and a simple cost breakdown.",
      createdAt: ago(4) },
    { id: "hist-5", campaignId: "camp-pending-1", contributionId: null,
      oldStatus: "draft", newStatus: "pending", changedBy: "demo-other",
      reason: null, createdAt: ago(1) },
    { id: "hist-6", campaignId: "camp-live-own", contributionId: null,
      oldStatus: "pending", newStatus: "live", changedBy: "demo-admin",
      reason: null, createdAt: ago(44) },
  ];

  const notifications: AppNotification[] = [
    { id: "notif-1", userId: "demo-user", campaignId: "camp-rejected-1",
      type: "campaign_rejected", title: "Campaign needs changes",
      body: "“Community kitchen weekend meals” was not approved yet: Please add more detail: how many people, where the kitchen is, and a simple cost breakdown.",
      isRead: false, createdAt: ago(4) },
    { id: "notif-2", userId: "demo-user", campaignId: "camp-live-own",
      type: "contribution_received", title: "New contribution received",
      body: "Lena F. contributed $70 to “A reading corner for our street library”. Demo contribution — no real money.",
      isRead: false, createdAt: ago(3) },
    { id: "notif-3", userId: "demo-admin", campaignId: "camp-pending-1",
      type: "campaign_submitted", title: "Campaign waiting for review",
      body: "“Mobile clinic for remote villages” was submitted for review.",
      isRead: false, createdAt: ago(1) },
  ];

  return {
    users, sessions: new Map(),
    campaigns: [...seedCampaigns.map((c) => ({ ...c })), ...extra],
    contributions: [...seedContributions.map((c) => ({ ...c })), ...extraContributions],
    updates: [...seedUpdates.map((u) => ({ ...u })),
      { id: "upd-own-1", campaignId: "camp-live-own",
        title: "Shelves ordered",
        body: "Thank you, supporters — the two low shelves are ordered and the rug arrives this week. Book list comes in the next update.",
        createdAt: ago(2), updatedAt: null }],
    history, notifications, campaignReports: [], adminAuditLog: [],
    branding: { ...DEFAULT_BRANDING },
  };
}

// Survive Next.js dev hot-reloads; one store per server process.
const globalRef = globalThis as unknown as { __hopeviaDemoStore?: DemoStore };
export function getDemoStore(): DemoStore {
  if (!globalRef.__hopeviaDemoStore) globalRef.__hopeviaDemoStore = seedStore();
  return globalRef.__hopeviaDemoStore;
}

export const publicProfile = (u: DemoUser): Profile => ({
  id: u.id, name: u.name, email: u.email, role: u.role,
  isVerified: u.isVerified, verifiedAt: u.verifiedAt,
  isActive: u.isActive, createdAt: u.createdAt,
});

/** Lazy expiry, persisted: live/funded past end date -> closed (+ history
 * + campaign_closed notification to the owner, research 6.1 / Loop 10).
 * Also called by the daily Cron route (Week 4). Returns how many closed.
 * The notification fires exactly once: only on the status transition. */
export function expireCampaigns(store: DemoStore): number {
  const now = Date.now();
  let closed = 0;
  for (const c of store.campaigns) {
    if ((c.status === "live" || c.status === "funded") &&
        new Date(c.endDate).getTime() < now) {
      const old = c.status;
      c.status = "closed"; c.updatedAt = nowIso(); closed++;
      store.history.push({
        id: newId(), campaignId: c.id, contributionId: null,
        oldStatus: old, newStatus: "closed", changedBy: null,
        reason: "End date reached (expiry — lazy on read + daily Cron).",
        createdAt: nowIso(),
      });
      const raised = store.contributions
        .filter((k) => k.campaignId === c.id && k.status === "completed")
        .reduce((sum, k) => sum + k.amount, 0);
      store.notifications.push({
        id: newId(), userId: c.creatorId, campaignId: c.id,
        type: "campaign_closed", title: "Campaign closed",
        body: `“${c.title}” reached its end date and is now closed. ` +
          `It raised $${raised.toLocaleString("en-US")} of its ` +
          `$${c.goalAmount.toLocaleString("en-US")} goal. Thank you to every supporter.`,
        isRead: false, createdAt: nowIso(),
      });
      // Loop 140: supporters hear about the expiry close too
      // (distinct completed contributors, creator excluded).
      const supporterIds = [...new Set(store.contributions
        .filter((k) => k.campaignId === c.id && k.status === "completed")
        .map((k) => k.userId))].filter((uid) => uid !== c.creatorId);
      for (const uid of supporterIds)
        store.notifications.push({
          id: newId(), userId: uid, campaignId: c.id,
          type: "campaign_closed", title: "Campaign closed",
          body: `“${c.title}” reached its end date and is now closed. ` +
            "Thank you for supporting it — your record stays in " +
            "My Contributions.",
          isRead: false, createdAt: nowIso(),
        });
    }
  }
  return closed;
}
