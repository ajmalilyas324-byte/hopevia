import { withProgress } from "../progress";
import type {
  Campaign, CampaignPage, CampaignQuery, CampaignUpdate,
  CampaignWithProgress, Category, Contribution, PlatformStats,
} from "../types";
import { CONFIG_ERROR, getMode } from "../config";
import { seedCategories } from "./seed";
import { expireCampaigns, getDemoStore } from "../server/store";

/**
 * Repository abstraction: pages only talk to this interface.
 * - SupabaseRepository: real database (when env vars are configured)
 * - DemoRepository: built-in sample data (only when DEMO_MODE=true is
 *   set explicitly — never an automatic production fallback)
 */
/** Sitemap protocol limit is 50,000 URLs total; 4 are static pages. */
export const SITEMAP_CAMPAIGN_LIMIT = 49996;

export interface CampaignRepository {
  readonly isSampleData: boolean;
  listCategories(): Promise<Category[]>;
  listCampaigns(query: CampaignQuery): Promise<CampaignPage>;
  /** Lightweight slug/updated_at list for sitemap.xml (live/funded,
   * not expired, newest first, capped at SITEMAP_CAMPAIGN_LIMIT). */
  listSitemapCampaigns(): Promise<{ slug: string; updatedAt: string }[]>;
  getCampaignBySlug(slug: string): Promise<{
    campaign: CampaignWithProgress;
    recentSupporters: Contribution[];
    updates: CampaignUpdate[];
  } | null>;
  getStats(): Promise<PlatformStats>;
}

function applyQuery(
  campaigns: Campaign[], contributions: Contribution[], query: CampaignQuery,
): CampaignPage {
  const pageSize = query.pageSize ?? 6;
  const page = Math.max(1, query.page ?? 1);
  let items = campaigns
    .filter((c) => c.status === "live" || c.status === "funded")
    .map((c) => withProgress(c, contributions))
    // Derived status: an expired live campaign shows Closed and a live
    // campaign at goal shows Funded — discovery only lists open ones.
    .filter((c) => c.status === "live" || c.status === "funded");
  if (query.status) items = items.filter((c) => c.status === query.status);
  if (query.categorySlug) {
    const slug = query.categorySlug.trim().toLowerCase();
    items = items.filter((c) => c.categorySlug === slug);
  }
  if (query.search?.trim()) {
    // Multi-word search (Loop 06): every word must appear somewhere in
    // title/story/category/creator — "maya nursing" finds Maya's
    // nursing campaign instead of demanding the exact phrase.
    const words = query.search.trim().toLowerCase().slice(0, 100)
      .split(/\s+/).filter(Boolean);
    items = items.filter((c) => {
      const haystack =
        `${c.title} ${c.story} ${c.categoryName} ${c.creatorName}`.toLowerCase();
      return words.every((w) => haystack.includes(w));
    });
  }
  switch (query.sort ?? "newest") {
    case "ending-soon":
      items.sort((a, b) => a.daysLeft - b.daysLeft); break;
    case "most-funded":
      items.sort((a, b) => b.percent - a.percent || b.raised - a.raised); break;
    case "most-raised":
      items.sort((a, b) => b.raised - a.raised); break;
    case "most-supporters":
      items.sort((a, b) => b.supporters - a.supporters || b.raised - a.raised); break;
    default:
      items.sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt));
  }
  const total = items.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(page, totalPages);
  return {
    items: items.slice((safePage - 1) * pageSize, safePage * pageSize),
    total, page: safePage, totalPages,
  };
}

class DemoRepository implements CampaignRepository {
  readonly isSampleData = true;
  async listCategories() { return seedCategories; }
  async listCampaigns(query: CampaignQuery) {
    // Demo store = sample campaigns + campaigns created in demo mode, so a
    // campaign approved in the admin queue appears here immediately.
    const store = getDemoStore();
    expireCampaigns(store);
    return applyQuery(store.campaigns, store.contributions, query);
  }
  async listSitemapCampaigns() {
    const store = getDemoStore();
    expireCampaigns(store);
    const now = Date.now();
    return store.campaigns
      .filter((c) => (c.status === "live" || c.status === "funded")
        && new Date(c.endDate).getTime() >= now)
      .sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt))
      .slice(0, SITEMAP_CAMPAIGN_LIMIT)
      .map((c) => ({ slug: c.slug, updatedAt: c.updatedAt }));
  }
  async getCampaignBySlug(slug: string) {
    const store = getDemoStore();
    expireCampaigns(store);
    const campaign = store.campaigns.find((c) => c.slug === slug);
    if (!campaign || !["live", "funded", "closed"].includes(campaign.status)) return null;
    return {
      campaign: withProgress(campaign, store.contributions),
      recentSupporters: store.contributions
        .filter((c) => c.campaignId === campaign.id && c.status === "completed")
        .sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt))
        .slice(0, 5)
        .map((c) => ({ ...c, isOrganizer: c.userId === campaign.creatorId })),
      updates: store.updates
        .filter((u) => u.campaignId === campaign.id)
        .sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt)),
    };
  }
  async getStats(): Promise<PlatformStats> {
    // Sample platform stats, labelled as sample demo data in the UI.
    return { supporters: 12480, raised: 860000, campaignsFunded: 340, isSampleData: true };
  }
}

/* ---------------- Supabase (PostgREST) implementation ---------------- */
type Row = Record<string, unknown>;
const str = (v: unknown) => (typeof v === "string" ? v : "");
const num = (v: unknown) => (typeof v === "number" ? v : Number(v ?? 0));

class SupabaseRepository implements CampaignRepository {
  readonly isSampleData = false;
  constructor(private url: string, private anonKey: string) {}
  private async get(path: string): Promise<Row[]> {
    const res = await fetch(`${this.url}/rest/v1/${path}`, {
      headers: { apikey: this.anonKey, Authorization: `Bearer ${this.anonKey}` },
      next: { revalidate: 30 },
    });
    if (!res.ok) throw new Error(`Supabase request failed: ${res.status}`);
    return (await res.json()) as Row[];
  }
  private mapCampaign(r: Row): Campaign {
    const cat = (r.categories ?? {}) as Row;
    const prof = (r.profiles ?? {}) as Row;
    return {
      id: str(r.id), slug: str(r.slug), creatorId: str(r.creator_id),
      creatorName: str(prof.name) || "Hopevia creator",
      creatorVerified: prof.is_verified === true,
      categoryId: str(r.category_id), categoryName: str(cat.name),
      categorySlug: str(cat.slug), title: str(r.title), story: str(r.story),
      imageUrl: typeof r.image_url === "string" ? r.image_url : null,
      goalAmount: num(r.goal_amount), currency: "USD",
      status: str(r.status) as Campaign["status"],
      rejectionReason: typeof r.rejection_reason === "string" ? r.rejection_reason : null,
      endDate: str(r.end_date), createdAt: str(r.created_at), updatedAt: str(r.updated_at),
    };
  }
  private async fetchAll() {
    const [campaignRows, contributionRows] = await Promise.all([
      this.get("campaigns?select=*,categories(name,slug),profiles!campaigns_creator_id_fkey(name,is_verified)&status=in.(live,funded,closed)"),
      // public_contributions view: completed only, anonymous user_id
      // masked (Loop 07) — the table is no longer public-read.
      this.get("public_contributions?select=*"),
    ]);
    const campaigns = campaignRows.map((r) => this.mapCampaign(r));
    const contributions: Contribution[] = contributionRows.map((r) => ({
      id: str(r.id), campaignId: str(r.campaign_id),
      // supporter_key keeps anonymous supporters distinct for counting
      // without exposing who they are.
      userId: str(r.user_id) || str(r.supporter_key),
      supporterName: str(r.supporter_name) || "Supporter", amount: num(r.amount),
      message: typeof r.message === "string" ? r.message : null,
      isAnonymous: r.is_anonymous === true,
      isOrganizer: r.is_organizer === true,
      status: str(r.status) as Contribution["status"], createdAt: str(r.created_at),
    }));
    return { campaigns, contributions };
  }
  async listCategories(): Promise<Category[]> {
    const rows = await this.get("categories?select=*&order=name");
    return rows.map((r) => ({ id: str(r.id), name: str(r.name), slug: str(r.slug) }));
  }
  async listCampaigns(query: CampaignQuery) {
    const { campaigns, contributions } = await this.fetchAll();
    return applyQuery(campaigns, contributions, query);
  }
  async listSitemapCampaigns() {
    // Single light query (slug/updated_at/end_date only) instead of
    // paging listCampaigns, which re-ran fetchAll() — all campaigns
    // plus all contributions — once per sitemap page. Expired
    // live/funded rows are dropped here to match applyQuery's
    // derived-Closed exclusion.
    const rows = await this.get(
      "campaigns?select=slug,updated_at,end_date"
      + "&status=in.(live,funded)"
      + `&order=created_at.desc,slug.asc&limit=${SITEMAP_CAMPAIGN_LIMIT}`);
    const now = Date.now();
    return rows
      .filter((r) => new Date(str(r.end_date)).getTime() >= now)
      .map((r) => ({ slug: str(r.slug), updatedAt: str(r.updated_at) }));
  }
  async getCampaignBySlug(slug: string) {
    const { campaigns, contributions } = await this.fetchAll();
    const campaign = campaigns.find((c) => c.slug === slug);
    if (!campaign) return null;
    const updateRows = await this.get(
      `campaign_updates?select=*&campaign_id=eq.${campaign.id}&order=created_at.desc`);
    return {
      campaign: withProgress(campaign, contributions),
      recentSupporters: contributions
        .filter((c) => c.campaignId === campaign.id)
        .sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt)).slice(0, 5),
      updates: updateRows.map((r) => ({
        id: str(r.id), campaignId: str(r.campaign_id), title: str(r.title),
        body: str(r.body), createdAt: str(r.created_at),
        updatedAt: typeof r.updated_at === "string" ? r.updated_at : null,
      })),
    };
  }
  async getStats(): Promise<PlatformStats> {
    const { campaigns, contributions } = await this.fetchAll();
    return {
      supporters: new Set(contributions.map((c) => c.userId)).size,
      raised: contributions.reduce((s, c) => s + c.amount, 0),
      campaignsFunded: campaigns.filter((c) => c.status === "funded").length,
      isSampleData: false,
    };
  }
}

export function getRepository(): CampaignRepository {
  const mode = getMode();
  if (mode === "unconfigured") throw new Error(CONFIG_ERROR);
  if (mode === "demo") return new DemoRepository();
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
  return new SupabaseRepository(url.replace(/\/$/, ""), anonKey);
}
