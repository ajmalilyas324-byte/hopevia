import { withProgress } from "../progress";
import {
  UPDATES_PAGE_SIZE,
  type Campaign, type CampaignPage, type CampaignQuery,
  type CampaignUpdate, type CampaignWithProgress, type Category,
  type Contribution, type PlatformStats,
} from "../types";
import { CONFIG_ERROR, getMode, supabaseEnv } from "../config";
import { CATEGORIES } from "../categories";
import { seedCategories } from "./seed";
import { expireCampaigns, getDemoStore } from "../server/store";
import { foldSearchText, safeImageUrl } from "../validation";
import { PUBLIC_DATA_CACHE_TAG } from "../cache-tags";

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
    /** Completed contributions in total (recentSupporters caps at 5). */
    supportersTotal: number;
    /** Latest UPDATES_PAGE_SIZE only (Loop 142); older ones load
     * through GET /api/campaigns/[id]/updates?offset=. */
    updates: CampaignUpdate[];
    updatesHasMore: boolean;
  } | null>;
  getStats(): Promise<PlatformStats>;
}

/** Search folding lives in lib/validation.ts (foldSearchText) so
 * the admin searches in service.ts fold exactly the same way
 * (Loop 189); this name stays for the repository's own callers. */
export const normalizeSearchText = foldSearchText;
/** Query words, capped at 100 chars (Loop 152 Note: when the cap
 * cuts mid-word, the partial tail word is dropped instead of
 * becoming an impossible extra condition). */
function searchWords(raw: string): string[] {
  let q = raw.trim();
  if (q.length > 100) {
    q = q.slice(0, 100);
    const cut = q.lastIndexOf(" ");
    if (cut > 0) q = q.slice(0, cut);
  }
  const folded = normalizeSearchText(q);
  return folded ? folded.split(" ") : [];
}
/** Small edit distance for the did-you-mean suggestion (Loop 152). */
function editDistance(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 2) return 99;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++)
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1,
        prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}

function applyQuery(
  campaigns: Campaign[], contributions: Contribution[], query: CampaignQuery,
): CampaignPage {
  // Loop 183: fractional page/pageSize (?page=1.5) sliced mid-list and
  // left no page button selected — floor both, like listMyCampaigns.
  const pageSize = Math.max(1, Math.floor(query.pageSize ?? 6) || 6);
  const page = Math.max(1, Math.floor(query.page ?? 1) || 1);
  let items = campaigns
    .filter((c) => c.status === "live" || c.status === "funded")
    .map((c) => withProgress(c, contributions))
    // Derived status: an expired live campaign shows Closed and a live
    // campaign at goal shows Funded — discovery only lists open ones.
    .filter((c) => c.status === "live" || c.status === "funded");
  if (query.status) items = items.filter((c) => c.status === query.status);
  // Loop 184: a duplicate ?category=a&category=b arrives as an array
  // and crashed .trim() with a 500. Home/discover take the first value;
  // this guard keeps any future caller from crashing the same way.
  if (typeof query.categorySlug === "string" && query.categorySlug) {
    const slug = query.categorySlug.trim().toLowerCase();
    items = items.filter((c) => c.categorySlug === slug);
  }
  let suggestion: string | undefined;
  if (query.search?.trim()) {
    // Multi-word search (Loop 06): every word must appear somewhere in
    // title/story/category/creator — "maya nursing" finds Maya's
    // nursing campaign instead of demanding the exact phrase.
    // Loop 152: both sides folded (punctuation/hyphen/comma/accent).
    const words = searchWords(query.search);
    const haystacks = items.map((c) => normalizeSearchText(
      `${c.title} ${c.story} ${c.categoryName} ${c.creatorName}`));
    const matches = (ws: string[]) => haystacks
      .map((h, i) => (ws.length && ws.every((w) => h.includes(w)) ? i : -1))
      .filter((i) => i >= 0);
    const hitIdx = matches(words);
    if (hitIdx.length === 0 && words.length) {
      // Did you mean (Loop 152 Note 1): replace each word that
      // appears nowhere with the closest vocabulary word (1 edit for
      // short words, 2 for longer), and offer it only if the
      // corrected search actually finds something.
      const vocab = new Set<string>();
      for (const h of haystacks)
        for (const w of h.split(" ")) if (w.length >= 3) vocab.add(w);
      let changed = false;
      const fixed = words.map((w) => {
        if (haystacks.some((h) => h.includes(w))) return w;
        const maxDist = w.length <= 4 ? 1 : 2;
        let best = "", bestDist = maxDist + 1;
        for (const v of vocab) {
          const d = editDistance(w, v);
          if (d < bestDist) { best = v; bestDist = d; }
        }
        if (best) { changed = true; return best; }
        return w;
      });
      if (changed && matches(fixed).length) suggestion = fixed.join(" ");
    }
    const hitSet = new Set(hitIdx);
    items = items.filter((_, i) => hitSet.has(i));
  }
  // Loop 175: "most funded" sorts on the exact raised/goal ratio,
  // never the rounded display percent (99.6% must not outrank a
  // truly 100% funded campaign on the raised tiebreak). Every sort
  // ends in the same fixed tiebreaker (newest, then slug) so tied
  // campaigns keep one stable order across pages in demo AND live,
  // where PostgREST row order is otherwise unspecified.
  const ratio = (c: CampaignWithProgress) =>
    c.goalAmount > 0 ? c.raised / c.goalAmount : 0;
  const tie = (a: CampaignWithProgress, b: CampaignWithProgress) =>
    +new Date(b.createdAt) - +new Date(a.createdAt)
    || a.slug.localeCompare(b.slug);
  switch (query.sort ?? "newest") {
    case "ending-soon":
      items.sort((a, b) => a.daysLeft - b.daysLeft
        || +new Date(a.endDate) - +new Date(b.endDate) || tie(a, b)); break;
    case "most-funded":
      items.sort((a, b) => ratio(b) - ratio(a) || b.raised - a.raised
        || tie(a, b)); break;
    case "most-raised":
      items.sort((a, b) => b.raised - a.raised || tie(a, b)); break;
    case "most-supporters":
      items.sort((a, b) => b.supporters - a.supporters || b.raised - a.raised
        || tie(a, b)); break;
    default:
      items.sort(tie);
  }
  const total = items.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(page, totalPages);
  return {
    items: items.slice((safePage - 1) * pageSize, safePage * pageSize),
    total, page: safePage, totalPages,
    ...(suggestion ? { suggestion } : {}),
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
        .map((c) => {
          // Internal keys never reach the public page (Loop 132/163).
          const { idempotencyKey: _ik, providerIntentId: _pi, ...row } = c;
          void _ik; void _pi;
          return { ...row, isOrganizer: c.userId === campaign.creatorId };
        }),
      supportersTotal: store.contributions
        .filter((c) => c.campaignId === campaign.id && c.status === "completed").length,
      ...(() => {
        const all = store.updates
          .filter((u) => u.campaignId === campaign.id)
          .sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt));
        return {
          updates: all.slice(0, UPDATES_PAGE_SIZE),
          updatesHasMore: all.length > UPDATES_PAGE_SIZE,
        };
      })(),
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
      // Loop 190: tagged so any successful API write clears it at
      // once (http.ts handle) — 30s is only the no-write refresh.
      next: { revalidate: 30, tags: [PUBLIC_DATA_CACHE_TAG] },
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
      imageUrl: safeImageUrl(r.image_url), // Loop 117: never leak an unsafe stored URL
      goalAmount: num(r.goal_amount), currency: "USD",
      status: str(r.status) as Campaign["status"],
      rejectionReason: typeof r.rejection_reason === "string" ? r.rejection_reason : null,
      endDate: str(r.end_date), createdAt: str(r.created_at), updatedAt: str(r.updated_at),
      contentEditedAt: typeof r.content_edited_at === "string"
        ? r.content_edited_at : null,
    };
  }
  private async fetchAll() {
    const [campaignRows, contributionRows] = await Promise.all([
      this.get("campaigns?select=id,slug,creator_id,category_id,title,story,image_url,goal_amount,currency,status,rejection_reason,end_date,created_at,updated_at,content_edited_at,categories(name,slug),profiles!campaigns_creator_id_fkey(name,is_verified)&status=in.(live,funded,closed)&order=created_at.desc,slug.asc"),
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
    // Loop 159: one locked order everywhere (lib/categories.ts), so home
    // and Discover show the same chip order in demo and live — ordering
    // by name made live differ from the seeded/demo order.
    const rank = new Map(CATEGORIES.map((c, i) => [c.slug, i]));
    return rows
      .map((r) => ({ id: str(r.id), name: str(r.name), slug: str(r.slug) }))
      .sort((a, b) =>
        (rank.get(a.slug) ?? CATEGORIES.length) -
          (rank.get(b.slug) ?? CATEGORIES.length) ||
        a.name.localeCompare(b.name));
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
      `campaign_updates?select=*&campaign_id=eq.${campaign.id}`
      + `&order=created_at.desc&limit=${UPDATES_PAGE_SIZE + 1}`);
    return {
      campaign: withProgress(campaign, contributions),
      recentSupporters: contributions
        .filter((c) => c.campaignId === campaign.id)
        .sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt)).slice(0, 5),
      supportersTotal: contributions
        .filter((c) => c.campaignId === campaign.id).length,
      updates: updateRows.slice(0, UPDATES_PAGE_SIZE).map((r) => ({
        id: str(r.id), campaignId: str(r.campaign_id), title: str(r.title),
        body: str(r.body), createdAt: str(r.created_at),
        updatedAt: typeof r.updated_at === "string" ? r.updated_at : null,
      })),
      updatesHasMore: updateRows.length > UPDATES_PAGE_SIZE,
    };
  }
  async getStats(): Promise<PlatformStats> {
    const { campaigns, contributions } = await this.fetchAll();
    // Loop 177: stats cover only the campaigns fetchAll returns
    // (live/funded/closed) — an archived campaign's money/supporters
    // must leave the home totals with it, even on a live DB whose
    // public_contributions view predates the Loop 141 status filter.
    const visible = new Set(campaigns.map((c) => c.id));
    const counted = contributions.filter(
      (c) => c.status === "completed" && visible.has(c.campaignId));
    const raisedByCampaign = new Map<string, number>();
    for (const c of counted)
      raisedByCampaign.set(c.campaignId,
        (raisedByCampaign.get(c.campaignId) ?? 0) + c.amount);
    return {
      supporters: new Set(counted.map((c) => c.userId)).size,
      raised: counted.reduce((s, c) => s + c.amount, 0),
      // Loop 177: derived like the card's Funded badge (progress.ts),
      // not the stored status — the stored flip can lag a day behind
      // the goal (RLS/Cron), and a funded campaign that later closes
      // must stay in this lifetime count instead of dropping out.
      campaignsFunded: campaigns.filter((c) =>
        c.goalAmount > 0
        && (raisedByCampaign.get(c.id) ?? 0) >= c.goalAmount).length,
      isSampleData: false,
    };
  }
}

export function getRepository(): CampaignRepository {
  const mode = getMode();
  if (mode === "unconfigured") throw new Error(CONFIG_ERROR);
  if (mode === "demo") return new DemoRepository();
  const { url, anonKey } = supabaseEnv();
  return new SupabaseRepository(url.replace(/\/$/, ""), anonKey);
}
