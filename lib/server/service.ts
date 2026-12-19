import { CATEGORIES, categoryBySlug } from "../categories";
import { CONFIG_ERROR, getMode, type Mode } from "../config";
import { adminDisplayName } from "../display-name";
import { paymentProvider } from "../payments/demo-provider";
import { withProgress } from "../progress";
import type {
  AppNotification, Campaign, CampaignStatusHistory, CampaignUpdate,
  Contribution, ContributionWithCampaign, Profile,
} from "../types";
import {
  slugify, validateCampaignInput, validatePasswordChange, validateProfileName,
  validateUpdateInput, type CampaignInput,
} from "../validation";
import {
  expireCampaigns, getDemoStore, hashPassword, newId, nowIso, publicProfile,
  type DemoStore,
} from "./store";

/**
 * Service layer: auth + campaign lifecycle + admin approvals +
 * notifications (Week 2); contributions end-to-end, My Contributions,
 * creator dashboard and campaign updates (Week 3); admin metrics, user
 * management, reports, settings and Cron expiry (Week 4). ALL guards live here
 * on the server (owner-only edit/update-post, admin-only approve,
 * deactivated accounts blocked) — the browser UI only mirrors them.
 *
 * Two backends behind one interface:
 *  - Supabase (when NEXT_PUBLIC_SUPABASE_URL + ANON_KEY are set):
 *    Supabase Auth for signup/login (bcrypt + sessions by Supabase),
 *    PostgREST with the user's JWT so row-level security also applies.
 *  - Local demo store (only when DEMO_MODE=true is set explicitly):
 *    clearly-labelled fallback with seeded demo accounts; data resets
 *    on server restart. See store.ts. With neither configured the app
 *    reports a configuration error instead of silently enabling demo
 *    accounts in production (see lib/config.ts).
 */
export { getMode, type Mode };

/** Fail closed when neither Supabase nor explicit demo mode is set. */
function requireConfigured(): void {
  if (getMode() === "unconfigured") fail(503, CONFIG_ERROR);
}

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
const fail = (status: number, message: string): never => {
  throw new ApiError(status, message);
};

/* --------------------------- Rate limits --------------------------- */
/**
 * In-memory throttles (per server instance; Supabase Auth also limits
 * live sign-ins, and a future multi-instance deploy can move these to
 * the database/edge). Loop 01: login brute-force. Loop 05: $1-spam
 * contributions flooding the creator inbox.
 */
const rateRef = globalThis as unknown as {
  __hopeviaLoginFailures?: Map<string, number[]>;
  __hopeviaContributionTimes?: Map<string, number[]>;
};
const loginFailures = rateRef.__hopeviaLoginFailures ??= new Map();
const contributionTimes = rateRef.__hopeviaContributionTimes ??= new Map();
const LOGIN_MAX_FAILURES = 10;
const LOGIN_WINDOW_MS = 15 * 60_000;
const CONTRIBUTE_MAX_PER_HOUR = 30;

function recentHits(map: Map<string, number[]>, key: string, windowMs: number) {
  const cutoff = Date.now() - windowMs;
  const hits = (map.get(key) ?? []).filter((t) => t > cutoff);
  if (hits.length) map.set(key, hits); else map.delete(key);
  return hits;
}

/* ------------------------------ Auth ------------------------------ */

export interface AuthResult { profile: Profile | null; token: string | null; message: string; }

function supabaseConfig() {
  return {
    url: (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").replace(/\/$/, ""),
    anonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "",
  };
}
async function supabaseFetch(path: string, init: RequestInit, token?: string) {
  const { url, anonKey } = supabaseConfig();
  const res = await fetch(`${url}${path}`, {
    ...init,
    headers: {
      apikey: anonKey, "Content-Type": "application/json",
      Authorization: `Bearer ${token ?? anonKey}`,
      ...(init.headers ?? {}),
    },
    cache: "no-store",
  });
  const text = await res.text();
  let body: unknown = null;
  try { body = text ? JSON.parse(text) : null; } catch { body = text; }
  return { ok: res.ok, status: res.status, body };
}
type Row = Record<string, unknown>;
const str = (v: unknown) => (typeof v === "string" ? v : "");
const num = (v: unknown) => (typeof v === "number" ? v : Number(v ?? 0));

async function supabaseProfile(userId: string, email: string, token: string): Promise<Profile> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const { body } = await supabaseFetch(
      `/rest/v1/profiles?select=*&id=eq.${userId}`, { method: "GET" }, token);
    const row = Array.isArray(body) ? (body[0] as Row | undefined) : undefined;
    if (row) return {
      // Never fall back to the email prefix: this name becomes public
      // (supporter/creator lists) — Live Verify Minor 1, 19 Dec 2026.
      id: str(row.id), name: str(row.name).trim() || "Hopevia member", email,
      role: row.role === "admin" ? "admin" : "user",
      isVerified: row.is_verified === true,
      verifiedAt: typeof row.verified_at === "string" ? row.verified_at : null,
      isActive: row.is_active !== false, createdAt: str(row.created_at),
    };
    await new Promise((r) => setTimeout(r, 400)); // signup trigger may lag
  }
  return fail(500, "Your profile could not be loaded. Please try signing in again.");
}

export async function signup(name: string, email: string, password: string): Promise<AuthResult> {
  requireConfigured();
  if (getMode() === "demo") {
    const store = getDemoStore();
    if (store.users.some((u) => u.email === email))
      fail(409, "An account with this email already exists. Please sign in.");
    const user = {
      id: newId(), name, email, role: "user" as const, isVerified: false,
      verifiedAt: null, isActive: true, createdAt: nowIso(),
      passwordHash: hashPassword(password),
    };
    store.users.push(user);
    const token = newId();
    store.sessions.set(token, user.id);
    return { profile: publicProfile(user), token, message: "Account created (demo mode)." };
  }
  const { ok, body } = await supabaseFetch("/auth/v1/signup", {
    method: "POST", body: JSON.stringify({ email, password, data: { name } }),
  });
  const b = (body ?? {}) as Row;
  if (!ok) fail(400, str(b.msg) || str(b.message) || "Sign up failed. Please try again.");
  const token = str(b.access_token) || null;
  if (!token)
    return { profile: null, token: null,
      message: "Account created. Please confirm your email, then sign in." };
  const user = (b.user ?? {}) as Row;
  const profile = await supabaseProfile(str(user.id), email, token);
  return { profile, token, message: "Account created." };
}

export async function login(
  email: string, password: string, ip = "unknown",
): Promise<AuthResult> {
  requireConfigured();
  // Throttle BEFORE either backend: 10 failures / 15 min per email+IP.
  const throttleKey = `${email}|${ip}`;
  if (recentHits(loginFailures, throttleKey, LOGIN_WINDOW_MS).length
      >= LOGIN_MAX_FAILURES)
    fail(429, "Too many failed sign-in attempts. Please wait 15 minutes and try again.");
  const recordFailure = () => {
    const hits = recentHits(loginFailures, throttleKey, LOGIN_WINDOW_MS);
    hits.push(Date.now());
    loginFailures.set(throttleKey, hits);
  };
  if (getMode() === "demo") {
    const store = getDemoStore();
    const user = store.users.find((u) => u.email === email);
    if (!user || user.passwordHash !== hashPassword(password)) {
      recordFailure();
      fail(401, "Email or password is incorrect.");
    }
    if (!user!.isActive)
      fail(403, "This account has been deactivated. Please contact the Hopevia admin.");
    loginFailures.delete(throttleKey); // success clears the counter
    const token = newId();
    store.sessions.set(token, user!.id);
    return { profile: publicProfile(user!), token, message: "Signed in (demo mode)." };
  }
  const { ok, body } = await supabaseFetch("/auth/v1/token?grant_type=password", {
    method: "POST", body: JSON.stringify({ email, password }),
  });
  const b = (body ?? {}) as Row;
  if (!ok) { recordFailure(); fail(401, "Email or password is incorrect."); }
  loginFailures.delete(throttleKey); // success clears the counter
  const token = str(b.access_token);
  const user = (b.user ?? {}) as Row;
  const profile = await supabaseProfile(str(user.id), email, token);
  if (!profile.isActive) {
    await supabaseFetch("/auth/v1/logout", { method: "POST" }, token);
    fail(403, "This account has been deactivated. Please contact the Hopevia admin.");
  }
  return { profile, token, message: "Signed in." };
}

export async function logout(token: string | null): Promise<void> {
  if (!token || getMode() === "unconfigured") return;
  if (getMode() === "demo") getDemoStore().sessions.delete(token);
  else await supabaseFetch("/auth/v1/logout", { method: "POST" }, token);
}

/** Resolve the signed-in actor; deactivated accounts are signed out. */
export async function getActor(token: string | null): Promise<Profile | null> {
  if (!token || getMode() === "unconfigured") return null;
  if (getMode() === "demo") {
    const store = getDemoStore();
    const userId = store.sessions.get(token);
    const user = store.users.find((u) => u.id === userId);
    if (!user) return null;
    if (!user.isActive) {
      store.sessions.delete(token);
      fail(403, "This account has been deactivated and has been signed out.");
    }
    return publicProfile(user);
  }
  const { ok, body } = await supabaseFetch("/auth/v1/user", { method: "GET" }, token);
  if (!ok) return null;
  const user = (body ?? {}) as Row;
  const profile = await supabaseProfile(str(user.id), str(user.email), token);
  if (!profile.isActive) {
    await supabaseFetch("/auth/v1/logout", { method: "POST" }, token);
    fail(403, "This account has been deactivated and has been signed out.");
  }
  return profile;
}

export async function requireActor(token: string | null): Promise<Profile> {
  requireConfigured();
  const actor = await getActor(token);
  if (!actor) fail(401, "Please sign in first.");
  return actor!;
}

/* --------------------------- Backend --------------------------- */

interface Backend {
  getCampaignById(id: string): Promise<Campaign | null>;
  getCampaignBySlug(slug: string): Promise<Campaign | null>;
  listMine(actorId: string): Promise<Campaign[]>;
  listByStatus(status: string): Promise<Campaign[]>;
  listAllCampaigns(): Promise<Campaign[]>;
  insertCampaign(c: Campaign): Promise<Campaign>;
  updateCampaign(id: string, patch: Partial<Campaign>): Promise<Campaign>;
  deleteCampaign(id: string): Promise<void>;
  insertHistory(h: CampaignStatusHistory): Promise<void>;
  listHistory(campaignId: string): Promise<CampaignStatusHistory[]>;
  insertNotification(n: AppNotification): Promise<void>;
  listNotifications(userId: string, limit: number, offset: number): Promise<AppNotification[]>;
  countUnread(userId: string): Promise<number>;
  /** Returns false when the id is not one of the user's notifications. */
  markNotificationsRead(userId: string, id?: string): Promise<boolean>;
  findContributionByIdempotencyKey(userId: string, key: string): Promise<Contribution | null>;
  /** False only when the profile exists and is deactivated. */
  isUserActive(userId: string): Promise<boolean>;
  listContributions(campaignId: string): Promise<Contribution[]>;
  listContributionsByUser(userId: string): Promise<Contribution[]>;
  insertContribution(c: Contribution, intentId: string): Promise<void>;
  listUpdates(campaignId: string): Promise<CampaignUpdate[]>;
  getUpdate(id: string): Promise<CampaignUpdate | null>;
  insertUpdate(u: CampaignUpdate): Promise<CampaignUpdate>;
  updateUpdate(id: string, patch: { title: string; body: string }): Promise<CampaignUpdate>;
  deleteUpdate(id: string): Promise<void>;
  listAdminIds(): Promise<string[]>;
  countUsers(): Promise<number>;
  expire(): void;
  /* Week 4: admin users/reports, settings, cron */
  listProfiles(): Promise<Profile[]>;
  updateProfile(id: string, patch: Partial<Profile>): Promise<Profile>;
  listAllContributions(): Promise<Contribution[]>;
  killSessions(userId: string): void;
}

class DemoBackend implements Backend {
  constructor(private store: DemoStore) {}
  expire() { expireCampaigns(this.store); }
  async getCampaignById(id: string) {
    this.expire();
    return this.store.campaigns.find((c) => c.id === id) ?? null;
  }
  async getCampaignBySlug(slug: string) {
    this.expire();
    return this.store.campaigns.find((c) => c.slug === slug) ?? null;
  }
  async listMine(actorId: string) {
    this.expire();
    return this.store.campaigns.filter((c) => c.creatorId === actorId);
  }
  async listByStatus(status: string) {
    this.expire();
    return this.store.campaigns.filter((c) => c.status === status);
  }
  async listAllCampaigns() { this.expire(); return [...this.store.campaigns]; }
  async insertCampaign(c: Campaign) { this.store.campaigns.push(c); return c; }
  async updateCampaign(id: string, patch: Partial<Campaign>) {
    const c = this.store.campaigns.find((x) => x.id === id);
    if (!c) fail(404, "Campaign not found.");
    Object.assign(c!, patch, { updatedAt: nowIso() });
    return c!;
  }
  async deleteCampaign(id: string) {
    this.store.campaigns = this.store.campaigns.filter((c) => c.id !== id);
    this.store.history = this.store.history.filter((h) => h.campaignId !== id);
    this.store.contributions = this.store.contributions.filter((c) => c.campaignId !== id);
    this.store.updates = this.store.updates.filter((u) => u.campaignId !== id);
  }
  async insertHistory(h: CampaignStatusHistory) { this.store.history.push(h); }
  async listHistory(campaignId: string) {
    return this.store.history.filter((h) => h.campaignId === campaignId)
      .sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt));
  }
  async insertNotification(n: AppNotification) { this.store.notifications.push(n); }
  async listNotifications(userId: string, limit: number, offset: number) {
    return this.store.notifications.filter((n) => n.userId === userId)
      .sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt))
      .slice(offset, offset + limit);
  }
  async countUnread(userId: string) {
    return this.store.notifications
      .filter((n) => n.userId === userId && !n.isRead).length;
  }
  async markNotificationsRead(userId: string, id?: string) {
    let found = !id;
    for (const n of this.store.notifications)
      if (n.userId === userId && (!id || n.id === id)) { n.isRead = true; found = true; }
    return found;
  }
  async findContributionByIdempotencyKey(userId: string, key: string) {
    return this.store.contributions.find(
      (c) => c.userId === userId && c.idempotencyKey === key) ?? null;
  }
  async isUserActive(userId: string) {
    const user = this.store.users.find((u) => u.id === userId);
    return user ? user.isActive : true; // seed creators are not accounts
  }
  async listContributions(campaignId: string) {
    return this.store.contributions.filter((c) => c.campaignId === campaignId);
  }
  async insertContribution(c: Contribution) { this.store.contributions.push(c); }
  async listContributionsByUser(userId: string) {
    return this.store.contributions.filter((c) => c.userId === userId)
      .sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt));
  }
  async listUpdates(campaignId: string) {
    return this.store.updates.filter((u) => u.campaignId === campaignId)
      .sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt));
  }
  async getUpdate(id: string) {
    return this.store.updates.find((u) => u.id === id) ?? null;
  }
  async insertUpdate(u: CampaignUpdate) { this.store.updates.push(u); return u; }
  async updateUpdate(id: string, patch: { title: string; body: string }) {
    const u = this.store.updates.find((x) => x.id === id);
    if (!u) fail(404, "Update not found.");
    Object.assign(u!, patch, { updatedAt: nowIso() });
    return u!;
  }
  async deleteUpdate(id: string) {
    this.store.updates = this.store.updates.filter((u) => u.id !== id);
  }
  async listProfiles() { return this.store.users.map(publicProfile); }
  async updateProfile(id: string, patch: Partial<Profile>) {
    const user = this.store.users.find((u) => u.id === id);
    if (!user) fail(404, "User not found.");
    Object.assign(user!, patch);
    // Keep the denormalised creator label on demo campaigns in sync
    // (Supabase mode joins profiles, so it is automatic there).
    for (const c of this.store.campaigns)
      if (c.creatorId === id) {
        if (patch.name !== undefined) c.creatorName = patch.name;
        if (patch.isVerified !== undefined) c.creatorVerified = patch.isVerified;
      }
    return publicProfile(user!);
  }
  async listAllContributions() { return [...this.store.contributions]; }
  killSessions(userId: string) {
    for (const [token, uid] of this.store.sessions)
      if (uid === userId) this.store.sessions.delete(token);
  }
  async listAdminIds() {
    return this.store.users.filter((u) => u.role === "admin" && u.isActive).map((u) => u.id);
  }
  async countUsers() { return this.store.users.length; }
}

const CAMPAIGN_SELECT =
  "select=*,categories(name,slug),profiles!campaigns_creator_id_fkey(name,is_verified)";
function mapCampaignRow(r: Row): Campaign {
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

class SupabaseBackend implements Backend {
  constructor(private token: string) {}
  expire() { /* lazy display expiry in withProgress; daily Cron persists it (Week 4) */ }
  private async rest(path: string, init: RequestInit = {}): Promise<unknown> {
    const { ok, status, body } = await supabaseFetch(`/rest/v1/${path}`, init, this.token);
    if (!ok) {
      const b = (body ?? {}) as Row;
      fail(status === 401 || status === 403 ? 403 : 400,
        str(b.message) || "Database request failed.");
    }
    return body;
  }
  private async campaigns(query: string): Promise<Campaign[]> {
    const rows = await this.rest(`campaigns?${CAMPAIGN_SELECT}&${query}`) as Row[];
    return rows.map(mapCampaignRow);
  }
  async getCampaignById(id: string) {
    return (await this.campaigns(`id=eq.${encodeURIComponent(id)}`))[0] ?? null;
  }
  async getCampaignBySlug(slug: string) {
    return (await this.campaigns(`slug=eq.${encodeURIComponent(slug)}`))[0] ?? null;
  }
  listMine(actorId: string) { return this.campaigns(`creator_id=eq.${actorId}&order=created_at.desc`); }
  listByStatus(status: string) { return this.campaigns(`status=eq.${status}&order=created_at.asc`); }
  listAllCampaigns() { return this.campaigns("order=created_at.desc"); }
  private async categoryId(slug: string): Promise<string> {
    const rows = await this.rest(`categories?select=id&slug=eq.${slug}`) as Row[];
    if (!rows[0]) fail(400, "Please choose a category.");
    return str(rows[0].id);
  }
  async insertCampaign(c: Campaign): Promise<Campaign> {
    const rows = await this.rest("campaigns", {
      method: "POST",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify({
        slug: c.slug, creator_id: c.creatorId,
        category_id: await this.categoryId(c.categorySlug),
        title: c.title, story: c.story, image_url: c.imageUrl,
        goal_amount: c.goalAmount, currency: "USD", status: c.status,
        end_date: c.endDate,
      }),
    }) as Row[];
    return { ...c, id: str(rows[0].id), createdAt: str(rows[0].created_at),
      updatedAt: str(rows[0].updated_at) };
  }
  async updateCampaign(id: string, patch: Partial<Campaign>): Promise<Campaign> {
    const body: Row = { updated_at: nowIso() };
    if (patch.title !== undefined) body.title = patch.title;
    if (patch.story !== undefined) body.story = patch.story;
    if (patch.imageUrl !== undefined) body.image_url = patch.imageUrl;
    if (patch.goalAmount !== undefined) body.goal_amount = patch.goalAmount;
    if (patch.endDate !== undefined) body.end_date = patch.endDate;
    if (patch.status !== undefined) body.status = patch.status;
    if (patch.rejectionReason !== undefined) body.rejection_reason = patch.rejectionReason;
    if (patch.categorySlug !== undefined)
      body.category_id = await this.categoryId(patch.categorySlug);
    const rows = await this.rest(`campaigns?id=eq.${encodeURIComponent(id)}`, {
      method: "PATCH", headers: { Prefer: "return=representation" },
      body: JSON.stringify(body),
    }) as Row[];
    if (!rows.length) fail(403, "You do not have permission to change this campaign.");
    const updated = await this.getCampaignById(id);
    if (!updated) fail(404, "Campaign not found.");
    return updated!;
  }
  async deleteCampaign(id: string) {
    await this.rest(`campaigns?id=eq.${encodeURIComponent(id)}`, { method: "DELETE" });
  }
  async insertHistory(h: CampaignStatusHistory) {
    await this.rest("campaign_status_history", {
      method: "POST",
      body: JSON.stringify({
        campaign_id: h.campaignId, contribution_id: h.contributionId,
        old_status: h.oldStatus, new_status: h.newStatus,
        changed_by: h.changedBy, reason: h.reason,
      }),
    });
  }
  async listHistory(campaignId: string): Promise<CampaignStatusHistory[]> {
    const rows = await this.rest(
      `campaign_status_history?select=*&campaign_id=eq.${campaignId}&order=created_at.desc`) as Row[];
    return rows.map((r) => ({
      id: str(r.id), campaignId: str(r.campaign_id),
      contributionId: typeof r.contribution_id === "string" ? r.contribution_id : null,
      oldStatus: typeof r.old_status === "string" ? r.old_status : null,
      newStatus: str(r.new_status),
      changedBy: typeof r.changed_by === "string" ? r.changed_by : null,
      reason: typeof r.reason === "string" ? r.reason : null,
      createdAt: str(r.created_at),
    }));
  }
  async insertNotification(n: AppNotification) {
    // Security-definer RPC (schema.sql): a creator cannot insert rows for
    // admins directly under RLS, so notifications go through this function.
    await this.rest("rpc/create_notification", {
      method: "POST",
      body: JSON.stringify({
        p_user_id: n.userId, p_campaign_id: n.campaignId, p_type: n.type,
        p_title: n.title, p_body: n.body,
      }),
    });
  }
  async listNotifications(
    userId: string, limit: number, offset: number,
  ): Promise<AppNotification[]> {
    const rows = await this.rest(
      `notifications?select=*&user_id=eq.${userId}&order=created_at.desc` +
      `&limit=${limit}&offset=${offset}`) as Row[];
    return rows.map((r) => ({
      id: str(r.id), userId: str(r.user_id),
      campaignId: typeof r.campaign_id === "string" ? r.campaign_id : null,
      type: str(r.type), title: str(r.title), body: str(r.body),
      isRead: r.is_read === true, createdAt: str(r.created_at),
    }));
  }
  async countUnread(userId: string): Promise<number> {
    // Exact count over ALL unread, separate from the paged list query.
    const { url, anonKey } = supabaseConfig();
    const res = await fetch(
      `${url}/rest/v1/notifications?select=id&user_id=eq.${userId}&is_read=eq.false`,
      { headers: {
          apikey: anonKey, Authorization: `Bearer ${this.token}`,
          Prefer: "count=exact", Range: "0-0",
        }, cache: "no-store" });
    const range = res.headers.get("content-range") ?? "";
    const total = Number(range.split("/")[1]);
    if (res.ok && Number.isFinite(total)) return total;
    const rows = await this.rest(
      `notifications?select=id&user_id=eq.${userId}&is_read=eq.false`) as Row[];
    return rows.length;
  }
  async markNotificationsRead(userId: string, id?: string): Promise<boolean> {
    const filter = id
      ? `id=eq.${encodeURIComponent(id)}&user_id=eq.${userId}`
      : `user_id=eq.${userId}&is_read=eq.false`;
    const rows = await this.rest(`notifications?${filter}`, {
      method: "PATCH", headers: { Prefer: "return=representation" },
      body: JSON.stringify({ is_read: true }),
    }) as Row[];
    return !id || rows.length > 0;
  }
  async findContributionByIdempotencyKey(
    userId: string, key: string,
  ): Promise<Contribution | null> {
    const rows = await this.rest(
      `contributions?select=*&user_id=eq.${userId}` +
      `&idempotency_key=eq.${encodeURIComponent(key)}`) as Row[];
    return rows[0] ? this.mapContribution(rows[0]) : null;
  }
  async isUserActive(userId: string): Promise<boolean> {
    const rows = await this.rest(
      `profiles?select=is_active&id=eq.${encodeURIComponent(userId)}`) as Row[];
    return rows[0] ? rows[0].is_active !== false : true;
  }
  private mapContribution(r: Row): Contribution {
    return {
      id: str(r.id), campaignId: str(r.campaign_id), userId: str(r.user_id),
      supporterName: str(r.supporter_name) || "Supporter", amount: num(r.amount),
      message: typeof r.message === "string" ? r.message : null,
      isAnonymous: r.is_anonymous === true,
      status: str(r.status) as Contribution["status"], createdAt: str(r.created_at),
      idempotencyKey: typeof r.idempotency_key === "string" ? r.idempotency_key : null,
    };
  }
  async listContributions(campaignId: string): Promise<Contribution[]> {
    // Public totals/supporters come from the public_contributions VIEW
    // (completed only; anonymous user_id masked — Loop 07). The table
    // itself is own/admin/campaign-creator read only, so a contributor
    // could not otherwise see the campaign's raised total.
    const rows = await this.rest(
      `public_contributions?select=*&campaign_id=eq.${campaignId}&order=created_at.desc`) as Row[];
    return rows.map((r) => ({
      ...this.mapContribution(r),
      // Distinct-supporter counting without exposing who anonymous givers are.
      userId: str(r.user_id) || str(r.supporter_key),
    }));
  }
  async listContributionsByUser(userId: string): Promise<Contribution[]> {
    // RLS: own rows (any status) are readable by their owner.
    const rows = await this.rest(
      `contributions?select=*&user_id=eq.${userId}&order=created_at.desc`) as Row[];
    return rows.map((r) => this.mapContribution(r));
  }
  private mapUpdate(r: Row): CampaignUpdate {
    return {
      id: str(r.id), campaignId: str(r.campaign_id), title: str(r.title),
      body: str(r.body), createdAt: str(r.created_at),
      updatedAt: typeof r.updated_at === "string" ? r.updated_at : null,
    };
  }
  async listUpdates(campaignId: string): Promise<CampaignUpdate[]> {
    const rows = await this.rest(
      `campaign_updates?select=*&campaign_id=eq.${campaignId}&order=created_at.desc`) as Row[];
    return rows.map((r) => this.mapUpdate(r));
  }
  async getUpdate(id: string): Promise<CampaignUpdate | null> {
    const rows = await this.rest(
      `campaign_updates?select=*&id=eq.${encodeURIComponent(id)}`) as Row[];
    return rows[0] ? this.mapUpdate(rows[0]) : null;
  }
  async insertUpdate(u: CampaignUpdate): Promise<CampaignUpdate> {
    // RLS "updates owner insert": only the campaign owner can post.
    const rows = await this.rest("campaign_updates", {
      method: "POST", headers: { Prefer: "return=representation" },
      body: JSON.stringify({ campaign_id: u.campaignId, title: u.title, body: u.body }),
    }) as Row[];
    return rows[0] ? this.mapUpdate(rows[0]) : u;
  }
  async updateUpdate(id: string, patch: { title: string; body: string }) {
    const rows = await this.rest(`campaign_updates?id=eq.${encodeURIComponent(id)}`, {
      method: "PATCH", headers: { Prefer: "return=representation" },
      body: JSON.stringify({ ...patch, updated_at: nowIso() }),
    }) as Row[];
    if (!rows.length) fail(403, "Only the campaign owner can edit this update.");
    return this.mapUpdate(rows[0]);
  }
  async deleteUpdate(id: string) {
    await this.rest(`campaign_updates?id=eq.${encodeURIComponent(id)}`,
      { method: "DELETE" });
  }
  async insertContribution(c: Contribution, intentId: string) {
    await this.rest("contributions", {
      method: "POST",
      body: JSON.stringify({
        campaign_id: c.campaignId, user_id: c.userId,
        supporter_name: c.supporterName, amount: c.amount, message: c.message,
        is_anonymous: c.isAnonymous, status: c.status, provider_intent_id: intentId,
        idempotency_key: c.idempotencyKey ?? null,
      }),
    });
  }
  private mapProfile(r: Row): Profile {
    return {
      id: str(r.id), name: str(r.name), email: str(r.email),
      role: r.role === "admin" ? "admin" : "user",
      isVerified: r.is_verified === true,
      verifiedAt: typeof r.verified_at === "string" ? r.verified_at : null,
      isActive: r.is_active !== false, createdAt: str(r.created_at),
    };
  }
  async listProfiles(): Promise<Profile[]> {
    // Emails live in auth.users (not public). The admin_list_users RPC
    // (schema.sql, security definer) returns them to admins only; a
    // non-admin caller gets a clean error from the function itself.
    const rows = await this.rest("rpc/admin_list_users", {
      method: "POST", body: JSON.stringify({}),
    }) as Row[];
    return rows.map((r) => this.mapProfile(r));
  }
  async updateProfile(id: string, patch: Partial<Profile>): Promise<Profile> {
    const body: Row = {};
    if (patch.name !== undefined) body.name = patch.name;
    if (patch.role !== undefined) body.role = patch.role;
    if (patch.isVerified !== undefined) body.is_verified = patch.isVerified;
    if (patch.verifiedAt !== undefined) body.verified_at = patch.verifiedAt;
    if (patch.isActive !== undefined) body.is_active = patch.isActive;
    const rows = await this.rest(`profiles?id=eq.${encodeURIComponent(id)}`, {
      method: "PATCH", headers: { Prefer: "return=representation" },
      body: JSON.stringify(body),
    }) as Row[];
    if (!rows.length) fail(403, "You do not have permission to change this user.");
    return this.mapProfile(rows[0]);
  }
  async listAllContributions(): Promise<Contribution[]> {
    // RLS: an admin reads every contribution (policy "contributions
    // own admin creator read" includes public.is_admin()).
    const rows = await this.rest(
      "contributions?select=*&order=created_at.desc") as Row[];
    return rows.map((r) => this.mapContribution(r));
  }
  killSessions() { /* Supabase: getActor signs a deactivated user out on
    their next request; there is no server-side session list to purge. */ }
  async listAdminIds(): Promise<string[]> {
    const rows = await this.rest("profiles?select=id&role=eq.admin&is_active=eq.true") as Row[];
    return rows.map((r) => str(r.id));
  }
  async countUsers(): Promise<number> {
    const rows = await this.rest("profiles?select=id") as Row[];
    return rows.length;
  }
}

function backend(token: string): Backend {
  requireConfigured();
  return getMode() === "demo" ? new DemoBackend(getDemoStore()) : new SupabaseBackend(token);
}

/* ------------------------ Campaign service ------------------------ */

async function transition(
  be: Backend, campaign: Campaign, newStatus: Campaign["status"],
  actor: Profile | null, reason: string | null = null,
  extraPatch: Partial<Campaign> = {}, contributionId: string | null = null,
): Promise<Campaign> {
  const oldStatus = campaign.status;
  const updated = await be.updateCampaign(campaign.id, { ...extraPatch, status: newStatus });
  await be.insertHistory({
    id: newId(), campaignId: campaign.id, contributionId,
    oldStatus, newStatus, changedBy: actor?.id ?? null, reason, createdAt: nowIso(),
  });
  return updated;
}

async function notify(
  be: Backend, userId: string, campaign: Campaign,
  type: string, title: string, body: string,
) {
  await be.insertNotification({
    id: newId(), userId, campaignId: campaign.id, type, title, body,
    isRead: false, createdAt: nowIso(),
  });
}
async function notifyAdmins(be: Backend, campaign: Campaign) {
  for (const adminId of await be.listAdminIds())
    await notify(be, adminId, campaign, "campaign_submitted",
      "Campaign waiting for review",
      `“${campaign.title}” was submitted for review.`);
}

function parseInput(raw: unknown, forSubmission: boolean): CampaignInput {
  const result = validateCampaignInput(raw, { forSubmission });
  if ("errors" in result) fail(400, result.errors.join(" "));
  return (result as { value: CampaignInput }).value;
}
function campaignFromInput(actor: Profile, input: CampaignInput, status: Campaign["status"]): Campaign {
  const cat = categoryBySlug(input.categorySlug)!;
  return {
    id: newId(), slug: `${slugify(input.title)}-${newId().slice(0, 6)}`,
    creatorId: actor.id, creatorName: actor.name, creatorVerified: actor.isVerified,
    categoryId: cat.id, categoryName: cat.name, categorySlug: cat.slug,
    title: input.title, story: input.story, imageUrl: input.imageUrl,
    goalAmount: input.goalAmount, currency: "USD", status,
    rejectionReason: null, endDate: input.endDate,
    createdAt: nowIso(), updatedAt: nowIso(),
  };
}
const patchFromInput = (input: CampaignInput): Partial<Campaign> => {
  const cat = categoryBySlug(input.categorySlug)!;
  return {
    title: input.title, story: input.story, imageUrl: input.imageUrl,
    goalAmount: input.goalAmount, endDate: input.endDate,
    categoryId: cat.id, categoryName: cat.name, categorySlug: cat.slug,
  };
};

export async function createCampaign(
  token: string, actor: Profile, raw: unknown, submit: boolean,
): Promise<Campaign> {
  const input = parseInput(raw, submit);
  const be = backend(token);
  let campaign = await be.insertCampaign(
    campaignFromInput(actor, input, submit ? "pending" : "draft"));
  await be.insertHistory({
    id: newId(), campaignId: campaign.id, contributionId: null,
    oldStatus: null, newStatus: "draft", changedBy: actor.id,
    reason: null, createdAt: nowIso(),
  });
  if (submit) {
    await be.insertHistory({
      id: newId(), campaignId: campaign.id, contributionId: null,
      oldStatus: "draft", newStatus: "pending", changedBy: actor.id,
      reason: null, createdAt: nowIso(),
    });
    campaign = { ...campaign, status: "pending" };
    await notifyAdmins(be, campaign);
  }
  return campaign;
}

async function ownedCampaign(be: Backend, actor: Profile, id: string): Promise<Campaign> {
  const campaign = await be.getCampaignById(id);
  if (!campaign) fail(404, "Campaign not found.");
  if (campaign!.creatorId !== actor.id)
    fail(403, "Only the campaign owner can do this.");
  return campaign!;
}

export async function getCampaignForEdit(token: string, actor: Profile, id: string) {
  const be = backend(token);
  const campaign = await be.getCampaignById(id);
  if (!campaign) fail(404, "Campaign not found.");
  if (campaign!.creatorId !== actor.id && actor.role !== "admin")
    fail(403, "Only the campaign owner can edit this campaign.");
  return campaign!;
}

/**
 * Edit / submit / resubmit / archive — owner only.
 * Goal + end date lock once a campaign is Live (or Funded/Closed).
 */
export async function updateCampaignAction(
  token: string, actor: Profile, id: string, raw: unknown, action: string,
): Promise<Campaign> {
  const be = backend(token);
  const campaign = await ownedCampaign(be, actor, id);

  if (action === "archive") {
    // Spec: any non-draft may be archived (owner or admin). Drafts are
    // deleted instead; archived stays archived.
    if (campaign.status === "draft")
      fail(400, "A draft cannot be archived — delete it instead.");
    if (campaign.status === "archived")
      fail(400, "This campaign is already archived.");
    return transition(be, campaign, "archived", actor,
      "Archived by the creator — contributions are stopped.");
  }

  if (action === "submit") {
    if (!["draft", "rejected"].includes(campaign.status))
      fail(400, `A ${campaign.status} campaign cannot be submitted for review.`);
    // Fields may be edited in the same request (edit + resubmit); a bare
    // { action: "submit" } submits the stored draft as-is.
    const hasFields = raw && typeof raw === "object" && "title" in (raw as object);
    const input = hasFields
      ? parseInput(raw, true)
      : parseInput({
          title: campaign.title, categorySlug: campaign.categorySlug,
          goalAmount: campaign.goalAmount, endDate: campaign.endDate,
          story: campaign.story, imageUrl: campaign.imageUrl,
        }, true);
    const updated = await transition(be, campaign, "pending", actor, null,
      { ...patchFromInput(input), rejectionReason: null });
    await notifyAdmins(be, updated);
    return updated;
  }

  if (action === "save") {
    if (["pending", "archived"].includes(campaign.status))
      fail(400, campaign.status === "pending"
        ? "This campaign is waiting for admin review and cannot be edited right now."
        : "An archived campaign cannot be edited.");
    const input = parseInput(raw, false);
    const locked = ["live", "funded", "closed"].includes(campaign.status);
    // Goal, end date AND category lock at approval (same rule as the
    // schema guard trigger). End date compares at DATE level: the form
    // sends date-only (end of day UTC), so an unchanged calendar date
    // must not false-error against a stored timestamp (Loop 02).
    if (locked &&
        (input.goalAmount !== campaign.goalAmount ||
         input.categorySlug !== campaign.categorySlug ||
         input.endDate.slice(0, 10) !== campaign.endDate.slice(0, 10)))
      fail(400, "Goal amount, end date and category are locked after admin approval.");
    return be.updateCampaign(id, patchFromInput(input));
  }

  return fail(400, "Unknown action.");
}

export async function deleteDraft(token: string, actor: Profile, id: string): Promise<void> {
  const be = backend(token);
  const campaign = await ownedCampaign(be, actor, id);
  if (campaign.status !== "draft")
    fail(400, "Only a draft can be deleted. Live campaigns can be archived instead.");
  await be.deleteCampaign(id); // hard delete — no 'deleted' status (locked)
}

export async function listMyCampaigns(
  token: string, actor: Profile,
  query: { status?: string; page?: number; pageSize?: number } = {},
) {
  const STATUSES = ["draft", "pending", "live", "funded", "closed",
    "rejected", "archived"];
  if (query.status && query.status !== "all" && !STATUSES.includes(query.status))
    fail(400, "Unknown campaign status filter.");
  const be = backend(token);
  const mine = await be.listMine(actor.id);
  const all = [];
  for (const c of mine) {
    const contributions = await be.listContributions(c.id);
    all.push({
      ...withProgress(c, contributions),
      history: await be.listHistory(c.id),
    });
  }
  all.sort((a, b) => +new Date(b.updatedAt) - +new Date(a.updatedAt));
  // Pagination + status filter (Loop 88), pageSize capped at 50 like
  // contributions/mine so a huge account cannot pull everything at once.
  const filtered = query.status && query.status !== "all"
    ? all.filter((c) => c.status === query.status) : all;
  const pageSize = Math.min(50, Math.max(1, Math.floor(query.pageSize ?? 50) || 50));
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const page = Math.min(Math.max(1, Math.floor(query.page ?? 1) || 1), totalPages);
  return {
    items: filtered.slice((page - 1) * pageSize, page * pageSize),
    total: filtered.length, page, totalPages,
  };
}

/* --------------------------- Admin --------------------------- */

function requireAdmin(actor: Profile) {
  if (actor.role !== "admin") fail(403, "Only an admin can do this.");
}

export async function adminOverview(token: string, actor: Profile) {
  requireAdmin(actor);
  const be = backend(token);
  const [pending, all, users, contributions] = await Promise.all([
    be.listByStatus("pending"), be.listAllCampaigns(), be.countUsers(),
    be.listAllContributions(),
  ]);
  const withRaised = async (c: Campaign) =>
    withProgress(c, await be.listContributions(c.id));
  // Week 4 metrics: completed contributions only — refunded/failed money
  // is never counted as raised (same rule as every other total).
  const completed = contributions.filter((c) => c.status === "completed");
  const counts = {
    pending: pending.length,
    live: all.filter((c) => c.status === "live").length,
    funded: all.filter((c) => c.status === "funded").length,
    totalCampaigns: all.length, users,
  };
  return {
    pending: await Promise.all(pending.map(withRaised)),
    live: await Promise.all(
      all.filter((c) => ["live", "funded"].includes(c.status)).map(withRaised)),
    counts,
    metrics: {
      users,
      live: counts.live, funded: counts.funded, pending: counts.pending,
      totalCampaigns: counts.totalCampaigns,
      totalRaised: completed.reduce((sum, c) => sum + c.amount, 0),
      contributions: completed.length,
      supporters: new Set(completed.map((c) => c.userId)).size,
      refunded: contributions.filter((c) => c.status === "refunded").length,
    },
  };
}

export async function adminCampaignAction(
  token: string, actor: Profile, id: string, action: string, reason: string,
): Promise<Campaign> {
  requireAdmin(actor);
  const be = backend(token);
  const campaign = await be.getCampaignById(id);
  if (!campaign) fail(404, "Campaign not found.");
  const c = campaign!;


  if (action === "approve") {
    if (c.status !== "pending")
      fail(400, `Only a campaign waiting for review can be approved (this one is ${c.status}).`);
    // Re-validate at approval: goal > 0 and end date still in the future.
    parseInput({
      title: c.title, categorySlug: c.categorySlug, goalAmount: c.goalAmount,
      endDate: c.endDate, story: c.story, imageUrl: c.imageUrl,
    }, true);
    const updated = await transition(be, c, "live", actor, null, { rejectionReason: null });
    await notify(be, c.creatorId, updated, "campaign_approved",
      "Your campaign is live",
      `“${c.title}” was approved and is now live. Goal and end date are locked.`);
    return updated;
  }
  if (action === "reject") {
    if (c.status !== "pending")
      fail(400, `Only a campaign waiting for review can be rejected (this one is ${c.status}).`);
    if (reason.trim().length < 5)
      fail(400, "Please write a short rejection reason so the creator knows what to fix.");
    if (reason.trim().length > 500)
      fail(400, "Rejection reason is too long (max 500 characters).");
    const updated = await transition(be, c, "rejected", actor, reason.trim(),
      { rejectionReason: reason.trim() });
    await notify(be, c.creatorId, updated, "campaign_rejected",
      "Campaign needs changes",
      `“${c.title}” was not approved yet: ${reason.trim()}`);
    return updated;
  }
  if (action === "archive") {
    if (c.status === "draft")
      fail(400, "A draft cannot be archived.");
    if (c.status === "archived")
      fail(400, "This campaign is already archived.");
    const updated = await transition(be, c, "archived", actor,
      "Archived by admin — contributions are stopped.");
    await notify(be, c.creatorId, updated, "campaign_archived",
      "Campaign archived",
      `“${c.title}” was archived by the admin and no longer accepts contributions.`);
    return updated;
  }
  if (action === "close") {
    // Spec 6.1: admin closes a Live/Funded campaign for policy reasons
    // (status Closed, page stays visible — unlike Archive which hides it).
    if (!["live", "funded"].includes(c.status))
      fail(400, `Only a live or funded campaign can be closed (this one is ${c.status}).`);
    const updated = await transition(be, c, "closed", actor,
      "Closed by admin (policy).");
    await notify(be, c.creatorId, updated, "campaign_closed",
      "Campaign closed",
      `“${c.title}” was closed by the admin and no longer accepts contributions.`);
    return updated;
  }
  return fail(400, "Unknown action.");
}

/* ------------------------ Notifications ------------------------ */

export async function listNotifications(
  token: string, actor: Profile,
  query: { limit?: number; offset?: number } = {},
) {
  const be = backend(token);
  // Latest 50 by default (cap 100); unread counted over ALL rows.
  const limit = Math.min(100, Math.max(1, Math.floor(query.limit ?? 50) || 50));
  const offset = Math.max(0, Math.floor(query.offset ?? 0) || 0);
  const rawPlus = await be.listNotifications(actor.id, limit + 1, offset);
  const hasMore = rawPlus.length > limit;
  const raw = rawPlus.slice(0, limit);
  // Resolve campaign slug/title/status so each notification links to the
  // right place (campaign page, My campaigns, admin queue, ...).
  const cache = new Map<string, Campaign | null>();
  const items: AppNotification[] = [];
  for (const n of raw) {
    let campaign: Campaign | null = null;
    if (n.campaignId) {
      if (!cache.has(n.campaignId))
        cache.set(n.campaignId, await be.getCampaignById(n.campaignId));
      campaign = cache.get(n.campaignId) ?? null;
    }
    items.push({
      ...n,
      campaignSlug: campaign?.slug ?? null,
      campaignTitle: campaign?.title ?? null,
      campaignStatus: campaign
        ? withProgress(campaign, await be.listContributions(campaign.id)).status
        : null,
    });
  }
  return {
    items, unread: await be.countUnread(actor.id),
    limit, offset, hasMore,
  };
}
export async function markNotificationsRead(token: string, actor: Profile, id?: string) {
  const found = await backend(token).markNotificationsRead(actor.id, id);
  if (id && !found) fail(404, "Notification not found.");
  return listNotifications(token, actor);
}
export async function unreadCount(token: string, actor: Profile): Promise<number> {
  return backend(token).countUnread(actor.id);
}

/* ------------------------ Contribute ------------------------ */

/**
 * Demo contribution through the payment-provider interface (only the
 * charge is simulated). Records the contribution, notifies the creator,
 * and moves Live -> Funded when the goal is reached (contributions
 * continue until the end date, then lazy expiry closes it).
 */
export async function contribute(
  token: string, actor: Profile, slug: string,
  input: {
    amount: number; supporterName: string; isAnonymous: boolean;
    message?: string; idempotencyKey?: string;
  },
) {
  const be = backend(token);
  const campaign = await be.getCampaignBySlug(slug);
  if (!campaign) fail(404, "Campaign not found.");
  const c = campaign!;

  // Organizer self-contribution (owner decision 19 Dec 2026): allowed
  // GoFundMe-style, but never anonymous — it is labelled "Organizer"
  // in supporter lists, so hiding the name would mislead supporters.
  if (input.isAnonymous && actor.id === c.creatorId)
    fail(400, "As the organizer, your contribution to your own campaign cannot be anonymous — it is shown with an Organizer label.");

  // Idempotency (Loop 03): a retry / double-click with the same key
  // returns the original result instead of recording (or, with a real
  // provider later, charging) twice. Checked before status/rate limits
  // so a replay still answers correctly after the campaign closes.
  const idempotencyKey =
    typeof input.idempotencyKey === "string" && input.idempotencyKey.trim()
      ? input.idempotencyKey.trim().slice(0, 128) : null;
  if (idempotencyKey) {
    const existing = await be.findContributionByIdempotencyKey(actor.id, idempotencyKey);
    if (existing) {
      const now = withProgress(c, await be.listContributions(c.id));
      return {
        message: "Demo contribution recorded — no real money was charged.",
        amount: existing.amount,
        contribution: {
          id: existing.id, amount: existing.amount,
          status: existing.status, isAnonymous: existing.isAnonymous,
          createdAt: existing.createdAt,
        },
        goalReached: false, duplicate: true,
        raised: now.raised, supporters: now.supporters,
        percent: now.percent, status: now.status,
      };
    }
  }

  // Whole dollars only — never silently round $1.49 to $1 (Loop 03).
  if (!Number.isFinite(input.amount) || !Number.isInteger(input.amount))
    fail(400, "Please enter a whole-dollar amount (whole dollars only — no cents).");

  const progress = withProgress(c, await be.listContributions(c.id));
  if (progress.status !== "live" && progress.status !== "funded")
    fail(400, progress.status === "archived"
      ? "This campaign is archived and no longer accepts contributions."
      : progress.status === "closed"
        ? "This campaign has ended and no longer accepts contributions."
        : "This campaign is not accepting contributions.");

  // Deactivated creator: campaign stays visible but contributions pause
  // until the account is reactivated (Loop 04 — pause, not archive).
  if (!(await be.isUserActive(c.creatorId)))
    fail(400, "Contributions are paused because the creator's account is currently deactivated.");

  // Spam guard (Loop 05): max 30 contributions per user per hour.
  if (recentHits(contributionTimes, actor.id, 3_600_000).length
      >= CONTRIBUTE_MAX_PER_HOUR)
    fail(429, "Too many contributions in the last hour. Please wait a little and try again.");

  // Explicit caps (Loop 63): reject instead of silently truncating.
  if ((input.message ?? "").trim().length > 280)
    fail(400, "Support message is too long (max 280 characters).");
  if (!input.isAnonymous && input.supporterName.trim().length > 80)
    fail(400, "Supporter name is too long (max 80 characters).");
  // Public name: chosen name, else profile name — but never the email
  // prefix or the generic profile fallback (Live Verify Minor 1).
  const actorPublicName =
    actor.name.trim() && actor.name.trim() !== "Hopevia member" &&
    actor.name.trim().toLowerCase() !== actor.email.split("@")[0].toLowerCase()
      ? actor.name.trim() : "Supporter";
  const supporterName = input.isAnonymous ? "Anonymous"
    : (input.supporterName.trim() || actorPublicName);
  const message = (input.message ?? "").trim() || null;
  let intent;
  try {
    intent = await paymentProvider.createIntent({
      campaignId: c.id, campaignStatus: progress.status,
      amount: input.amount, supporterName, isAnonymous: input.isAnonymous,
    });
  } catch (e) {
    fail(400, e instanceof Error ? e.message : "Invalid contribution.");
  }
  const result = await paymentProvider.confirmIntent(intent!);
  if (result.status !== "completed") fail(400, result.message);

  const contribution: Contribution = {
    id: newId(), campaignId: c.id, userId: actor.id, supporterName,
    amount: result.amount, message, isAnonymous: input.isAnonymous,
    status: "completed", createdAt: nowIso(), idempotencyKey,
  };
  try {
    await be.insertContribution(contribution, result.intentId);
  } catch (e) {
    // Unique (user_id, idempotency_key) race: a parallel retry won.
    // Return that row instead of erroring or double-recording.
    if (idempotencyKey) {
      const existing = await be.findContributionByIdempotencyKey(actor.id, idempotencyKey);
      if (existing) {
        const now = withProgress(c, await be.listContributions(c.id));
        return {
          message: "Demo contribution recorded — no real money was charged.",
          amount: existing.amount,
          contribution: {
            id: existing.id, amount: existing.amount,
            status: existing.status, isAnonymous: existing.isAnonymous,
            createdAt: existing.createdAt,
          },
          goalReached: false, duplicate: true,
          raised: now.raised, supporters: now.supporters,
          percent: now.percent, status: now.status,
        };
      }
    }
    throw e;
  }
  const hits = recentHits(contributionTimes, actor.id, 3_600_000);
  hits.push(Date.now());
  contributionTimes.set(actor.id, hits);

  const after = withProgress(c, await be.listContributions(c.id));
  const goalReachedNow = c.status === "live" && after.raised >= c.goalAmount;
  let finalCampaign = c;
  if (goalReachedNow) {
    try {
      finalCampaign = await transition(be, c, "funded", actor,
        "Goal reached — contributions continue until the end date.", {}, contribution.id);
    } catch {
      // Supabase RLS: only the owner/admin may update the campaign row, so a
      // contributor cannot flip Live -> Funded. withProgress() derives the
      // Funded display from totals; the stored flip happens on the owner's
      // or admin's next action / the Week 4 Cron.
      finalCampaign = { ...c, status: "funded" };
    }
    // Goal-reached goes to the creator even if they made the final
    // contribution themselves — it is their milestone.
    await notify(be, c.creatorId, finalCampaign, "goal_reached",
      "Goal reached 🎉",
      `“${c.title}” reached its ${"$"}${c.goalAmount.toLocaleString("en-US")} goal. Contributions continue until the end date.`);
  }
  if (c.creatorId !== actor.id)
    await notify(be, c.creatorId, finalCampaign, "contribution_received",
      "New contribution received",
      `${supporterName} contributed $${result.amount.toLocaleString("en-US")} to “${c.title}”. Demo contribution — no real money.`);
  // The supporter always gets a receipt in Notifications + My Contributions.
  await notify(be, actor.id, finalCampaign, "contribution_recorded",
    goalReachedNow ? "Thank you — your contribution reached the goal 🎉"
      : "Thank you — contribution recorded",
    `You contributed $${result.amount.toLocaleString("en-US")} to “${c.title}”${input.isAnonymous ? " anonymously" : ""}. Demo contribution — no real money was charged. See it any time in My Contributions.`);

  return {
    message: result.message, amount: result.amount,
    contribution: {
      id: contribution.id, amount: contribution.amount,
      status: contribution.status, isAnonymous: contribution.isAnonymous,
      createdAt: contribution.createdAt,
    },
    goalReached: goalReachedNow, duplicate: false,
    raised: after.raised, supporters: after.supporters,
    percent: after.percent, status: finalCampaign.status === "live" && after.raised >= c.goalAmount
      ? "funded" : after.status,
  };
}

/* --------------------- My Contributions (Week 3) --------------------- */

/**
 * The signed-in user's own contribution history with totals.
 * Totals count COMPLETED contributions only; refunded/failed rows are
 * shown with their status but never added to "total given".
 */
export async function listMyContributions(
  token: string, actor: Profile,
  query: { status?: string; page?: number; pageSize?: number } = {},
) {
  const be = backend(token);
  const mine = await be.listContributionsByUser(actor.id);
  const cache = new Map<string, Campaign | null>();
  const joined: ContributionWithCampaign[] = [];
  for (const c of mine) {
    if (!cache.has(c.campaignId))
      cache.set(c.campaignId, await be.getCampaignById(c.campaignId));
    const campaign = cache.get(c.campaignId) ?? null;
    joined.push({
      ...c,
      // Anonymous stays anonymous everywhere public; in the owner's own
      // history we still label it, so they can see how it was shown.
      campaignTitle: campaign?.title ?? "Campaign removed",
      campaignSlug: campaign?.slug ?? "",
      campaignStatus: campaign?.status ?? "archived",
      categoryName: campaign?.categoryName ?? "",
    });
  }
  const completed = joined.filter((c) => c.status === "completed");
  const totals = {
    totalGiven: completed.reduce((sum, c) => sum + c.amount, 0),
    completedCount: completed.length,
    campaignsSupported: new Set(completed.map((c) => c.campaignId)).size,
    refundedTotal: joined.filter((c) => c.status === "refunded")
      .reduce((sum, c) => sum + c.amount, 0),
    refundedCount: joined.filter((c) => c.status === "refunded").length,
    failedCount: joined.filter((c) => c.status === "failed").length,
  };
  const filtered = query.status && query.status !== "all"
    ? joined.filter((c) => c.status === query.status) : joined;
  const pageSize = Math.min(50, Math.max(1, query.pageSize ?? 10));
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const page = Math.min(Math.max(1, query.page ?? 1), totalPages);
  return {
    items: filtered.slice((page - 1) * pageSize, page * pageSize),
    totals, total: filtered.length, page, totalPages,
  };
}

/* --------------------- Creator Dashboard (Week 3) --------------------- */

/**
 * Everything a creator needs on one screen: totals across their own
 * campaigns, an 8-week contributions graph (completed only, 7-day
 * buckets ending today), latest contributions (anonymous masked) and a
 * per-campaign summary. All derived from contribution records.
 */
export async function creatorDashboard(token: string, actor: Profile) {
  const be = backend(token);
  const mine = await be.listMine(actor.id);
  const perCampaign = new Map<string, Contribution[]>();
  const all: Contribution[] = [];
  for (const c of mine) {
    const rows = await be.listContributions(c.id);
    perCampaign.set(c.id, rows);
    all.push(...rows);
  }
  const completed = all.filter((c) => c.status === "completed");
  const campaigns = mine
    .map((c) => withProgress(c, perCampaign.get(c.id) ?? []))
    .sort((a, b) => b.raised - a.raised);
  const byId = new Map(mine.map((c) => [c.id, c]));

  const WEEK = 7 * 86_400_000;
  const now = Date.now();
  const weekly = Array.from({ length: 8 }, (_, i) => {
    const start = now - (8 - i) * WEEK;
    const end = start + WEEK;
    const rows = completed.filter((c) => {
      const t = new Date(c.createdAt).getTime();
      return t >= start && t < end;
    });
    return {
      weekStart: new Date(start).toISOString(),
      label: new Date(start).toLocaleDateString("en-US",
        { month: "short", day: "numeric" }),
      amount: rows.reduce((sum, c) => sum + c.amount, 0),
      count: rows.length,
    };
  });

  const latest = [...completed]
    .sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt))
    .slice(0, 10)
    .map((c) => ({
      id: c.id, amount: c.amount, message: c.message,
      supporterName: c.isAnonymous ? "Anonymous" : c.supporterName,
      isAnonymous: c.isAnonymous, createdAt: c.createdAt,
      isOrganizer: c.userId === actor.id,
      campaignTitle: byId.get(c.campaignId)?.title ?? "",
      campaignSlug: byId.get(c.campaignId)?.slug ?? "",
    }));

  return {
    totals: {
      raised: completed.reduce((sum, c) => sum + c.amount, 0),
      supporters: new Set(completed.map((c) => c.userId)).size,
      contributions: completed.length,
      campaigns: mine.length,
      live: campaigns.filter((c) => c.status === "live").length,
      funded: campaigns.filter((c) => c.status === "funded").length,
      pending: campaigns.filter((c) => c.status === "pending").length,
    },
    weekly, latest, campaigns,
  };
}

/* --------------------- Campaign updates (Week 3) --------------------- */

const UPDATE_ALLOWED = ["live", "funded", "closed"];
function parseUpdate(raw: unknown): { title: string; body: string } {
  const result = validateUpdateInput(raw);
  if ("errors" in result) fail(400, result.errors.join(" "));
  return (result as { value: { title: string; body: string } }).value;
}

export async function listCampaignUpdates(
  token: string | null, actor: Profile | null, campaignId: string,
) {
  const be = backend(token ?? "");
  const campaign = await be.getCampaignById(campaignId);
  if (!campaign) fail(404, "Campaign not found.");
  const isPublic = ["live", "funded", "closed"].includes(campaign!.status);
  if (!isPublic && actor?.id !== campaign!.creatorId && actor?.role !== "admin")
    fail(404, "Campaign not found.");
  return be.listUpdates(campaignId);
}

export async function createCampaignUpdate(
  token: string, actor: Profile, campaignId: string, raw: unknown,
) {
  const be = backend(token);
  const campaign = await ownedCampaign(be, actor, campaignId);
  if (!UPDATE_ALLOWED.includes(campaign.status))
    fail(400, campaign.status === "archived"
      ? "An archived campaign cannot receive updates."
      : "Updates can be posted once the campaign is live.");
  const input = parseUpdate(raw);
  const update = await be.insertUpdate({
    id: newId(), campaignId, ...input, createdAt: nowIso(), updatedAt: null,
  });
  return { update, updates: await be.listUpdates(campaignId) };
}

async function ownedUpdate(
  be: Backend, actor: Profile, campaignId: string, updateId: string,
) {
  const campaign = await ownedCampaign(be, actor, campaignId);
  const update = await be.getUpdate(updateId);
  if (!update || update.campaignId !== campaignId)
    fail(404, "Update not found.");
  return { campaign, update: update! };
}

export async function editCampaignUpdate(
  token: string, actor: Profile, campaignId: string, updateId: string,
  raw: unknown,
) {
  const be = backend(token);
  await ownedUpdate(be, actor, campaignId, updateId);
  const input = parseUpdate(raw);
  const update = await be.updateUpdate(updateId, input);
  return { update, updates: await be.listUpdates(campaignId) };
}

export async function deleteCampaignUpdate(
  token: string, actor: Profile, campaignId: string, updateId: string,
) {
  const be = backend(token);
  if (actor.role === "admin") {
    // Moderation (second-Muse Loop 14 Note): admin may delete a wrong
    // update without archiving the whole campaign. Edit stays owner-only.
    const campaign = await be.getCampaignById(campaignId);
    if (!campaign) fail(404, "Campaign not found.");
    const update = await be.getUpdate(updateId);
    if (!update || update.campaignId !== campaignId)
      fail(404, "Update not found.");
  } else {
    await ownedUpdate(be, actor, campaignId, updateId);
  }
  await be.deleteUpdate(updateId);
  return { updates: await be.listUpdates(campaignId) };
}

/* --------------------- Admin users (Week 4) --------------------- */

/**
 * Admin user management. Guards (all server-side, mirrored in the UI):
 *  - only an admin can list or change users;
 *  - an admin cannot deactivate or demote THEMSELVES;
 *  - the LAST active admin can never be demoted or deactivated, so the
 *    platform can never be left without an admin;
 *  - deactivating blocks sign-in and kills existing demo sessions
 *    (Supabase: getActor signs them out on the next request);
 *  - verify/unverify toggles the "verified creator" label.
 * The same self/last-admin rules are also enforced by the
 * guard_profile_update trigger in schema.sql (defence in depth).
 */
export interface AdminUserRow extends Profile {
  campaigns: number; raised: number; contributed: number;
}

export async function adminUsers(
  token: string, actor: Profile,
  query: { search?: string; role?: string; status?: string } = {},
): Promise<{ items: AdminUserRow[]; total: number }> {
  requireAdmin(actor);
  // Loop 04: an unknown status value is a client error, never a silent
  // "deactivated only" list.
  if (query.status !== undefined &&
      !["active", "inactive", "all"].includes(query.status))
    fail(400, "Status filter must be active, inactive or all.");
  const be = backend(token);
  const [profiles, campaigns, contributions] = await Promise.all([
    be.listProfiles(), be.listAllCampaigns(), be.listAllContributions(),
  ]);
  const completed = contributions.filter((c) => c.status === "completed");
  const campaignOwner = new Map(campaigns.map((c) => [c.id, c.creatorId]));
  const rows: AdminUserRow[] = profiles.map((p) => ({
    ...p,
    campaigns: campaigns.filter((c) => c.creatorId === p.id).length,
    raised: completed
      .filter((c) => campaignOwner.get(c.campaignId) === p.id)
      .reduce((sum, c) => sum + c.amount, 0),
    contributed: completed
      .filter((c) => c.userId === p.id)
      .reduce((sum, c) => sum + c.amount, 0),
  }));
  const search = (query.search ?? "").trim().toLowerCase().slice(0, 100);
  const filtered = rows.filter((u) =>
    (!search || u.name.toLowerCase().includes(search) ||
      u.email.toLowerCase().includes(search)) &&
    (!query.role || query.role === "all" || u.role === query.role) &&
    (!query.status || query.status === "all" ||
      (query.status === "active" ? u.isActive : !u.isActive)));
  filtered.sort((a, b) =>
    (a.role === b.role ? 0 : a.role === "admin" ? -1 : 1) ||
    +new Date(a.createdAt) - +new Date(b.createdAt));
  return { items: filtered, total: rows.length };
}

async function notifyUser(
  be: Backend, userId: string, type: string, title: string, body: string,
) {
  await be.insertNotification({
    id: newId(), userId, campaignId: null, type, title, body,
    isRead: false, createdAt: nowIso(),
  });
}

export type AdminUserAction =
  | "deactivate" | "reactivate" | "promote" | "demote" | "verify" | "unverify";

export async function adminUserAction(
  token: string, actor: Profile, targetId: string, action: string,
): Promise<{ user: Profile; message: string }> {
  requireAdmin(actor);
  const be = backend(token);
  const profiles = await be.listProfiles();
  const target = profiles.find((p) => p.id === targetId);
  if (!target) fail(404, "User not found.");
  const t = target!;
  const activeAdmins = profiles.filter((p) => p.role === "admin" && p.isActive);
  const isLastActiveAdmin =
    t.role === "admin" && t.isActive && activeAdmins.length <= 1;

  const guardSelfAndLastAdmin = (verb: string) => {
    if (t.id === actor.id)
      fail(400, `You cannot ${verb} your own account. Ask another admin to do it.`);
    if (isLastActiveAdmin)
      fail(400, `This is the last active admin — promote another admin before you ${verb} this account.`);
  };

  let patch: Partial<Profile>;
  let message: string;
  let notice: [string, string, string] | null = null;
  switch (action as AdminUserAction) {
    case "deactivate":
      guardSelfAndLastAdmin("deactivate");
      if (!t.isActive) fail(400, "This account is already deactivated.");
      patch = { isActive: false };
      message = `${adminDisplayName(t.name, t.email)} has been deactivated and can no longer sign in.`;
      break;
    case "reactivate":
      if (t.isActive) fail(400, "This account is already active.");
      patch = { isActive: true };
      message = `${adminDisplayName(t.name, t.email)} has been reactivated and can sign in again.`;
      notice = ["account_reactivated", "Your account is active again",
        "An admin reactivated your Hopevia account. Welcome back!"];
      break;
    case "promote":
      if (t.role === "admin") fail(400, "This user is already an admin.");
      if (!t.isActive)
        fail(400, "Reactivate this account before promoting it to admin.");
      patch = { role: "admin" };
      message = `${adminDisplayName(t.name, t.email)} is now an admin.`;
      notice = ["role_changed", "You are now an admin",
        "An admin promoted your account. You can open the Admin pages now."];
      break;
    case "demote":
      guardSelfAndLastAdmin("demote");
      if (t.role !== "admin") fail(400, "This user is not an admin.");
      patch = { role: "user" };
      message = `${adminDisplayName(t.name, t.email)} is now a regular user.`;
      notice = ["role_changed", "Your admin role was removed",
        "An admin changed your account back to a regular user account."];
      break;
    case "verify":
      if (!t.isActive)
        fail(400, "Reactivate this account before changing its verified label.");
      if (t.isVerified) fail(400, "This creator is already verified.");
      patch = { isVerified: true, verifiedAt: nowIso() };
      message = `${adminDisplayName(t.name, t.email)} is now a verified creator.`;
      notice = ["creator_verified", "You are a verified creator ✓",
        "An admin verified your creator account. The verified label now shows on your campaigns."];
      break;
    case "unverify":
      if (!t.isActive)
        fail(400, "Reactivate this account before changing its verified label.");
      if (!t.isVerified) fail(400, "This creator is not verified.");
      patch = { isVerified: false, verifiedAt: null };
      message = `Verified label removed from ${adminDisplayName(t.name, t.email)}.`;
      notice = ["creator_unverified", "Verified label removed",
        "An admin removed the verified label from your creator account."];
      break;
    default:
      return fail(400, "Unknown action.");
  }

  const user = await be.updateProfile(t.id, patch);
  if (action === "deactivate") be.killSessions(t.id);
  // A deactivated user cannot sign in to read a notice, so only notify
  // for changes they can actually see.
  if (notice) {
    try { await notifyUser(be, t.id, notice[0], notice[1], notice[2]); }
    catch { /* notification is best-effort; the change itself succeeded */ }
  }
  return { user, message };
}

/* --------------------- Admin reports (Week 4) --------------------- */

/**
 * Reports derived from contribution records (completed only): totals by
 * category, an 8-week trend, and campaign counts by status. Nothing is
 * stored — same derived-totals rule as the rest of the app.
 */
export async function adminReports(token: string, actor: Profile) {
  requireAdmin(actor);
  const be = backend(token);
  const [campaigns, contributions, users] = await Promise.all([
    be.listAllCampaigns(), be.listAllContributions(), be.countUsers(),
  ]);
  const completed = contributions.filter((c) => c.status === "completed");
  const byId = new Map(campaigns.map((c) => [c.id, c]));

  const byCategory = CATEGORIES.map((cat) => {
    const rows = campaigns.filter((c) => c.categorySlug === cat.slug);
    const gifts = completed.filter(
      (c) => byId.get(c.campaignId)?.categorySlug === cat.slug);
    return {
      slug: cat.slug, name: cat.name,
      campaigns: rows.length,
      live: rows.filter((c) => c.status === "live").length,
      funded: rows.filter((c) => c.status === "funded").length,
      goalTotal: rows.reduce((sum, c) => sum + c.goalAmount, 0),
      raised: gifts.reduce((sum, c) => sum + c.amount, 0),
      contributions: gifts.length,
      supporters: new Set(gifts.map((c) => c.userId)).size,
    };
  }).sort((a, b) => b.raised - a.raised);

  const WEEK = 7 * 86_400_000;
  const now = Date.now();
  const byWeek = Array.from({ length: 8 }, (_, i) => {
    const start = now - (8 - i) * WEEK;
    const end = start + WEEK;
    const rows = completed.filter((c) => {
      const t = new Date(c.createdAt).getTime();
      return t >= start && t < end;
    });
    return {
      weekStart: new Date(start).toISOString(),
      label: new Date(start).toLocaleDateString("en-US",
        { month: "short", day: "numeric" }),
      amount: rows.reduce((sum, c) => sum + c.amount, 0),
      count: rows.length,
    };
  });

  const statuses = ["draft", "pending", "live", "funded", "closed",
    "rejected", "archived"] as const;
  const byStatus = statuses.map((status) => ({
    status, count: campaigns.filter((c) => c.status === status).length,
  }));

  return {
    totals: {
      users,
      campaigns: campaigns.length,
      totalRaised: completed.reduce((sum, c) => sum + c.amount, 0),
      contributions: completed.length,
      supporters: new Set(completed.map((c) => c.userId)).size,
      refunded: contributions.filter((c) => c.status === "refunded").length,
      refundedAmount: contributions
        .filter((c) => c.status === "refunded")
        .reduce((sum, c) => sum + c.amount, 0),
    },
    byCategory, byWeek, byStatus,
  };
}

/* --------------------- Settings (Week 4) --------------------- */

export async function updateProfileName(
  token: string, actor: Profile, raw: unknown,
): Promise<{ profile: Profile; message: string }> {
  const parsed = validateProfileName(raw);
  if ("errors" in parsed) fail(400, parsed.errors.join(" "));
  const { name } = (parsed as { value: { name: string } }).value;
  const profile = await backend(token).updateProfile(actor.id, { name });
  // Demo mode has no separate auth record; Supabase name lives in
  // profiles (the public label), which is what every page reads.
  return {
    profile: { ...profile, email: actor.email },
    message: "Your name has been updated.",
  };
}

/**
 * Password change. Demo mode checks the current password against the
 * demo store hash and rehashes. Supabase mode re-authenticates with the
 * current password, then calls Supabase Auth's update-user endpoint —
 * hashing/session rules stay with Supabase (bcrypt), never hand-rolled.
 */
export async function changePassword(
  token: string, actor: Profile, raw: unknown,
): Promise<{ message: string }> {
  const parsed = validatePasswordChange(raw, actor.email);
  if ("errors" in parsed) fail(400, parsed.errors.join(" "));
  const { currentPassword, newPassword } =
    (parsed as { value: { currentPassword: string; newPassword: string } }).value;
  requireConfigured();

  if (getMode() === "demo") {
    const store = getDemoStore();
    const user = store.users.find((u) => u.id === actor.id);
    if (!user) fail(404, "Account not found.");
    if (user!.passwordHash !== hashPassword(currentPassword))
      fail(400, "Current password is incorrect.");
    user!.passwordHash = hashPassword(newPassword);
    // Loop 01: other sessions are signed out; this one stays.
    for (const [sessionToken, uid] of store.sessions)
      if (uid === actor.id && sessionToken !== token)
        store.sessions.delete(sessionToken);
    return { message: "Password changed (demo mode). Other sessions were signed out. Use the new password next time you sign in." };
  }

  const check = await supabaseFetch("/auth/v1/token?grant_type=password", {
    method: "POST",
    body: JSON.stringify({ email: actor.email, password: currentPassword }),
  });
  if (!check.ok) fail(400, "Current password is incorrect.");
  const { ok, body } = await supabaseFetch("/auth/v1/user", {
    method: "PUT", body: JSON.stringify({ password: newPassword }),
  }, token);
  if (!ok) {
    const b = (body ?? {}) as Row;
    fail(400, str(b.msg) || str(b.message) ||
      "Password could not be changed. Please try again.");
  }
  // Loop 01: revoke other sessions (best-effort — the password change
  // itself already succeeded).
  try {
    await supabaseFetch("/auth/v1/logout?scope=others", { method: "POST" }, token);
  } catch { /* ignore */ }
  return { message: "Password changed. Other sessions were signed out. Use the new password next time you sign in." };
}

/* --------------------- Cron expiry (Week 4) --------------------- */

/**
 * Daily expiry job (Vercel Cron -> GET /api/cron/expire, secured with
 * CRON_SECRET). Lazy expiry already displays/blocks correctly on every
 * read; the Cron persists Live/Funded -> Closed (+ status history) even
 * for campaigns nobody opens, and flips Live -> Funded when the goal was
 * reached. Demo mode closes in the demo store. Supabase mode needs the
 * server-only SUPABASE_SERVICE_ROLE_KEY (RLS rightly stops a user token
 * from closing other people's campaigns); without it the job reports
 * clearly instead of pretending.
 */
export async function runExpiryJob(): Promise<{
  mode: Mode; closed: number; funded: number; note: string;
}> {
  if (getMode() === "unconfigured") {
    return { mode: "unconfigured", closed: 0, funded: 0, note: CONFIG_ERROR };
  }
  if (getMode() === "demo") {
    const closed = expireCampaigns(getDemoStore());
    return {
      mode: "demo", closed, funded: 0,
      note: closed
        ? `Closed ${closed} expired campaign(s) in the demo store.`
        : "No expired live/funded campaigns in the demo store.",
    };
  }
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  if (!serviceKey)
    return {
      mode: "supabase", closed: 0, funded: 0,
      note: "SUPABASE_SERVICE_ROLE_KEY is not set, so expiry stays lazy " +
        "(display + contribution blocking still correct on every read). " +
        "Add the service-role key in Vercel env vars to persist closures.",
    };
  const { url } = supabaseConfig();
  const svc = async (path: string, init: RequestInit = {}) => {
    const res = await fetch(`${url}${path}`, {
      ...init,
      headers: {
        apikey: serviceKey, "Content-Type": "application/json",
        Authorization: `Bearer ${serviceKey}`, ...(init.headers ?? {}),
      },
      cache: "no-store",
    });
    const text = await res.text();
    let body: unknown = null;
    try { body = text ? JSON.parse(text) : null; } catch { body = text; }
    if (!res.ok) fail(500, "Expiry job database request failed.");
    return body;
  };
  const nowIsoStr = nowIso();
  const open = await svc(
    "/rest/v1/campaigns?select=id,status,goal_amount,end_date,creator_id,title" +
    "&status=in.(live,funded)") as Row[];
  let closed = 0, funded = 0;
  for (const row of open) {
    const id = str(row.id);
    const expired = new Date(str(row.end_date)).getTime() < Date.now();
    let newStatus: string | null = null;
    if (expired) newStatus = "closed";
    else if (row.status === "live") {
      const gifts = await svc(
        `/rest/v1/contributions?select=amount&campaign_id=eq.${id}` +
        "&status=eq.completed") as Row[];
      const raised = gifts.reduce((sum, g) => sum + num(g.amount), 0);
      if (raised >= num(row.goal_amount)) newStatus = "funded";
    }
    if (!newStatus) continue;
    await svc(`/rest/v1/campaigns?id=eq.${id}`, {
      method: "PATCH",
      body: JSON.stringify({ status: newStatus, updated_at: nowIsoStr }),
    });
    await svc("/rest/v1/campaign_status_history", {
      method: "POST",
      body: JSON.stringify({
        campaign_id: id, contribution_id: null,
        old_status: str(row.status), new_status: newStatus,
        changed_by: null,
        reason: newStatus === "closed"
          ? "End date reached (daily Cron expiry)."
          : "Goal reached (daily Cron check).",
      }),
    });
    if (newStatus === "closed") {
      closed++;
      // Loop 10 / spec 6.1: the owner is told their campaign closed.
      // Service-role insert bypasses RLS (the create_notification RPC
      // whitelist covers the admin-close path, which uses a user token).
      try {
        const gifts = await svc(
          `/rest/v1/contributions?select=amount&campaign_id=eq.${id}` +
          "&status=eq.completed") as Row[];
        const raised = gifts.reduce((sum, g) => sum + num(g.amount), 0);
        await svc("/rest/v1/notifications", {
          method: "POST",
          body: JSON.stringify({
            user_id: str(row.creator_id), campaign_id: id,
            type: "campaign_closed", title: "Campaign closed",
            body: `“${str(row.title)}” reached its end date and is now closed. ` +
              `It raised $${raised.toLocaleString("en-US")} of its ` +
              `$${num(row.goal_amount).toLocaleString("en-US")} goal. ` +
              "Thank you to every supporter.",
          }),
        });
      } catch { /* closure persisted; notification is best-effort */ }
    } else funded++;
  }
  return {
    mode: "supabase", closed, funded,
    note: `Cron expiry done: ${closed} closed, ${funded} marked funded.`,
  };
}
