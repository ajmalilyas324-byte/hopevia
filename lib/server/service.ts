import { CATEGORIES, categoryBySlug } from "../categories";
import {
  CONFIG_ERROR, getMode, serviceRoleKey, supabaseEnv, type Mode,
} from "../config";
import { adminDisplayName } from "../display-name";
import { paymentProvider } from "../payments/demo-provider";
import { withProgress } from "../progress";
import {
  REPORT_REASONS, UPDATES_PAGE_SIZE,
  type AdminAuditEntry, type AppNotification, type Campaign,
  type CampaignHistoryEntry, type CampaignReport,
  type CampaignReportRow, type CampaignReportStatus,
  type CampaignStatusHistory, type CampaignUpdate, type Contribution,
  type ContributionWithCampaign, type Profile, type ReportReason,
} from "../types";
import {
  cleanSingleLineText, cleanVisibleText, exceedsCharLimit, safeImageUrl, slugify,
  truncateCodePoints, validateCampaignInput, validatePasswordChange,
  validateProfileName, isReservedDisplayName, normalizeDisplayName,
  validateUpdateInput,
  visibleLength, weakPasswordError, isValidEmail, normalizeEmail,
  foldSearchText,
  type CampaignInput,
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

/** Loop 161: label left behind by a deleted (anonymised) account.
 * Reserved as a display name so only the delete flow can set it. */
export const DELETED_USER_NAME = "Deleted user";
/* Loop 204: account deletion also scrubs the creator's own campaign
 * text. The archived record keeps amounts/dates/status (supporters'
 * totals never move) but the title/story/image/rejection reason and
 * every campaign update are removed, so personal text (a phone number
 * in an update) does not stay visible to admins forever. The story
 * placeholder stays over the 40-character schema minimum. */
export const DELETED_CAMPAIGN_TITLE = "Deleted campaign";
export const DELETED_CAMPAIGN_STORY =
  "This campaign was archived because the creator deleted their " +
  "account. The personal details in its story and updates were removed.";

/* Loop 129: optimistic concurrency. An edit form opened in two tabs /
   devices must not silently overwrite the newer save with its stale
   full payload. The form sends the updatedAt it loaded
   (expectedUpdatedAt); a mismatch is a 409, never a silent overwrite. */
export const CONFLICT_MESSAGE =
  "This was changed somewhere else. Reload to see the latest version before saving.";
const sameInstant = (a: string, b: string) => {
  const ta = Date.parse(a), tb = Date.parse(b);
  return Number.isFinite(ta) && Number.isFinite(tb) ? ta === tb : a === b;
};
function expectedVersion(raw: unknown): string | undefined {
  if (!raw || typeof raw !== "object" || !("expectedUpdatedAt" in raw))
    return undefined;
  const v = (raw as Record<string, unknown>).expectedUpdatedAt;
  if (typeof v !== "string" || !v || v.length > 64 ||
      !Number.isFinite(Date.parse(v)))
    fail(400, "Invalid expectedUpdatedAt.");
  return v as string;
}
function assertFresh(current: string, expected: string | undefined) {
  if (expected !== undefined && !sameInstant(current, expected))
    fail(409, CONFLICT_MESSAGE);
}

/* --------------------------- Rate limits --------------------------- */
/**
 * In-memory throttles (per server instance; Supabase Auth also limits
 * live sign-ins, and a future multi-instance deploy can move these to
 * the database/edge). Loop 01: login brute-force. Loop 05: $1-spam
 * contributions flooding the creator inbox.
 */
const rateRef = globalThis as unknown as {
  __hopeviaLoginFailures?: Map<string, number[]>;
  __hopeviaLoginEmailFailures?: Map<string, number[]>;
  __hopeviaContributionTimes?: Map<string, number[]>;
  __hopeviaRecoveryTimes?: Map<string, number[]>;
  __hopeviaContactTimes?: Map<string, number[]>;
  __hopeviaSignupTimes?: Map<string, number[]>;
  __hopeviaCampaignSubmitTimes?: Map<string, number[]>;
  __hopeviaCampaignDraftTimes?: Map<string, number[]>;
  __hopeviaUpdateTimes?: Map<string, number[]>;
  __hopeviaSettingsTimes?: Map<string, number[]>;
  __hopeviaCredentialFailures?: Map<string, number[]>;
};
const loginFailures = rateRef.__hopeviaLoginFailures ??= new Map();
const loginEmailFailures = rateRef.__hopeviaLoginEmailFailures ??= new Map();
const contributionTimes = rateRef.__hopeviaContributionTimes ??= new Map();
const recoveryTimes = rateRef.__hopeviaRecoveryTimes ??= new Map();
const contactTimes = rateRef.__hopeviaContactTimes ??= new Map();
const signupTimes = rateRef.__hopeviaSignupTimes ??= new Map();
const campaignSubmitTimes = rateRef.__hopeviaCampaignSubmitTimes ??= new Map();
const campaignDraftTimes = rateRef.__hopeviaCampaignDraftTimes ??= new Map();
const updateTimes = rateRef.__hopeviaUpdateTimes ??= new Map();
const settingsTimes = rateRef.__hopeviaSettingsTimes ??= new Map();
// Loop 214: wrong current-password guesses on the email/password
// change forms — separate from settingsTimes so ordinary settings
// saves never eat into (or get blocked by) this guard.
const credentialFailures =
  rateRef.__hopeviaCredentialFailures ??= new Map();
const LOGIN_MAX_FAILURES = 10;
const LOGIN_EMAIL_MAX_FAILURES = 30; // Loop 171: distributed guessing cap
const LOGIN_WINDOW_MS = 15 * 60_000;
const CONTRIBUTE_MAX_PER_HOUR = 30;
const RECOVERY_MAX_PER_HOUR = 5;
const CONTACT_MAX_PER_HOUR = 5; // Loop 162: public contact form spam guard
// Loop 171: write-flood guards on the paths that had none — one user
// could fill the admin review queue (25 submits), a campaign page
// (25 updates) or mint accounts (25 signups) in seconds.
const SIGNUP_MAX_PER_HOUR = 10; // per IP
const CAMPAIGN_SUBMIT_MAX_PER_HOUR = 5; // per user, into the review queue
const CAMPAIGN_DRAFT_MAX_PER_HOUR = 20; // per user, drafts stay generous
const UPDATE_MAX_PER_HOUR = 10; // per campaign
const SETTINGS_MAX_PER_HOUR = 30; // per user, lightest write path
const CREDENTIAL_MAX_FAILURES = 10; // Loop 214, same shape as login
const CREDENTIAL_WINDOW_MS = 15 * 60_000;

function recentHits(map: Map<string, number[]>, key: string, windowMs: number) {
  const cutoff = Date.now() - windowMs;
  const hits = (map.get(key) ?? []).filter((t) => t > cutoff);
  if (hits.length) map.set(key, hits); else map.delete(key);
  return hits;
}

/** Check + record one hit; 429 with a plain message past the cap. */
function rateLimit(
  map: Map<string, number[]>, key: string, max: number, message: string,
) {
  const hits = recentHits(map, key, 3_600_000);
  if (hits.length >= max) fail(429, message);
  hits.push(Date.now());
  map.set(key, hits);
}

/** Loop 214: a stolen session must not get unlimited guesses at the
 * current password on the email/password change forms — 10 wrong
 * tries in 15 minutes locks both forms (even for the right
 * password, like the login throttle) until the window passes.
 * Success clears the counter. */
function guardCredentialAttempts(actorId: string) {
  if (recentHits(credentialFailures, actorId, CREDENTIAL_WINDOW_MS)
        .length >= CREDENTIAL_MAX_FAILURES)
    fail(429, "Too many incorrect current-password attempts. " +
      "Please wait 15 minutes and try again.");
}
function recordCredentialFailure(actorId: string) {
  const hits = recentHits(
    credentialFailures, actorId, CREDENTIAL_WINDOW_MS);
  hits.push(Date.now());
  credentialFailures.set(actorId, hits);
}

/* ------------------------------ Auth ------------------------------ */

export interface AuthResult {
  profile: Profile | null; token: string | null;
  /** Loop 188: Supabase refresh token (live only; demo sessions are
   * server-side and need none). Stored in its own httpOnly cookie. */
  refreshToken: string | null; message: string;
}

function supabaseConfig() {
  return supabaseEnv();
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

export async function signup(
  name: string, email: string, password: string, redirectTo = "",
  ip = "unknown",
): Promise<AuthResult> {
  requireConfigured();
  // Loop 171: account-minting flood guard (Supabase Auth limits live
  // signups too, but the demo path and the app layer need their own).
  rateLimit(signupTimes, ip, SIGNUP_MAX_PER_HOUR,
    "Too many accounts created from this connection in the last hour. " +
    "Please wait a little and try again.");
  if (getMode() === "demo") {
    const store = getDemoStore();
    if (store.users.some((u) => normalizeEmail(u.email) === email))
      fail(409, "An account with this email already exists. Please sign in.");
    const user = {
      id: newId(), name, email, role: "user" as const, isVerified: false,
      verifiedAt: null, isActive: true, createdAt: nowIso(),
      passwordHash: hashPassword(password),
    };
    store.users.push(user);
    const token = newId();
    store.sessions.set(token, user.id);
    return { profile: publicProfile(user), token, refreshToken: null, message: "Account created (demo mode)." };
  }
  // Loop 160 Note: confirmation link lands back on /login, not the
  // site root with tokens the app would ignore.
  const signupPath = redirectTo
    ? `/auth/v1/signup?redirect_to=${encodeURIComponent(redirectTo)}`
    : "/auth/v1/signup";
  const { ok, body } = await supabaseFetch(signupPath, {
    method: "POST", body: JSON.stringify({ email, password, data: { name } }),
  });
  const b = (body ?? {}) as Row;
  if (!ok) fail(400, str(b.msg) || str(b.message) || "Sign up failed. Please try again.");
  const token = str(b.access_token) || null;
  if (!token)
    return { profile: null, token: null, refreshToken: null,
      message: "Account created. Please confirm your email, then sign in." };
  const user = (b.user ?? {}) as Row;
  const profile = await supabaseProfile(str(user.id), email, token);
  return { profile, token, refreshToken: str(b.refresh_token) || null, message: "Account created." };
}

export async function login(
  email: string, password: string, ip = "unknown",
): Promise<AuthResult> {
  requireConfigured();
  // Throttle BEFORE either backend: 10 failures / 15 min per email+IP,
  // plus (Loop 171) a higher 30 / 15 min cap on the email alone, so
  // guessing spread across many IPs still stops. Success clears both.
  const throttleKey = `${email}|${ip}`;
  if (recentHits(loginFailures, throttleKey, LOGIN_WINDOW_MS).length
        >= LOGIN_MAX_FAILURES ||
      recentHits(loginEmailFailures, email, LOGIN_WINDOW_MS).length
        >= LOGIN_EMAIL_MAX_FAILURES)
    fail(429, "Too many failed sign-in attempts. Please wait 15 minutes and try again.");
  const recordFailure = () => {
    const hits = recentHits(loginFailures, throttleKey, LOGIN_WINDOW_MS);
    hits.push(Date.now());
    loginFailures.set(throttleKey, hits);
    const emailHits = recentHits(loginEmailFailures, email, LOGIN_WINDOW_MS);
    emailHits.push(Date.now());
    loginEmailFailures.set(email, emailHits);
  };
  const clearFailures = () => {
    loginFailures.delete(throttleKey);
    loginEmailFailures.delete(email);
  };
  if (getMode() === "demo") {
    const store = getDemoStore();
    const user = store.users.find((u) => normalizeEmail(u.email) === email);
    if (!user || user.passwordHash !== hashPassword(password)) {
      recordFailure();
      fail(401, "Email or password is incorrect.");
    }
    if (!user!.isActive)
      fail(403, "This account has been deactivated. Please contact the Hopevia admin via the Contact page (/contact).");
    clearFailures(); // success clears both counters
    const token = newId();
    store.sessions.set(token, user!.id);
    return { profile: publicProfile(user!), token, refreshToken: null, message: "Signed in (demo mode)." };
  }
  const { ok, body } = await supabaseFetch("/auth/v1/token?grant_type=password", {
    method: "POST", body: JSON.stringify({ email, password }),
  });
  const b = (body ?? {}) as Row;
  if (!ok) { recordFailure(); fail(401, "Email or password is incorrect."); }
  clearFailures(); // success clears both counters
  const token = str(b.access_token);
  const user = (b.user ?? {}) as Row;
  const profile = await supabaseProfile(str(user.id), email, token);
  if (!profile.isActive) {
    await supabaseFetch("/auth/v1/logout", { method: "POST" }, token);
    fail(403, "This account has been deactivated. Please contact the Hopevia admin via the Contact page (/contact).");
  }
  return { profile, token, refreshToken: str(b.refresh_token) || null, message: "Signed in." };
}

export async function logout(token: string | null): Promise<void> {
  if (!token || getMode() === "unconfigured") return;
  if (getMode() === "demo") getDemoStore().sessions.delete(token);
  else await supabaseFetch("/auth/v1/logout", { method: "POST" }, token);
}

/* --------------------- Account recovery (Loop 160) ---------------------
 * There was NO way back in: no forgot-password link/route, no resend
 * confirmation, no email change — a forgotten password (the admin's
 * included) locked the account forever, and duplicate signup just
 * said "Please sign in". Recovery now goes through Supabase Auth
 * email links; answers are always the same generic sentence so the
 * endpoint never reveals whether an account exists. Demo mode sends
 * no email and says so plainly. */
export const RECOVERY_GENERIC =
  "If an account exists for that email, a password reset link has been sent. " +
  "Check your inbox (and spam folder). The link expires, so use it soon.";
export const RESEND_GENERIC =
  "If that email still needs confirmation, a new confirmation link has been sent. " +
  "Check your inbox (and spam folder).";
const DEMO_RECOVERY_NOTE =
  " Demo mode: no email is sent — seeded demo accounts use the passwords " +
  "shown on the sign-in page, and a demo account you created cannot be " +
  "reset (create a new one; demo data resets on server restart).";

function recoveryEmail(raw: unknown): string {
  const r = (raw ?? {}) as Record<string, unknown>;
  const email = typeof r.email === "string" ? normalizeEmail(r.email) : "";
  // Same loose shape as login, so an old account is never locked out
  // by a stricter rule; a malformed address is a plain 400, which
  // reveals nothing about which accounts exist.
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    fail(400, "Please enter a valid email address.");
  return email;
}

/** True when this email+IP may trigger another recovery email. Beyond
 * the cap the caller still answers generically — silently not sending
 * stops inbox bombing without becoming an account-existence oracle. */
function recoveryAllowed(kind: string, email: string, ip: string): boolean {
  const key = `${kind}|${email}|${ip}`;
  const hits = recentHits(recoveryTimes, key, 60 * 60_000);
  if (hits.length >= RECOVERY_MAX_PER_HOUR) return false;
  hits.push(Date.now());
  recoveryTimes.set(key, hits);
  return true;
}

export async function requestPasswordReset(
  raw: unknown, ip = "unknown", redirectTo = "",
): Promise<{ message: string }> {
  requireConfigured();
  const email = recoveryEmail(raw);
  if (getMode() === "demo")
    return { message: RECOVERY_GENERIC + DEMO_RECOVERY_NOTE };
  if (recoveryAllowed("recover", email, ip)) {
    try {
      const path = redirectTo
        ? `/auth/v1/recover?redirect_to=${encodeURIComponent(redirectTo)}`
        : "/auth/v1/recover";
      await supabaseFetch(path, {
        method: "POST", body: JSON.stringify({ email }),
      });
    } catch { /* generic answer either way */ }
  }
  return { message: RECOVERY_GENERIC };
}

export async function resendConfirmation(
  raw: unknown, ip = "unknown", redirectTo = "",
): Promise<{ message: string }> {
  requireConfigured();
  const email = recoveryEmail(raw);
  if (getMode() === "demo")
    return { message: RESEND_GENERIC + DEMO_RECOVERY_NOTE };
  if (recoveryAllowed("resend", email, ip)) {
    try {
      const path = redirectTo
        ? `/auth/v1/resend?redirect_to=${encodeURIComponent(redirectTo)}`
        : "/auth/v1/resend";
      await supabaseFetch(path, {
        method: "POST", body: JSON.stringify({ type: "signup", email }),
      });
    } catch { /* generic answer either way */ }
  }
  return { message: RESEND_GENERIC };
}

/**
 * Loop 205 Minor 1: is this access token from a recovery/magic-link
 * verification, rather than an ordinary password login? Supabase
 * (GoTrue) stamps the JWT `amr` claim with how the session was
 * established: a password sign-in carries method "password", while a
 * session minted by verifying an emailed one-time link (recovery /
 * magic link) carries method "otp" (some versions label it
 * "recovery"). Entries are { method, timestamp } objects; older
 * tokens may use plain strings — both shapes are handled.
 *
 * This is only ever called AFTER Supabase itself has validated the
 * token (GET /auth/v1/user), so decoding the payload here is not
 * trusting an unverified token — it only distinguishes *which kind*
 * of already-valid session it is. Without this gate, any live
 * session token could reset the password with no current-password
 * check, turning a stolen session into permanent takeover (Settings
 * password change rightly requires the current password).
 *
 * Residual risk: the exact amr labelling is Supabase-version
 * dependent and demo mode has no real recovery tokens, so this needs
 * one live proof after deploy (request a real reset email, open the
 * link, set a new password). If Supabase ever stops stamping amr on
 * recovery sessions, resets fail closed with the generic message
 * below rather than opening up — visible immediately, not silent.
 */
function isRecoveryToken(accessToken: string): boolean {
  try {
    const payload = accessToken.split(".")[1] ?? "";
    const claims = JSON.parse(
      Buffer.from(payload, "base64url").toString("utf8")) as Row;
    const amr = Array.isArray(claims.amr) ? claims.amr : [];
    const methods = amr.map((entry) =>
      typeof entry === "string" ? entry
      : str((entry as Row | null)?.method)).filter(Boolean);
    return (methods.includes("otp") || methods.includes("recovery"))
      && !methods.includes("password");
  } catch {
    return false;
  }
}

/** Set a new password from the emailed recovery link's access token.
 * The token is verified against Supabase Auth (never trusted as-is)
 * AND must be a recovery session, not an ordinary login session
 * (Loop 205 Minor 1 — see isRecoveryToken). The new password passes
 * the same strength rules as signup, and all sessions — the recovery
 * token included — are revoked afterwards. */
export async function resetPassword(raw: unknown): Promise<{ message: string }> {
  requireConfigured();
  const r = (raw ?? {}) as Record<string, unknown>;
  const accessToken = typeof r.accessToken === "string" ? r.accessToken : "";
  const password = typeof r.password === "string" ? r.password : "";
  const confirm = typeof r.confirmPassword === "string" ? r.confirmPassword : "";
  if (password.length < 8)
    fail(400, "New password must be at least 8 characters.");
  if (password.length > 72)
    fail(400, "New password is too long (max 72 characters).");
  // Loop 205 Note 1: confirmation is required server-side too, not
  // only in the UI — a mistyped password must never be set silently.
  if (!confirm)
    fail(400, "Please confirm the new password.");
  if (confirm !== password)
    fail(400, "New password and confirmation do not match.");
  if (getMode() === "demo")
    fail(400, "Password reset links do not work in demo mode." + DEMO_RECOVERY_NOTE);
  if (!accessToken || accessToken.length > 4096)
    fail(400, "This reset link is invalid or has expired. Please request a new one.");
  const who = await supabaseFetch("/auth/v1/user", { method: "GET" }, accessToken);
  if (!who.ok || !isRecoveryToken(accessToken))
    fail(400, "This reset link is invalid or has expired. Please request a new one.");
  const email = str(((who.body ?? {}) as Row).email);
  const weak = weakPasswordError(password, email);
  if (weak) fail(400, weak);
  const { ok, body } = await supabaseFetch("/auth/v1/user", {
    method: "PUT", body: JSON.stringify({ password }),
  }, accessToken);
  if (!ok) {
    const b = (body ?? {}) as Row;
    fail(400, str(b.msg) || str(b.message) ||
      "This reset link is invalid or has expired. Please request a new one.");
  }
  // Revoke every session (recovery token included) so a leaked link
  // cannot be reused; the user signs in fresh with the new password.
  try {
    await supabaseFetch("/auth/v1/logout?scope=global", { method: "POST" }, accessToken);
  } catch { /* password already changed */ }
  return { message: "Password reset. Please sign in with your new password." };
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
      fail(403, "This account has been deactivated and has been signed out. Please contact the Hopevia admin via the Contact page (/contact).");
    }
    return publicProfile(user);
  }
  const { ok, body } = await supabaseFetch("/auth/v1/user", { method: "GET" }, token);
  if (!ok) return null;
  const user = (body ?? {}) as Row;
  const profile = await supabaseProfile(str(user.id), str(user.email), token);
  if (!profile.isActive) {
    await supabaseFetch("/auth/v1/logout", { method: "POST" }, token);
    fail(403, "This account has been deactivated and has been signed out. Please contact the Hopevia admin via the Contact page (/contact).");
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
  updateCampaign(id: string, patch: Partial<Campaign>, expectedUpdatedAt?: string,
    expectedStatus?: Campaign["status"]): Promise<Campaign>;
  deleteCampaign(id: string): Promise<void>;
  insertHistory(h: CampaignStatusHistory): Promise<void>;
  listHistory(campaignId: string): Promise<CampaignStatusHistory[]>;
  insertNotification(n: AppNotification): Promise<void>;
  /** Distinct user ids with a completed contribution (Loop 140).
   * Server-side only — ids are never sent to the browser. */
  listSupporterIds(campaignId: string): Promise<string[]>;
  /** Loop 140 update-spam guard. Supabase returns false here: RLS
   * hides other users' notifications, so the create_notification
   * RPC enforces the 24h rule itself (security definer). */
  recentNotificationExists(
    userId: string, campaignId: string, type: string, sinceIso: string,
  ): Promise<boolean>;
  listNotifications(userId: string, limit: number, offset: number): Promise<AppNotification[]>;
  countUnread(userId: string): Promise<number>;
  /** Returns false when the id is not one of the user's notifications. */
  markNotificationsRead(userId: string, id?: string): Promise<boolean>;
  /** Loop 161: account deletion removes the user's notifications. */
  deleteNotifications(userId: string): Promise<void>;
  findContributionByIdempotencyKey(userId: string, key: string): Promise<Contribution | null>;
  findCampaignByIdempotencyKey(creatorId: string, key: string): Promise<Campaign | null>;
  /** False only when the profile exists and is deactivated. */
  isUserActive(userId: string): Promise<boolean>;
  listContributions(campaignId: string): Promise<Contribution[]>;
  listContributionsByUser(userId: string): Promise<Contribution[]>;
  insertContribution(c: Contribution, intentId: string): Promise<void>;
  listUpdates(campaignId: string, limit: number, offset: number): Promise<CampaignUpdate[]>;
  getUpdate(id: string): Promise<CampaignUpdate | null>;
  insertUpdate(u: CampaignUpdate): Promise<CampaignUpdate>;
  updateUpdate(id: string, patch: { title: string; body: string }, expectedVersion?: string): Promise<CampaignUpdate>;
  deleteUpdate(id: string): Promise<void>;
  listAdminIds(): Promise<string[]>;
  countUsers(): Promise<number>;
  expire(): void;
  /* Week 4: admin users/reports, settings, cron */
  listProfiles(): Promise<Profile[]>;
  updateProfile(id: string, patch: Partial<Profile>): Promise<Profile>;
  listAllContributions(): Promise<Contribution[]>;
  killSessions(userId: string): void;
  /* Loop 162: campaign reports + contact messages. Loop 203: only an
   * OPEN report blocks a new one — after dismiss/resolve the same
   * user may report fresh abuse. */
  findOpenCampaignReport(reporterId: string, campaignId: string): Promise<CampaignReport | null>;
  /** Loop 204: reports this user filed (data export). */
  listReportsByReporter(reporterId: string): Promise<CampaignReport[]>;
  insertCampaignReport(r: CampaignReport): Promise<CampaignReport>;
  listCampaignReports(): Promise<CampaignReportRow[]>;
  updateCampaignReport(
    id: string, status: CampaignReportStatus, reviewedBy: string,
  ): Promise<CampaignReport | null>;
  /** Deliver a contact message to every active admin's notifications.
   * Loop 203: guest senders are labelled "(guest, unverified)". */
  sendContactMessage(name: string, email: string, message: string,
    isGuest: boolean): Promise<void>;
  /* Loop 163: contribution refund */
  getContributionById(id: string): Promise<Contribution | null>;
  /** Atomic completed -> refunded; false when it was not completed. */
  markContributionRefunded(id: string): Promise<boolean>;
  /* Loop 191: supporter-message moderation */
  /** Clear only the public message; false when there was none. */
  clearContributionMessage(id: string): Promise<boolean>;
  /* Loop 166: admin audit trail (user actions; branding writes its
   * own row in lib/server/branding.ts). */
  insertAuditLog(entry: AdminAuditEntry): Promise<void>;
  listAuditLog(limit: number, offset?: number, action?: string, q?: string): Promise<AdminAuditEntry[]>;
  /** Loop 166 Note: roles for history labelling (id -> role).
   * Server-side only — the ids themselves never reach the browser. */
  listRoles(ids: string[]): Promise<Map<string, string>>;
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
  async insertCampaign(c: Campaign) {
    if (c.idempotencyKey && this.store.campaigns.some(
      (x) => x.creatorId === c.creatorId &&
        x.idempotencyKey === c.idempotencyKey))
      fail(409, "duplicate idempotency key");
    if (this.store.campaigns.some((x) => x.slug === c.slug))
      fail(409, "duplicate slug");
    this.store.campaigns.push(c); return c;
  }
  async updateCampaign(id: string, patch: Partial<Campaign>, expectedUpdatedAt?: string,
      expectedStatus?: Campaign["status"]) {
    const c = this.store.campaigns.find((x) => x.id === id);
    if (!c) fail(404, "Campaign not found.");
    assertFresh(c!.updatedAt, expectedUpdatedAt); // Loop 129
    // Loop 172: conditional status transition — the status read at
    // decision time must still hold at write time, or a parallel
    // admin decision has already won and this one must not land.
    if (expectedStatus && c!.status !== expectedStatus)
      fail(400, alreadyDecidedMessage(c!.status));
    Object.assign(c!, patch, { updatedAt: nowIso() });
    return c!;
  }
  async deleteCampaign(id: string) {
    this.store.campaigns = this.store.campaigns.filter((c) => c.id !== id);
    this.store.history = this.store.history.filter((h) => h.campaignId !== id);
    this.store.contributions = this.store.contributions.filter((c) => c.campaignId !== id);
    this.store.updates = this.store.updates.filter((u) => u.campaignId !== id);
    this.store.campaignReports =
      this.store.campaignReports.filter((r) => r.campaignId !== id);
  }
  async insertHistory(h: CampaignStatusHistory) { this.store.history.push(h); }
  async listHistory(campaignId: string) {
    return this.store.history.filter((h) => h.campaignId === campaignId)
      .sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt));
  }
  async insertNotification(n: AppNotification) { this.store.notifications.push(n); }
  async listSupporterIds(campaignId: string) {
    return [...new Set(this.store.contributions
      .filter((c) => c.campaignId === campaignId && c.status === "completed")
      .map((c) => c.userId))];
  }
  async recentNotificationExists(
    userId: string, campaignId: string, type: string, sinceIso: string,
  ) {
    return this.store.notifications.some((n) =>
      n.userId === userId && n.campaignId === campaignId && n.type === type &&
      n.createdAt > sinceIso);
  }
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
  async deleteNotifications(userId: string) {
    this.store.notifications =
      this.store.notifications.filter((n) => n.userId !== userId);
  }
  async findContributionByIdempotencyKey(userId: string, key: string) {
    return this.store.contributions.find(
      (c) => c.userId === userId && c.idempotencyKey === key) ?? null;
  }
  async findCampaignByIdempotencyKey(creatorId: string, key: string) {
    this.expire();
    return this.store.campaigns.find(
      (c) => c.creatorId === creatorId && c.idempotencyKey === key) ?? null;
  }
  async isUserActive(userId: string) {
    const user = this.store.users.find((u) => u.id === userId);
    return user ? user.isActive : true; // seed creators are not accounts
  }
  async listContributions(campaignId: string) {
    return this.store.contributions.filter((c) => c.campaignId === campaignId);
  }
  async insertContribution(c: Contribution, intentId: string) {
    // Loop 163: keep the provider intent id so a refund goes through
    // the same provider (internal only, stripped from responses).
    this.store.contributions.push({ ...c, providerIntentId: intentId });
  }
  async listContributionsByUser(userId: string) {
    return this.store.contributions.filter((c) => c.userId === userId)
      .sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt));
  }
  async listUpdates(campaignId: string, limit: number, offset: number) {
    return this.store.updates.filter((u) => u.campaignId === campaignId)
      .sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt))
      .slice(offset, offset + limit);
  }
  async getUpdate(id: string) {
    return this.store.updates.find((u) => u.id === id) ?? null;
  }
  async insertUpdate(u: CampaignUpdate) { this.store.updates.push(u); return u; }
  async updateUpdate(id: string, patch: { title: string; body: string }, expectedVersion?: string) {
    const u = this.store.updates.find((x) => x.id === id);
    if (!u) fail(404, "Update not found.");
    assertFresh(u!.updatedAt ?? u!.createdAt, expectedVersion); // Loop 129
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
    const oldName = user!.name;
    Object.assign(user!, patch);
    // Loop 138: renaming updates past non-anonymous contributions that
    // used the old profile name (privacy); a different name typed for
    // one contribution stays as typed. Supabase: sync trigger in schema.
    if (patch.name !== undefined && patch.name !== oldName)
      for (const c of this.store.contributions)
        if (c.userId === id && !c.isAnonymous && c.supporterName === oldName)
          c.supporterName = patch.name;
    // Loop 161: account deletion scrubs EVERY contribution label and
    // message the user left (custom names too) — amounts stay, so
    // other people's campaign totals never move. Supabase: the
    // sync_supporter_name trigger does the same on the name change.
    if (patch.name === DELETED_USER_NAME)
      for (const c of this.store.contributions)
        if (c.userId === id) {
          c.supporterName = DELETED_USER_NAME;
          c.message = null;
        }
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
  /* Loop 162: campaign reports + contact */
  async findOpenCampaignReport(reporterId: string, campaignId: string) {
    return this.store.campaignReports.find(
      (r) => r.reporterId === reporterId && r.campaignId === campaignId
        && r.status === "open") ?? null;
  }
  async listReportsByReporter(reporterId: string) {
    return this.store.campaignReports
      .filter((r) => r.reporterId === reporterId)
      .sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt));
  }
  async insertCampaignReport(r: CampaignReport) {
    if (await this.findOpenCampaignReport(r.reporterId, r.campaignId))
      fail(409, "duplicate campaign report");
    this.store.campaignReports.push(r);
    return r;
  }
  async listCampaignReports(): Promise<CampaignReportRow[]> {
    return [...this.store.campaignReports]
      .sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt))
      .slice(0, 200)
      .map((r) => {
        const campaign = this.store.campaigns.find((c) => c.id === r.campaignId);
        const reporter = this.store.users.find((u) => u.id === r.reporterId);
        return {
          ...r,
          campaignTitle: campaign?.title ?? "Campaign removed",
          campaignSlug: campaign?.slug ?? "",
          campaignStatus: campaign?.status ?? "archived",
          // Display name only — never the email prefix.
          reporterName: reporter?.name?.trim() || "Hopevia member",
        };
      });
  }
  async updateCampaignReport(
    id: string, status: CampaignReportStatus, reviewedBy: string,
  ) {
    const report = this.store.campaignReports.find((r) => r.id === id);
    // Loop 203 Note: a closed report is final — only an open report
    // can be dismissed/resolved (no dismiss<->resolve flipping).
    if (!report || report.status !== "open") return null;
    report.status = status;
    report.reviewedBy = reviewedBy;
    report.reviewedAt = nowIso();
    return report;
  }
  async sendContactMessage(name: string, email: string, message: string,
    isGuest: boolean) {
    for (const adminId of await this.listAdminIds())
      this.store.notifications.push({
        id: newId(), userId: adminId, campaignId: null,
        type: "contact_message", title: "Contact message",
        body: truncateCodePoints(
          `From ${name}${isGuest ? " (guest, unverified)" : ""} (${email}): ${message}`, 1900),
        isRead: false, createdAt: nowIso(),
      });
  }
  /* Loop 163: refund */
  async getContributionById(id: string) {
    return this.store.contributions.find((c) => c.id === id) ?? null;
  }
  async markContributionRefunded(id: string) {
    const c = this.store.contributions.find((x) => x.id === id);
    if (!c || c.status !== "completed") return false;
    c.status = "refunded";
    return true;
  }
  async clearContributionMessage(id: string) {
    const c = this.store.contributions.find((x) => x.id === id);
    if (!c || !c.message) return false;
    c.message = null;
    return true;
  }
  /* Loop 166: admin audit trail */
  async insertAuditLog(entry: AdminAuditEntry) {
    this.store.adminAuditLog.push(entry);
  }
  async listAuditLog(limit: number, offset = 0, action = "", q = "") {
    const needle = q.trim().toLowerCase();
    return [...this.store.adminAuditLog]
      .filter((e) => (!action || e.action === action) &&
        (!needle || `${e.actorLabel} ${e.targetLabel} ${e.detail}`
          .toLowerCase().includes(needle)))
      .sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt))
      .slice(offset, offset + limit);
  }
  async listRoles(ids: string[]) {
    const wanted = new Set(ids);
    return new Map(this.store.users
      .filter((u) => wanted.has(u.id)).map((u) => [u.id, u.role]));
  }
}

// Explicit columns (Loop 132): idempotency_key is never selected for
// normal reads, so it cannot leak in a public/owner response.
const CAMPAIGN_SELECT =
  "select=id,slug,creator_id,category_id,title,story,image_url," +
  "goal_amount,currency,status,rejection_reason,end_date,created_at," +
  "updated_at,content_edited_at,categories(name,slug)," +
  "profiles!campaigns_creator_id_fkey(name,is_verified)";
function mapCampaignRow(r: Row): Campaign {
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

class SupabaseBackend implements Backend {
  constructor(private token: string) {}
  expire() { /* lazy display expiry in withProgress; daily Cron persists it (Week 4) */ }
  private async rest(path: string, init: RequestInit = {}): Promise<unknown> {
    // Empty token = guest (Loop 162 contact form): fall back to the
    // anon key so RLS/RPC grants for anon apply.
    const { ok, status, body } = await supabaseFetch(
      `/rest/v1/${path}`, init, this.token || undefined);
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
        end_date: c.endDate, idempotency_key: c.idempotencyKey ?? null,
      }),
    }) as Row[];
    return { ...c, id: str(rows[0].id), createdAt: str(rows[0].created_at),
      updatedAt: str(rows[0].updated_at) };
  }
  async updateCampaign(id: string, patch: Partial<Campaign>, expectedUpdatedAt?: string,
      expectedStatus?: Campaign["status"]): Promise<Campaign> {
    const body: Row = { updated_at: nowIso() };
    if (patch.title !== undefined) body.title = patch.title;
    if (patch.story !== undefined) body.story = patch.story;
    if (patch.imageUrl !== undefined) body.image_url = patch.imageUrl;
    if (patch.goalAmount !== undefined) body.goal_amount = patch.goalAmount;
    if (patch.endDate !== undefined) body.end_date = patch.endDate;
    if (patch.status !== undefined) body.status = patch.status;
    if (patch.rejectionReason !== undefined) body.rejection_reason = patch.rejectionReason;
    // Loop 164: "edited after launch" marker (guard trigger also
    // stamps it server-side on a live/funded/closed content change).
    if (patch.contentEditedAt !== undefined)
      body.content_edited_at = patch.contentEditedAt;
    if (patch.categorySlug !== undefined)
      body.category_id = await this.categoryId(patch.categorySlug);
    // Loop 129: the updated_at condition makes the check atomic — a
    // save from another tab/device between our read and this write
    // matches zero rows instead of being silently overwritten.
    // Loop 172: expectedStatus makes an admin decision conditional
    // in the database itself (PATCH ...&status=eq.pending) — two
    // parallel approve/reject requests can no longer both land;
    // the loser matches zero rows and gets a 400 below, and no
    // history/notification is written for it.
    const guard =
      (expectedUpdatedAt
        ? `&updated_at=eq.${encodeURIComponent(expectedUpdatedAt)}` : "") +
      (expectedStatus ? `&status=eq.${expectedStatus}` : "");
    const rows = await this.rest(
      `campaigns?id=eq.${encodeURIComponent(id)}${guard}`, {
      method: "PATCH", headers: { Prefer: "return=representation" },
      body: JSON.stringify(body),
    }) as Row[];
    if (!rows.length) {
      const current = (expectedUpdatedAt || expectedStatus)
        ? await this.getCampaignById(id) : null;
      if (expectedStatus && current && current.status !== expectedStatus)
        fail(400, alreadyDecidedMessage(current.status));
      if (expectedUpdatedAt && current)
        fail(409, CONFLICT_MESSAGE);
      fail(403, "You do not have permission to change this campaign.");
    }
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
  async listSupporterIds(campaignId: string): Promise<string[]> {
    // The contributions TABLE (not the public view, which masks
    // anonymous givers): RLS lets the campaign creator and admins
    // read it, which is exactly who triggers supporter notices
    // (update post / archive / admin close). Ids stay server-side.
    const rows = await this.rest(
      `contributions?select=user_id&campaign_id=eq.${encodeURIComponent(campaignId)}` +
      "&status=eq.completed") as Row[];
    return [...new Set(rows.map((r) => str(r.user_id)).filter(Boolean))];
  }
  async recentNotificationExists(): Promise<boolean> {
    return false; // the RPC enforces the 24h campaign_update guard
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
  async deleteNotifications(userId: string) {
    // RLS "notifications own/admin delete" (schema.sql, Loop 161).
    await this.rest(`notifications?user_id=eq.${encodeURIComponent(userId)}`,
      { method: "DELETE" });
  }
  async findContributionByIdempotencyKey(
    userId: string, key: string,
  ): Promise<Contribution | null> {
    const rows = await this.rest(
      `contributions?select=*&user_id=eq.${userId}` +
      `&idempotency_key=eq.${encodeURIComponent(key)}`) as Row[];
    return rows[0] ? this.mapContribution(rows[0]) : null;
  }
  async findCampaignByIdempotencyKey(
    creatorId: string, key: string,
  ): Promise<Campaign | null> {
    // Scoped to the creator: another user's key can never match.
    return (await this.campaigns(
      `creator_id=eq.${encodeURIComponent(creatorId)}` +
      `&idempotency_key=eq.${encodeURIComponent(key)}`))[0] ?? null;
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
      providerIntentId: typeof r.provider_intent_id === "string"
        ? r.provider_intent_id : null,
    };
  }
  async listContributions(campaignId: string): Promise<Contribution[]> {
    // Public totals/supporters come from the public_contributions VIEW
    // (completed only; anonymous user_id masked — Loop 07). The table
    // itself is own/admin/campaign-creator read only, so a contributor
    // could not otherwise see the campaign's raised total.
    const rows = await this.rest(
      `public_contributions?select=*&campaign_id=eq.${campaignId}&order=created_at.desc`) as Row[];
    const fromView = rows.map((r) => ({
      ...this.mapContribution(r),
      // Distinct-supporter counting without exposing who anonymous givers are.
      userId: str(r.user_id) || str(r.supporter_key),
    }));
    // Loop 141: the public view now excludes non-public campaigns
    // (archived etc.), so a creator/admin would see $0 on their own
    // archived campaign. Merge in table rows this caller may read
    // under RLS (creator/admin/own) that the view no longer returns;
    // view rows win on duplicates so anonymous masking is kept.
    const tableRows = await this.rest(
      `contributions?select=*&campaign_id=eq.${campaignId}&order=created_at.desc`) as Row[];
    const seen = new Set(fromView.map((c) => c.id));
    const extra = tableRows.map((r) => this.mapContribution(r))
      .filter((c) => !seen.has(c.id));
    return [...fromView, ...extra]
      .sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt));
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
  async listUpdates(campaignId: string, limit: number, offset: number): Promise<CampaignUpdate[]> {
    const rows = await this.rest(
      `campaign_updates?select=*&campaign_id=eq.${campaignId}`
      + `&order=created_at.desc&limit=${limit}&offset=${offset}`) as Row[];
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
  async updateUpdate(id: string, patch: { title: string; body: string }, expectedVersion?: string) {
    // Loop 129 atomic guard: version = updated_at once edited, else
    // created_at. or= matches whichever column holds the version.
    const guard = expectedVersion
      ? `&or=(updated_at.eq.${encodeURIComponent(expectedVersion)},` +
        `and(updated_at.is.null,created_at.eq.${encodeURIComponent(expectedVersion)}))`
      : "";
    const rows = await this.rest(
      `campaign_updates?id=eq.${encodeURIComponent(id)}${guard}`, {
      method: "PATCH", headers: { Prefer: "return=representation" },
      body: JSON.stringify({ ...patch, updated_at: nowIso() }),
    }) as Row[];
    if (!rows.length) {
      if (expectedVersion && await this.getUpdate(id))
        fail(409, CONFLICT_MESSAGE);
      fail(403, "Only the campaign owner can edit this update.");
    }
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
  /* Loop 162: campaign reports + contact. RLS (schema.sql): insert
   * own report on a public campaign that is not yours, one OPEN
   * report per (reporter, campaign) (Loop 203 partial unique index);
   * read own/admin; update admin only. */
  private mapCampaignReport(r: Row): CampaignReport {
    return {
      id: str(r.id), campaignId: str(r.campaign_id),
      reporterId: str(r.reporter_id),
      reason: str(r.reason) as ReportReason,
      detail: typeof r.detail === "string" ? r.detail : null,
      status: str(r.status) as CampaignReportStatus,
      createdAt: str(r.created_at),
      reviewedBy: typeof r.reviewed_by === "string" ? r.reviewed_by : null,
      reviewedAt: typeof r.reviewed_at === "string" ? r.reviewed_at : null,
    };
  }
  async findOpenCampaignReport(reporterId: string, campaignId: string) {
    const rows = await this.rest(
      `campaign_reports?select=*&reporter_id=eq.${encodeURIComponent(reporterId)}` +
      `&campaign_id=eq.${encodeURIComponent(campaignId)}&status=eq.open`) as Row[];
    return rows[0] ? this.mapCampaignReport(rows[0]) : null;
  }
  async listReportsByReporter(reporterId: string) {
    // RLS "campaign reports own/admin read": own rows only here.
    const rows = await this.rest(
      `campaign_reports?select=*&reporter_id=eq.${encodeURIComponent(reporterId)}` +
      `&order=created_at.desc`) as Row[];
    return rows.map((r) => this.mapCampaignReport(r));
  }
  async insertCampaignReport(r: CampaignReport): Promise<CampaignReport> {
    const rows = await this.rest("campaign_reports", {
      method: "POST", headers: { Prefer: "return=representation" },
      body: JSON.stringify({
        campaign_id: r.campaignId, reporter_id: r.reporterId,
        reason: r.reason, detail: r.detail, status: "open",
      }),
    }) as Row[];
    return rows[0] ? this.mapCampaignReport(rows[0]) : r;
  }
  async listCampaignReports(): Promise<CampaignReportRow[]> {
    const rows = await this.rest(
      "campaign_reports?select=*,campaigns(title,slug,status)," +
      "profiles!campaign_reports_reporter_id_fkey(name)" +
      "&order=created_at.desc&limit=200") as Row[];
    return rows.map((r) => {
      const campaign = (r.campaigns ?? {}) as Row;
      const reporter = (r.profiles ?? {}) as Row;
      return {
        ...this.mapCampaignReport(r),
        campaignTitle: str(campaign.title) || "Campaign removed",
        campaignSlug: str(campaign.slug),
        campaignStatus: (str(campaign.status) || "archived") as Campaign["status"],
        // Display name only — never the email prefix.
        reporterName: str(reporter.name).trim() || "Hopevia member",
      };
    });
  }
  async updateCampaignReport(
    id: string, status: CampaignReportStatus, reviewedBy: string,
  ) {
    // Loop 203 Note: the status condition makes closing atomic — a
    // report another admin already closed matches zero rows.
    const rows = await this.rest(
      `campaign_reports?id=eq.${encodeURIComponent(id)}&status=eq.open`, {
      method: "PATCH", headers: { Prefer: "return=representation" },
      body: JSON.stringify({
        status, reviewed_by: reviewedBy, reviewed_at: nowIso(),
      }),
    }) as Row[];
    return rows[0] ? this.mapCampaignReport(rows[0]) : null;
  }
  async sendContactMessage(name: string, email: string, message: string) {
    // Security-definer RPC (schema.sql): guests have no session, so the
    // function validates the fields (incl. Loop 203 reserved guest
    // names), labels guest senders "(guest, unverified)" from the
    // auth state itself, and writes one notification per active
    // admin. Direct notification inserts stay admin-only.
    await this.rest("rpc/submit_contact_message", {
      method: "POST",
      body: JSON.stringify({ p_name: name, p_email: email, p_message: message }),
    });
  }
  /* Loop 163: refund. RLS: owner/admin/creator can read the row; the
   * update policy + guard trigger allow only completed -> refunded
   * with no other field change, by the owner or an admin. */
  async getContributionById(id: string) {
    const rows = await this.rest(
      `contributions?select=*&id=eq.${encodeURIComponent(id)}`) as Row[];
    return rows[0] ? this.mapContribution(rows[0]) : null;
  }
  async markContributionRefunded(id: string) {
    // The status condition makes the flip atomic: a second refund
    // matches zero rows instead of refunding twice.
    const rows = await this.rest(
      `contributions?id=eq.${encodeURIComponent(id)}&status=eq.completed`, {
      method: "PATCH", headers: { Prefer: "return=representation" },
      body: JSON.stringify({ status: "refunded" }),
    }) as Row[];
    return rows.length > 0;
  }
  /* Loop 191: message moderation. RLS: admin update policy, or the
   * supporter's own message-remove policy; the guard trigger allows
   * message -> null and nothing else on this path. The message
   * condition makes a parallel hide match zero rows. */
  async clearContributionMessage(id: string) {
    const rows = await this.rest(
      `contributions?id=eq.${encodeURIComponent(id)}&message=not.is.null`, {
      method: "PATCH", headers: { Prefer: "return=representation" },
      body: JSON.stringify({ message: null }),
    }) as Row[];
    return rows.length > 0;
  }
  /* Loop 166: admin audit trail. RLS (schema.sql): admin-only read;
   * insert only as yourself (actor_id = auth.uid()) and only while
   * an active admin — nobody can forge another admin's name, and
   * there is no update/delete policy, so rows cannot be rewritten. */
  async insertAuditLog(entry: AdminAuditEntry) {
    await this.rest("admin_audit_log", {
      method: "POST",
      body: JSON.stringify({
        actor_id: entry.actorId, actor_label: entry.actorLabel,
        action: entry.action, target_type: entry.targetType,
        target_id: entry.targetId, target_label: entry.targetLabel,
        detail: entry.detail,
      }),
    });
  }
  async listAuditLog(limit: number, offset = 0, action = "", q = ""): Promise<AdminAuditEntry[]> {
    let path = "admin_audit_log?select=*&order=created_at.desc" +
      `&limit=${limit}&offset=${offset}`;
    if (action) path += `&action=eq.${encodeURIComponent(action)}`;
    const needle = q.trim().replace(/[%*,()]/g, " ").trim();
    if (needle) path += "&or=" + encodeURIComponent(
      `(actor_label.ilike.*${needle}*,target_label.ilike.*${needle}*,detail.ilike.*${needle}*)`);
    const rows = await this.rest(path) as Row[];
    return rows.map((r) => ({
      id: str(r.id), actorId: str(r.actor_id),
      actorLabel: str(r.actor_label), action: str(r.action),
      targetType: str(r.target_type) as AdminAuditEntry["targetType"],
      targetId: str(r.target_id), targetLabel: str(r.target_label),
      detail: str(r.detail), createdAt: str(r.created_at),
    }));
  }
  async listRoles(ids: string[]): Promise<Map<string, string>> {
    if (!ids.length) return new Map();
    // Profiles are public-read (creator name/label); only id+role
    // are fetched, and only to label history rows server-side.
    const rows = await this.rest(
      "profiles?select=id,role&id=in.(" +
      ids.map((id) => encodeURIComponent(id)).join(",") + ")") as Row[];
    return new Map(rows.map((r) => [str(r.id), str(r.role)]));
  }
}

function backend(token: string): Backend {
  requireConfigured();
  return getMode() === "demo" ? new DemoBackend(getDemoStore()) : new SupabaseBackend(token);
}

/* ------------------------ Campaign service ------------------------ */

/** Loop 132: create idempotency key never leaves the server. */
function publicCampaign(c: Campaign): Campaign {
  const { idempotencyKey: _key, ...rest } = c;
  void _key;
  return rest;
}

function alreadyDecidedMessage(currentStatus: string): string {
  return "This campaign has already been decided or changed " +
    `(it is now ${currentStatus}). Please refresh to see the latest.`;
}

async function transition(
  be: Backend, campaign: Campaign, newStatus: Campaign["status"],
  actor: Profile | null, reason: string | null = null,
  extraPatch: Partial<Campaign> = {}, contributionId: string | null = null,
  expectedUpdatedAt?: string, expectedStatus?: Campaign["status"],
): Promise<Campaign> {
  const oldStatus = campaign.status;
  // Loop 172: when expectedStatus is given the write itself is
  // conditional on it, so history + notifications (written by the
  // caller after this returns) only happen for the winning change.
  const updated = await be.updateCampaign(
    campaign.id, { ...extraPatch, status: newStatus },
    expectedUpdatedAt, expectedStatus);
  await be.insertHistory({
    id: newId(), campaignId: campaign.id, contributionId,
    oldStatus, newStatus, changedBy: actor?.id ?? null, reason, createdAt: nowIso(),
  });
  return publicCampaign(updated);
}

async function notify(
  be: Backend, userId: string, campaign: Campaign,
  type: string, title: string, body: string,
) {
  // Loop 146: title/body embed the campaign title (and rejection
  // reason), which may now hold long emoji sequences — keep the
  // stored notice inside the database code-point caps (200/2000).
  await be.insertNotification({
    id: newId(), userId, campaignId: campaign.id, type,
    title: truncateCodePoints(title, 190),
    body: truncateCodePoints(body, 1900),
    isRead: false, createdAt: nowIso(),
  });
}
async function notifyAdmins(
  be: Backend, campaign: Campaign, resubmitted = false,
) {
  // Loop 167: a resubmission after rejection must not look identical
  // to a first submission in the admin's notifications.
  for (const adminId of await be.listAdminIds()) {
    // Loop 169: an admin creator does not need a "waiting for
    // review" notice about their own submission.
    if (adminId === campaign.creatorId) continue;
    await notify(be, adminId, campaign, "campaign_submitted",
      resubmitted
        ? "Campaign resubmitted for review"
        : "Campaign waiting for review",
      resubmitted
        ? `“${campaign.title}” was resubmitted for review after changes.`
        : `“${campaign.title}” was submitted for review.`);
  }
}

/** Loop 169: tell every OTHER active admin about an event on a
 * campaign (self-approval/rejection, pending withdraw) so no admin
 * action on the review queue is invisible to the rest of the team.
 * Best-effort per recipient like notifySupporters. */
async function notifyOtherAdmins(
  be: Backend, campaign: Campaign, excludeId: string,
  type: string, title: string, body: string,
) {
  let adminIds: string[] = [];
  try { adminIds = await be.listAdminIds(); } catch { return; }
  for (const adminId of adminIds) {
    if (adminId === excludeId) continue;
    try { await notify(be, adminId, campaign, type, title, body); }
    catch { /* best-effort */ }
  }
}

/**
 * Loop 140: supporters hear about updates and about the campaign
 * ending — distinct completed contributors, never the creator
 * (they get their own creator notice, or did the action themselves).
 * Best-effort per recipient: one failed insert must not fail the
 * update/archive/close that already happened, nor block the rest.
 * `oncePerDay` caps campaign_update notices at one per supporter
 * per campaign per 24h (demo checks the store; the Supabase RPC
 * enforces the same rule server-side).
 */
async function notifySupporters(
  be: Backend, campaign: Campaign, type: string, title: string,
  body: string, opts: { oncePerDay?: boolean } = {},
) {
  let supporterIds: string[] = [];
  try {
    supporterIds = await be.listSupporterIds(campaign.id);
  } catch { return; }
  const since = new Date(Date.now() - 86_400_000).toISOString();
  for (const userId of supporterIds) {
    if (userId === campaign.creatorId) continue;
    try {
      if (opts.oncePerDay &&
          await be.recentNotificationExists(userId, campaign.id, type, since))
        continue;
      await notify(be, userId, campaign, type, title, body);
    } catch { /* best-effort fan-out, see above */ }
  }
}

/**
 * Loop 164: a live/funded/closed campaign's title/story/image was
 * edited after people had already supported (or approved) it —
 * bait-and-switch guard. Every completed supporter and every active
 * admin hears about it, with the old and new title in the body; the
 * creator (who made the edit) is never notified, and someone who is
 * both supporter and admin gets one notice, not two.
 *
 * Spam cap (documented choice): at most ONE campaign_edited notice
 * per recipient per campaign per 24 hours — same rule as
 * campaign_update (Loop 140) — so fixing three typos in a row does
 * not flood inboxes. The "Edited after launch" marker date on the
 * detail page still moves on every edit, and the first notice
 * already tells recipients to look. Demo checks the store; the
 * Supabase create_notification RPC enforces the same 24h rule.
 *
 * The campaign is NOT sent back to pending review: whether a big
 * content change should need admin re-review is an owner decision
 * still pending. Notification + marker are the safeguard until then.
 */
async function notifyCampaignEdited(
  be: Backend, campaign: Campaign, oldTitle: string,
  changedFields: string[], actorId: string,
) {
  const fields = changedFields.join(", ");
  const titleLine = oldTitle !== campaign.title
    ? `Title was “${oldTitle}”, now “${campaign.title}”. `
    : `“${campaign.title}” `;
  let supporterIds: string[] = [];
  let adminIds: string[] = [];
  try { supporterIds = await be.listSupporterIds(campaign.id); } catch { /* best-effort */ }
  try { adminIds = await be.listAdminIds(); } catch { /* best-effort */ }
  const since = new Date(Date.now() - 86_400_000).toISOString();
  const recipients = new Map<string, "supporter" | "admin">();
  for (const id of adminIds) recipients.set(id, "admin");
  // Supporter wording wins for someone who is both.
  for (const id of supporterIds) recipients.set(id, "supporter");
  recipients.delete(actorId);
  recipients.delete(campaign.creatorId);
  for (const [userId, kind] of recipients) {
    try {
      if (await be.recentNotificationExists(
        userId, campaign.id, "campaign_edited", since)) continue;
      await notify(be, userId, campaign, "campaign_edited",
        "Campaign edited after launch",
        kind === "supporter"
          ? `${titleLine}The creator edited this campaign after launch ` +
            `(${fields} changed). Your contribution record stays in ` +
            "My Contributions — please check the campaign page."
          : `${titleLine}A campaign that is already public was edited ` +
            `after launch (${fields} changed). It was not sent back ` +
            "for review — please check it if needed.");
    } catch { /* best-effort fan-out, like notifySupporters */ }
  }
}

function parseInput(raw: unknown, forSubmission: boolean): CampaignInput {
  const result = validateCampaignInput(raw, { forSubmission });
  if ("errors" in result) fail(400, result.errors.join(" "));
  return (result as { value: CampaignInput }).value;
}
function campaignFromInput(actor: Profile, input: CampaignInput, status: Campaign["status"], idempotencyKey: string | null = null): Campaign {
  const cat = categoryBySlug(input.categorySlug)!;
  return {
    id: newId(),
    slug: `${slugify(input.title, `${cat.slug}-campaign`)}-${newId().replace(/-/g, "").slice(0, 10)}`,
    creatorId: actor.id, creatorName: actor.name, creatorVerified: actor.isVerified,
    categoryId: cat.id, categoryName: cat.name, categorySlug: cat.slug,
    title: input.title, story: input.story, imageUrl: input.imageUrl,
    goalAmount: input.goalAmount, currency: "USD", status,
    rejectionReason: null, endDate: input.endDate,
    createdAt: nowIso(), updatedAt: nowIso(), contentEditedAt: null,
    idempotencyKey,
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
  // Loop 132: campaign create gets the same idempotency contribute has
  // (Loop 03). The form generates one key per create attempt (kept in
  // its autosave, so even a refresh after a lost response retries with
  // the same key); a parallel/retry submit returns the ORIGINAL
  // campaign instead of a duplicate draft / review-queue copy. A
  // different key still creates a second, similar campaign on purpose.
  const rawKey = raw && typeof raw === "object"
    ? (raw as Record<string, unknown>).idempotencyKey : undefined;
  if (rawKey !== undefined &&
      (typeof rawKey !== "string" || !rawKey.trim() || rawKey.trim().length > 128))
    fail(400, "Invalid idempotencyKey.");
  const idempotencyKey = typeof rawKey === "string" ? rawKey.trim() : null;
  if (idempotencyKey) {
    const existing = await be.findCampaignByIdempotencyKey(actor.id, idempotencyKey);
    if (existing) return publicCampaign(existing);
  }
  // Loop 171: queue-flood guard. Submitting for review is capped
  // tighter than saving drafts; an idempotent retry above never
  // counts against either cap.
  if (submit)
    rateLimit(campaignSubmitTimes, actor.id, CAMPAIGN_SUBMIT_MAX_PER_HOUR,
      "Too many campaigns submitted for review in the last hour. " +
      "Please wait a little and try again.");
  else
    rateLimit(campaignDraftTimes, actor.id, CAMPAIGN_DRAFT_MAX_PER_HOUR,
      "Too many campaign drafts created in the last hour. " +
      "Please wait a little and try again.");
  // Slug collision (unique index / demo check): retry with a fresh
  // suffix instead of failing the create (Loop 122). An idempotency
  // unique collision means a parallel retry won — return its campaign,
  // and do NOT write duplicate history / admin notifications.
  let campaign: Campaign | null = null;
  for (let attempt = 0; attempt < 4 && !campaign; attempt++) {
    try {
      campaign = await be.insertCampaign(
        campaignFromInput(actor, input, submit ? "pending" : "draft",
          idempotencyKey));
    } catch (e) {
      if (idempotencyKey) {
        const existing = await be.findCampaignByIdempotencyKey(
          actor.id, idempotencyKey);
        if (existing) return publicCampaign(existing);
      }
      const msg = e instanceof Error ? e.message : String(e);
      if (attempt === 3 || !/slug|duplicate|unique/i.test(msg)) throw e;
    }
  }
  campaign = campaign!;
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
  return publicCampaign(campaign);
}

async function ownedCampaign(be: Backend, actor: Profile, id: string): Promise<Campaign> {
  const campaign = await be.getCampaignById(id);
  // Loop 194: a non-owner gets the same 404 as a nonexistent id, so
  // these endpoints never confirm that a (possibly draft) campaign
  // id exists — same as the updates list endpoint. Admins can see
  // every campaign anyway, so they keep a plain 403.
  if (!campaign) fail(404, "Campaign not found.");
  if (campaign!.creatorId !== actor.id)
    fail(actor.role === "admin" ? 403 : 404,
      actor.role === "admin"
        ? "Only the campaign owner can do this."
        : "Campaign not found.");
  return campaign!;
}

export async function getCampaignForEdit(token: string, actor: Profile, id: string) {
  const be = backend(token);
  const campaign = await be.getCampaignById(id);
  // Loop 194: non-owner (and non-admin) -> 404, identical to a
  // nonexistent id; no existence oracle for draft campaign ids.
  if (!campaign || (campaign!.creatorId !== actor.id && actor.role !== "admin"))
    fail(404, "Campaign not found.");
  // Loop 219: edit preview needs real progress, not hardcoded $0/0%.
  return withProgress(publicCampaign(campaign!),
    await be.listContributions(campaign!.id));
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
  const expected = expectedVersion(raw); // Loop 129 stale-copy guard
  assertFresh(campaign.updatedAt, expected);

  if (action === "archive") {
    // Spec: any non-draft may be archived (owner or admin). Drafts are
    // deleted instead; archived stays archived.
    if (campaign.status === "draft")
      fail(400, "A draft cannot be archived — delete it instead.");
    if (campaign.status === "archived")
      fail(400, "This campaign is already archived.");
    // Loop 174 Note (decision): a closed campaign stays visible as
    // the record for its supporters (spec 6.1 policy close; same
    // rule as delete) — the owner cannot archive it away. An admin
    // can still archive it from the admin route if it must be hidden.
    // Discover lists open campaigns only, so a closed campaign is
    // reached by its link / My Contributions, not by search.
    if (campaign.status === "closed")
      fail(400, "A closed campaign cannot be archived by its creator. " +
        "It stays visible as a record for its supporters.");
    // Loop 169: archiving a PENDING campaign is a withdraw from
    // review — permanent (no unarchive), and admins must hear about
    // it instead of the campaign silently leaving their queue.
    const wasPending = campaign.status === "pending";
    const updated = await transition(be, campaign, "archived", actor,
      wasPending
        ? "Withdrawn from review by the creator — campaign archived permanently."
        : "Archived by the creator — contributions are stopped.",
      {}, null, expected, campaign.status);
    if (wasPending)
      await notifyOtherAdmins(be, updated, actor.id, "campaign_archived",
        "Campaign withdrawn from review",
        `The creator withdrew “${campaign.title}” from review and ` +
        "archived it permanently. It no longer needs a decision.");
    // Loop 140: the creator needs no notice for their own action,
    // but supporters must hear the campaign they funded is gone.
    await notifySupporters(be, updated, "campaign_archived",
      "Campaign archived",
      `“${campaign.title}” was archived by the creator and no longer ` +
      "accepts contributions. Your contribution record stays in " +
      "My Contributions.");
    return updated;
  }

  if (action === "submit") {
    if (!["draft", "rejected"].includes(campaign.status))
      fail(400, `${/^[aeiou]/i.test(campaign.status) ? "An" : "A"} ` +
        `${campaign.status} campaign cannot be submitted for review.`); // Loop 196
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
    // Loop 171: same review-queue cap as create-with-submit, so
    // draft-then-submit and resubmit cannot flood the queue either.
    rateLimit(campaignSubmitTimes, actor.id, CAMPAIGN_SUBMIT_MAX_PER_HOUR,
      "Too many campaigns submitted for review in the last hour. " +
      "Please wait a little and try again.");
    // Capture before the transition: the demo store mutates the
    // campaign object in place, so campaign.status is already
    // "pending" afterwards (Loop 167).
    const wasRejected = campaign.status === "rejected";
    const updated = await transition(be, campaign, "pending", actor, null,
      { ...patchFromInput(input), rejectionReason: null }, null, expected,
      campaign.status);
    await notifyAdmins(be, updated, wasRejected);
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
    // Loop 164: title/story/image may still be edited after launch
    // (locked design — typo fixes must stay possible), but never
    // silently: stamp the "Edited after launch" marker and notify
    // completed supporters + admins. Draft/rejected edits are
    // pre-launch and do neither. No re-review (owner decision
    // pending — see notifyCampaignEdited).
    const changedFields = locked ? [
      ...(input.title !== campaign.title ? ["title"] : []),
      ...(input.story !== campaign.story ? ["story"] : []),
      ...(input.imageUrl !== campaign.imageUrl ? ["image"] : []),
    ] : [];
    // Capture before the write: the demo backend mutates the stored
    // object in place, so campaign.title is already the NEW title
    // after updateCampaign returns.
    const oldTitle = campaign.title;
    const patch = patchFromInput(input);
    // Loop 196: locked end date — same calendar date passes the guard
    // above (the form sends date-only), but the stored instant must
    // never move: writing the normalised input shifted a datetime
    // deadline by up to ~23h inside the same date. Keep the exact
    // stored value; a different date already 400s above.
    if (locked) patch.endDate = campaign.endDate;
    const updated = await be.updateCampaign(id, {
      ...patch,
      ...(changedFields.length ? { contentEditedAt: nowIso() } : {}),
    }, expected);
    if (changedFields.length)
      await notifyCampaignEdited(
        be, updated, oldTitle, changedFields, actor.id);
    return publicCampaign(updated);
  }

  return fail(400, "Unknown action.");
}

export async function deleteDraft(
  token: string, actor: Profile, id: string, expectedUpdatedAt?: string,
): Promise<void> {
  const be = backend(token);
  const campaign = await ownedCampaign(be, actor, id);
  // Loop 129: a stale list must not delete a draft changed elsewhere.
  if (expectedUpdatedAt !== undefined)
    assertFresh(campaign.updatedAt, expectedVersion({ expectedUpdatedAt }));
  if (campaign.status !== "draft") {
    // Loop 173: name the actual status — the old one message told
    // pending/rejected/archived owners their campaign was "live".
    const messages: Record<string, string> = {
      pending: "A campaign waiting for review cannot be deleted. " +
        "You can withdraw it instead, which archives it permanently.",
      rejected: "A rejected campaign cannot be deleted. " +
        "You can edit and resubmit it, or archive it.",
      live: "Only a draft can be deleted. " +
        "A live campaign can be archived instead.",
      funded: "Only a draft can be deleted. " +
        "A funded campaign can be archived instead.",
      closed: "A closed campaign cannot be deleted. " +
        "It stays visible as a record for its supporters.",
      archived: "An archived campaign cannot be deleted.",
    };
    fail(400, messages[campaign.status] ??
      "Only a draft can be deleted.");
  }
  await be.deleteCampaign(id); // hard delete — no 'deleted' status (locked)
}

/**
 * Loop 166 Note (privacy decision): history rows keep the raw
 * changed_by id in the database, but the API only ever sends a
 * plain label — "You" for the owner, "Hopevia team" for an admin
 * (individual admins are not named to creators), "A supporter" for
 * the contribution/refund that moved the status, "System" for
 * expiry. Raw user ids of other people never leave the server.
 */
async function labelHistory(
  be: Backend, actor: Profile, history: CampaignStatusHistory[],
): Promise<CampaignHistoryEntry[]> {
  const otherIds = [...new Set(history
    .map((h) => h.changedBy)
    .filter((id): id is string => !!id && id !== actor.id))];
  let roles = new Map<string, string>();
  try { roles = await be.listRoles(otherIds); } catch { /* label fallback below */ }
  return history.map((h) => ({
    id: h.id, campaignId: h.campaignId,
    oldStatus: h.oldStatus, newStatus: h.newStatus,
    changedByLabel: !h.changedBy ? "System"
      : h.changedBy === actor.id ? "You"
      : roles.get(h.changedBy) === "admin" ? "Hopevia team"
      : "A supporter",
    reason: h.reason, createdAt: h.createdAt,
  }));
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
      history: await labelHistory(be, actor, await be.listHistory(c.id)),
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

export async function adminOverview(
  token: string, actor: Profile,
  query: { q?: string; page?: number; pageSize?: number } = {},
) {
  requireAdmin(actor);
  const be = backend(token);
  const [pendingAll, all, users, contributions] = await Promise.all([
    be.listByStatus("pending"), be.listAllCampaigns(), be.countUsers(),
    be.listAllContributions(),
  ]);
  const withRaised = async (c: Campaign) =>
    withProgress(c, await be.listContributions(c.id));
  // Week 4 metrics: completed contributions only — refunded/failed money
  // is never counted as raised (same rule as every other total).
  const completed = contributions.filter((c) => c.status === "completed");
  const counts = {
    pending: pendingAll.length,
    live: all.filter((c) => c.status === "live").length,
    funded: all.filter((c) => c.status === "funded").length,
    totalCampaigns: all.length, users,
  };
  // Loop 167: the review queue is searchable + paginated (10/page by
  // default) instead of shipping every pending campaign's full story
  // at once, and it is ordered by the LATEST submission time
  // (updatedAt) so a resubmitted campaign queues behind campaigns
  // that were already waiting — first submitted, first reviewed.
  // Loop 189: folded like public search — "cafe" / decomposed "café"
  // both find a composed "Café" title in the review queue.
  const q = foldSearchText((query.q ?? "").slice(0, 100));
  const queue = [...pendingAll]
    .sort((a, b) => +new Date(a.updatedAt) - +new Date(b.updatedAt)
      || +new Date(a.createdAt) - +new Date(b.createdAt))
    .filter((c) => !q || foldSearchText(c.title).includes(q)
      || foldSearchText(c.creatorName).includes(q));
  const pageSize = Math.min(50,
    Math.max(1, Math.floor(query.pageSize ?? 10) || 10));
  const totalPages = Math.max(1, Math.ceil(queue.length / pageSize));
  const page = Math.min(
    Math.max(1, Math.floor(query.page ?? 1) || 1), totalPages);
  const pageItems = queue.slice((page - 1) * pageSize, page * pageSize);
  // Each queue card carries its review context (Loop 167): how many
  // times it was submitted, the previous rejection reason + date when
  // it is a resubmission, when this submission arrived, and the
  // creator's track record. The story ships as a preview only; the
  // full text loads on demand via GET /api/campaigns/[id] (admins
  // may read it there), so a 10,000-character story cannot bloat
  // every queue load.
  const STORY_PREVIEW = 600;
  const pending = await Promise.all(pageItems.map(async (c) => {
    const [progress, history] = await Promise.all([
      withRaised(c), be.listHistory(c.id),
    ]);
    const submissions = history.filter((h) => h.newStatus === "pending");
    const rejections = history.filter((h) => h.newStatus === "rejected");
    const lastRejection = rejections[0] ?? null; // history is newest-first
    const creatorCampaigns = all.filter((x) => x.creatorId === c.creatorId);
    return {
      ...progress,
      story: progress.story.length > STORY_PREVIEW
        ? progress.story.slice(0, STORY_PREVIEW) : progress.story,
      storyTruncated: progress.story.length > STORY_PREVIEW,
      review: {
        attempts: Math.max(1, submissions.length),
        resubmitted: rejections.length > 0,
        previousRejection: lastRejection
          ? { reason: lastRejection.reason, at: lastRejection.createdAt }
          : null,
        submittedAt: submissions[0]?.createdAt ?? c.updatedAt,
        creatorCampaigns: creatorCampaigns.length,
        creatorRejected: creatorCampaigns
          .filter((x) => x.status === "rejected").length,
        // Loop 169: the reviewer must see when the pending campaign
        // is their own (self-approval is allowed for a single-admin
        // team, but never unlabelled).
        isOwnCampaign: c.creatorId === actor.id,
      },
    };
  }));
  return {
    pending,
    pendingPage: {
      total: queue.length, page, totalPages, pageSize, q: query.q ?? "",
    },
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
    // Loop 139: validation cleans invisible/bidi characters, and the
    // cleaned title/story are written back so a row stored before the
    // rule cannot go live still carrying them.
    const input = parseInput({
      title: c.title, categorySlug: c.categorySlug, goalAmount: c.goalAmount,
      endDate: c.endDate, story: c.story, imageUrl: c.imageUrl,
    }, true);
    // Loop 169: self-approval stays possible (a one-admin team
    // would otherwise trap the admin's own campaign forever), but
    // it is labelled in history and every other admin is told —
    // never a silent extra click. Owner can tighten this later.
    const selfReview = c.creatorId === actor.id;
    const updated = await transition(be, c, "live", actor,
      selfReview
        ? "Self-approved by the admin who created this campaign."
        : null,
      { rejectionReason: null, title: input.title, story: input.story },
      null, undefined, "pending");
    if (selfReview)
      await notifyOtherAdmins(be, updated, actor.id, "campaign_approved",
        "Admin self-approved a campaign",
        `${actor.name} approved their own campaign “${c.title}”, ` +
        "which is now live.");
    else
      await notify(be, c.creatorId, updated, "campaign_approved",
        "Your campaign is live",
        `“${c.title}” was approved and is now live. Goal and end date are locked.`);
    return updated;
  }
  if (action === "reject") {
    if (c.status !== "pending")
      fail(400, `Only a campaign waiting for review can be rejected (this one is ${c.status}).`);
    const cleanReason = cleanVisibleText(reason); // Loop 139
    if (visibleLength(cleanReason) < 5)
      fail(400, "Please write a short rejection reason so the creator knows what to fix.");
    if (exceedsCharLimit(cleanReason, 500))
      fail(400, "Rejection reason is too long (max 500 characters).");
    const selfReview = c.creatorId === actor.id;
    const updated = await transition(be, c, "rejected", actor,
      selfReview
        ? `Self-rejected by the admin who created this campaign: ${cleanReason}`
        : cleanReason,
      { rejectionReason: cleanReason }, null, undefined, "pending");
    if (selfReview)
      await notifyOtherAdmins(be, updated, actor.id, "campaign_rejected",
        "Admin self-rejected a campaign",
        `${actor.name} rejected their own campaign “${c.title}”: ` +
        cleanReason);
    else
      await notify(be, c.creatorId, updated, "campaign_rejected",
        "Campaign needs changes",
        `“${c.title}” was not approved yet: ${cleanReason}`);
    return updated;
  }
  if (action === "archive") {
    if (c.status === "draft")
      fail(400, "A draft cannot be archived.");
    if (c.status === "archived")
      fail(400, "This campaign is already archived.");
    const updated = await transition(be, c, "archived", actor,
      "Archived by admin — contributions are stopped.",
      {}, null, undefined, c.status);
    await notify(be, c.creatorId, updated, "campaign_archived",
      "Campaign archived",
      `“${c.title}” was archived by the admin and no longer accepts contributions.`);
    await notifySupporters(be, updated, "campaign_archived",
      "Campaign archived",
      `“${c.title}” was archived by the admin and no longer accepts ` +
      "contributions. Your contribution record stays in My Contributions.");
    return updated;
  }
  if (action === "close") {
    // Spec 6.1: admin closes a Live/Funded campaign for policy reasons
    // (status Closed, page stays visible — unlike Archive which hides it).
    if (!["live", "funded"].includes(c.status))
      fail(400, `Only a live or funded campaign can be closed (this one is ${c.status}).`);
    const updated = await transition(be, c, "closed", actor,
      "Closed by admin (policy).", {}, null, undefined, c.status);
    await notify(be, c.creatorId, updated, "campaign_closed",
      "Campaign closed",
      `“${c.title}” was closed by the admin and no longer accepts contributions.`);
    await notifySupporters(be, updated, "campaign_closed",
      "Campaign closed",
      `“${c.title}” was closed by the admin and no longer accepts ` +
      "contributions. Thank you for supporting it.");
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
      // Loop 140: archive/close notices go to creator AND supporters;
      // the UI links each to their own page. (Supabase RLS hides an
      // archived campaign from supporters, so campaign is null there
      // and this is correctly false.)
      isCampaignOwner: campaign ? campaign.creatorId === actor.id : false,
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

  // Whole dollars only — never silently round $1.49 to $1 (Loop 03).
  // Loop 197: Infinity (raw JSON 1e999) gets its own message, not the
  // misleading whole-dollar one.
  if (!Number.isFinite(input.amount))
    fail(400, "Amount is not a valid number.");
  if (!Number.isInteger(input.amount))
    fail(400, "Please enter a whole-dollar amount (whole dollars only — no cents).");

  // Idempotency (Loop 03, scope fixed Loop 176): a retry / double-click
  // with the same key returns the original result instead of recording
  // (or, with a real provider later, charging) twice. Checked before
  // status/rate limits so a replay still answers correctly after the
  // campaign closes. But the key is bound to its payload: reusing it
  // for a different campaign, amount, message or anonymity is a 409,
  // never a silent "recorded" for money that did not move. An over-long
  // key is rejected, never truncated into a collision (Loop 176).
  const rawIdempotencyKey =
    typeof input.idempotencyKey === "string" ? input.idempotencyKey.trim() : "";
  if (rawIdempotencyKey.length > 128)
    fail(400, "Invalid idempotencyKey (max 128 characters).");
  const idempotencyKey = rawIdempotencyKey || null;
  const replayMessage = cleanVisibleText(input.message ?? "") || null;
  const duplicateResult = async (existing: Contribution) => {
    if (existing.campaignId !== c.id || existing.amount !== input.amount
        || existing.isAnonymous !== input.isAnonymous
        || (existing.message ?? null) !== replayMessage)
      fail(409, "This contribution was already recorded with different " +
        "details (campaign, amount, or message), so nothing new was " +
        "recorded. Please refresh and try again.");
    const now = withProgress(c, await be.listContributions(c.id));
    return {
      message: `Your earlier demo contribution of $${existing.amount} ` +
        "was already recorded — no real money was charged.",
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
  };
  if (idempotencyKey) {
    const existing = await be.findContributionByIdempotencyKey(actor.id, idempotencyKey);
    if (existing) return duplicateResult(existing);
  }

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

  // Loop 139: invisible/bidi characters are stripped first, so a
  // supporter name or message made only of them is simply empty.
  const cleanSupporterName = cleanSingleLineText(input.supporterName ?? ""); // Loop 192
  const cleanMessage = cleanVisibleText(input.message ?? "");
  // Explicit caps (Loop 63): reject instead of silently truncating.
  if (exceedsCharLimit(cleanMessage, 280))
    fail(400, "Support message is too long (max 280 characters).");
  if (!input.isAnonymous && exceedsCharLimit(cleanSupporterName, 80))
    fail(400, "Supporter name is too long (max 80 characters).");
  // Loop 138: no reserved supporter label ("Anonymous" would fake
  // anonymity; "Hopevia Admin" impersonates the team). Real admins
  // may use a team name, but never "Anonymous" as a named label.
  if (!input.isAnonymous && cleanSupporterName &&
      isReservedDisplayName(cleanSupporterName) &&
      (actor.role !== "admin" ||
       /anonymous/i.test(cleanSupporterName)))
    fail(400, "This name is reserved. Please use your own name, or tick anonymous.");
  // Loop 202: a supporter must not borrow the organizer's exact name
  // for the wall — the Organizer badge only marks the real organizer,
  // so an identical name without it still misleads. Only the explicit
  // label is checked: someone whose own profile name happens to match
  // keeps it (the badge tells them apart), and adding an initial or
  // surname always works.
  if (!input.isAnonymous && cleanSupporterName &&
      actor.id !== c.creatorId &&
      normalizeDisplayName(cleanSupporterName) &&
      normalizeDisplayName(cleanSupporterName) ===
        normalizeDisplayName(c.creatorName))
    fail(400, "That is the organizer's name. Please use your own name " +
      "(add an initial or surname if you share it), or tick anonymous.");
  // Public name: chosen name, else profile name — but never the email
  // prefix or the generic profile fallback (Live Verify Minor 1).
  const actorName = cleanSingleLineText(actor.name); // Loop 192
  const actorPublicName =
    actorName && actorName !== "Hopevia member" &&
    !(actor.role !== "admin" && isReservedDisplayName(actorName)) &&
    actorName.toLowerCase() !== actor.email.split("@")[0].toLowerCase()
      ? actorName : "Supporter";
  const supporterName = input.isAnonymous ? "Anonymous"
    : (cleanSupporterName || actorPublicName);
  const message = cleanMessage || null;
  let intent;
  try {
    intent = await paymentProvider.createIntent({
      campaignId: c.id, campaignStatus: progress.status,
      amount: input.amount, supporterName, isAnonymous: input.isAnonymous,
      // Loop 176: a real provider must receive the same key so its own
      // idempotency layer dedupes a retry that races past the check above.
      idempotencyKey,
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
      // Same payload check as the pre-flight replay (Loop 176): a race
      // winner with different details is a 409, not a false success.
      if (existing) return duplicateResult(existing);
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
  // Loop 168: a bogus status silently returned an empty list; reject
  // it like every other unknown filter value (Loop 88/165 pattern).
  if (query.status && !["all", "completed", "refunded", "failed"]
    .includes(query.status))
    fail(400, "Unknown contribution status filter.");
  const be = backend(token);
  const mine = await be.listContributionsByUser(actor.id);
  const cache = new Map<string, Campaign | null>();
  const joined: ContributionWithCampaign[] = [];
  for (const c of mine) {
    if (!cache.has(c.campaignId))
      cache.set(c.campaignId, await be.getCampaignById(c.campaignId));
    const campaign = cache.get(c.campaignId) ?? null;
    // Internal keys never leave the server (Loop 132/163).
    const { idempotencyKey: _ik, providerIntentId: _pi, ...publicRow } = c;
    void _ik; void _pi;
    joined.push({
      ...publicRow,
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
  // Loop 183: floor fractional page/pageSize (?page=1.5 returned a
  // mid-list slice and page: 1.5) — same pattern as listMyCampaigns.
  const pageSize = Math.min(50,
    Math.max(1, Math.floor(query.pageSize ?? 10) || 10));
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const page = Math.min(
    Math.max(1, Math.floor(query.page ?? 1) || 1), totalPages);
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
/**
 * Loop 168: weekly buckets were labelled by their START date only, so
 * today's contributions appeared under last week's date. The current
 * bucket reads "This week" and every bucket carries its full range
 * for titles/aria labels.
 */
function weekBucketLabels(start: number, end: number, isCurrent: boolean) {
  const fmt = (t: number) => new Date(t).toLocaleDateString("en-US",
    { month: "short", day: "numeric" });
  const startLabel = fmt(start);
  const endLabel = fmt(end - 1); // bucket is [start, end)
  const rangeLabel = startLabel.split(" ")[0] === endLabel.split(" ")[0]
    ? `${startLabel}–${endLabel.split(" ")[1]}`
    : `${startLabel} – ${endLabel}`;
  return { label: isCurrent ? "This week" : startLabel, rangeLabel };
}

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
      ...weekBucketLabels(start, end, i === 7),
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
      // Loop 168: archived campaigns stay in the historical total, but
      // the dashboard says how much of it they account for.
      archivedRaised: completed
        .filter((c) => byId.get(c.campaignId)?.status === "archived")
        .reduce((sum, c) => sum + c.amount, 0),
      // Loop 168: the organizer is not their own supporter.
      supporters: new Set(
        completed.filter((c) => c.userId !== actor.id)
          .map((c) => c.userId),
      ).size,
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
  offset = 0,
) {
  const be = backend(token ?? "");
  const campaign = await be.getCampaignById(campaignId);
  if (!campaign) fail(404, "Campaign not found.");
  const isPublic = ["live", "funded", "closed"].includes(campaign!.status);
  if (!isPublic && actor?.id !== campaign!.creatorId && actor?.role !== "admin")
    fail(404, "Campaign not found.");
  // Loop 142: one page at a time (+1 row tells us if more exist).
  const safeOffset = Math.max(0, Math.min(100_000, Math.floor(offset) || 0));
  const rows = await be.listUpdates(
    campaignId, UPDATES_PAGE_SIZE + 1, safeOffset);
  return {
    updates: rows.slice(0, UPDATES_PAGE_SIZE),
    hasMore: rows.length > UPDATES_PAGE_SIZE,
  };
}


/** First page of updates for a mutation response (Loop 142): never
 * ship the whole list back on every post/edit/delete. */
async function firstUpdatesPage(be: Backend, campaignId: string) {
  const rows = await be.listUpdates(campaignId, UPDATES_PAGE_SIZE + 1, 0);
  return {
    updates: rows.slice(0, UPDATES_PAGE_SIZE),
    hasMore: rows.length > UPDATES_PAGE_SIZE,
  };
}

/** Loop 174: admins hear when the owner changes the visible page
 * of a closed campaign through its updates (post/edit/delete).
 * Best-effort per admin, one notice per admin per campaign per
 * 24 hours — same cap as supporter update notices. */
async function notifyClosedUpdateAdmins(
  be: Backend, campaign: Campaign, actorId: string, what: string,
) {
  let adminIds: string[] = [];
  try { adminIds = await be.listAdminIds(); } catch { return; }
  const since = new Date(Date.now() - 86_400_000).toISOString();
  for (const adminId of adminIds) {
    if (adminId === actorId) continue;
    try {
      if (await be.recentNotificationExists(
        adminId, campaign.id, "campaign_update", since)) continue;
      await notify(be, adminId, campaign, "campaign_update",
        "Update on a closed campaign",
        `The creator ${what} (“${campaign.title}”). ` +
        "The campaign is closed — please check it if needed.");
    } catch { /* best-effort */ }
  }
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
  // Loop 171: update-flood guard — the detail page must not fill
  // with spam updates (supporters also get a notice per post).
  rateLimit(updateTimes, campaignId, UPDATE_MAX_PER_HOUR,
    "Too many updates posted on this campaign in the last hour. " +
    "Please wait a little and try again.");
  const update = await be.insertUpdate({
    id: newId(), campaignId, ...input, createdAt: nowIso(), updatedAt: null,
  });
  // Loop 140: posting an update tells the supporters (at most one
  // such notice per supporter per campaign per day). Editing or
  // deleting an update never notifies.
  await notifySupporters(be, campaign, "campaign_update",
    "Campaign update",
    `“${campaign.title}” posted an update: ${update.title}`,
    { oncePerDay: true });
  // Loop 174 Minor 1: on a CLOSED campaign the owner may still post
  // a final update (e.g. where the funds went), but never silently
  // past the admin who closed it — admins get the same notice type
  // (24h cap per recipient, RPC allows creator -> admin only when
  // the campaign is closed). Title/story edits on closed already
  // notify admins via campaign_edited (Loop 164).
  if (campaign.status === "closed")
    await notifyClosedUpdateAdmins(be, campaign, actor.id,
      `posted an update on the closed campaign: ${update.title}`);
  return { update, ...(await firstUpdatesPage(be, campaignId)) };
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
  const { campaign, update: current } =
    await ownedUpdate(be, actor, campaignId, updateId);
  const expected = expectedVersion(raw); // Loop 129 stale-copy guard
  assertFresh(current.updatedAt ?? current.createdAt, expected);
  const input = parseUpdate(raw);
  const update = await be.updateUpdate(updateId, input, expected);
  // Loop 174: editing an update on a closed campaign is still
  // changing the closed page — admins hear about it (24h cap).
  if (campaign.status === "closed")
    await notifyClosedUpdateAdmins(be, campaign, actor.id,
      `edited an update on the closed campaign: ${update.title}`);
  return { update, ...(await firstUpdatesPage(be, campaignId)) };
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
    const { campaign, update } =
      await ownedUpdate(be, actor, campaignId, updateId);
    await be.deleteUpdate(updateId);
    // Loop 174: deleting an update from a closed campaign also
    // tells the admins (owner path only; admin moderation is the
    // admin's own action and needs no notice).
    if (campaign.status === "closed")
      await notifyClosedUpdateAdmins(be, campaign, actor.id,
        `deleted an update from the closed campaign: ${update.title}`);
    return firstUpdatesPage(be, campaignId);
  }
  await be.deleteUpdate(updateId);
  return firstUpdatesPage(be, campaignId);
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
  query: { search?: string; role?: string; status?: string;
    page?: number; pageSize?: number } = {},
): Promise<{ items: AdminUserRow[]; total: number; totalAll: number;
  page: number; pageSize: number; totalPages: number;
  activeAdmins: number }> {
  requireAdmin(actor);
  // Loop 04: an unknown status value is a client error, never a silent
  // "deactivated only" list. Loop 187: same whitelist for role.
  if (query.status !== undefined &&
      !["active", "inactive", "all"].includes(query.status))
    fail(400, "Status filter must be active, inactive or all.");
  if (query.role !== undefined &&
      !["admin", "user", "all"].includes(query.role))
    fail(400, "Role filter must be admin, user or all.");
  const be = backend(token);
  const [profiles, campaigns, contributions] = await Promise.all([
    be.listProfiles(), be.listAllCampaigns(), be.listAllContributions(),
  ]);
  // Loop 187: one-pass Map aggregation (was users x campaigns +
  // users x contributions rescans on every request).
  const campaignOwner = new Map<string, string>();
  const campaignCount = new Map<string, number>();
  for (const c of campaigns) {
    campaignOwner.set(c.id, c.creatorId);
    campaignCount.set(c.creatorId, (campaignCount.get(c.creatorId) ?? 0) + 1);
  }
  const raisedBy = new Map<string, number>();
  const contributedBy = new Map<string, number>();
  for (const c of contributions) {
    if (c.status !== "completed") continue;
    contributedBy.set(c.userId, (contributedBy.get(c.userId) ?? 0) + c.amount);
    const owner = campaignOwner.get(c.campaignId);
    if (owner) raisedBy.set(owner, (raisedBy.get(owner) ?? 0) + c.amount);
  }
  const rows: AdminUserRow[] = profiles.map((p) => ({
    ...p,
    campaigns: campaignCount.get(p.id) ?? 0,
    raised: raisedBy.get(p.id) ?? 0,
    contributed: contributedBy.get(p.id) ?? 0,
  }));
  // Loop 189: folded like public search (accents/composed forms).
  const search = foldSearchText((query.search ?? "").slice(0, 100));
  const filtered = rows.filter((u) =>
    (!search || foldSearchText(u.name).includes(search) ||
      foldSearchText(u.email).includes(search)) &&
    (!query.role || query.role === "all" || u.role === query.role) &&
    (!query.status || query.status === "all" ||
      (query.status === "active" ? u.isActive : !u.isActive)));
  filtered.sort((a, b) =>
    (a.role === b.role ? 0 : a.role === "admin" ? -1 : 1) ||
    +new Date(a.createdAt) - +new Date(b.createdAt));
  // Loop 187: server pagination (default 20, cap 50, fractional
  // floored, page clamped to the last page — same pattern as My
  // Contributions / admin queue). `total` is the FILTERED count;
  // `totalAll` is every user. `activeAdmins` is GLOBAL (all
  // profiles) because the UI's last-admin protection must not
  // depend on which page/filter is showing.
  const pageSize = Math.min(50,
    Math.max(1, Math.floor(query.pageSize ?? 20) || 20));
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const page = Math.min(
    Math.max(1, Math.floor(query.page ?? 1) || 1), totalPages);
  return {
    items: filtered.slice((page - 1) * pageSize, page * pageSize),
    total: filtered.length, totalAll: rows.length,
    page, pageSize, totalPages,
    activeAdmins: profiles.filter(
      (p) => p.role === "admin" && p.isActive).length,
  };
}

async function notifyUser(
  be: Backend, userId: string, type: string, title: string, body: string,
) {
  await be.insertNotification({
    id: newId(), userId, campaignId: null, type,
    title: truncateCodePoints(title, 190),
    body: truncateCodePoints(body, 1900),
    isRead: false, createdAt: nowIso(),
  });
}

export type AdminUserAction =
  | "deactivate" | "reactivate" | "promote" | "demote" | "verify" | "unverify"
  | "delete";

/**
 * Loop 166: every successful admin user action leaves an audit row
 * (who / what / whom / old->new detail / when) that any admin can
 * read on /admin/activity — one admin can no longer silently
 * promote or deactivate someone. Best-effort like notifications:
 * the action itself already succeeded, so a failed audit insert
 * (e.g. live database before the schema block is run) must not make
 * the admin think the action failed and retry it.
 */
async function writeAuditLog(
  be: Backend, actor: Profile, action: string,
  targetType: AdminAuditEntry["targetType"], targetId: string,
  targetLabel: string, detail: string,
) {
  try {
    await be.insertAuditLog({
      id: newId(), actorId: actor.id,
      actorLabel: adminDisplayName(actor.name, actor.email),
      action, targetType, targetId, targetLabel,
      detail: truncateCodePoints(detail, 1900), createdAt: nowIso(),
    });
  } catch (e) {
    console.error("admin audit log insert failed", e);
  }
}

/** Loop 166: admin-only audit list for /admin/activity. */
export async function adminActivity(
  token: string, actor: Profile, limit = 100, offset = 0,
  action = "", q = "",
): Promise<{ items: AdminAuditEntry[]; hasMore: boolean; offset: number }> {
  requireAdmin(actor);
  const capped = Math.min(100, Math.max(1, Math.floor(limit) || 100));
  const off = Math.max(0, Math.floor(offset) || 0);
  // Loop 220: fetch one extra row so the page knows older entries
  // exist instead of silently hiding everything past the cap.
  const rows = await backend(token).listAuditLog(
    capped + 1, off, action.slice(0, 60), q.slice(0, 120));
  return { items: rows.slice(0, capped), hasMore: rows.length > capped, offset: off };
}

export async function adminUserAction(
  token: string, actor: Profile, targetId: string, action: string,
  reason = "",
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

  // Loop 161: admin delete = the same anonymise flow as self-delete
  // (never a hard row delete — the cascade would take campaigns and
  // other people's contributions with it).
  const isDeleted = t.name === DELETED_USER_NAME && !t.isActive;
  if (action === "delete") {
    guardSelfAndLastAdmin("delete");
    if (isDeleted) fail(400, "This account has already been deleted.");
    const label = adminDisplayName(t.name, t.email);
    await anonymizeAccount(be, t, actor);
    await writeAuditLog(be, actor, "delete", "user", t.id, label,
      `Account deleted and anonymised by admin (was role ${t.role}` +
      `${t.isVerified ? ", verified creator" : ""}` +
      `${t.isActive ? ", active" : ", deactivated"}).`);
    return {
      user: { ...t, name: DELETED_USER_NAME, role: "user" as const,
        isVerified: false, verifiedAt: null, isActive: false },
      message: `${label}'s account has been deleted: name, messages, ` +
        "campaign stories and updates removed, drafts deleted, " +
        "other campaigns archived.",
    };
  }
  if (isDeleted)
    fail(400, "This account has been deleted and cannot be restored or changed.");

  let patch: Partial<Profile>;
  let message: string;
  let detail: string;
  let notice: [string, string, string] | null = null;
  switch (action as AdminUserAction) {
    case "deactivate":
      guardSelfAndLastAdmin("deactivate");
      if (!t.isActive) fail(400, "This account is already deactivated.");
      patch = { isActive: false };
      message = `${adminDisplayName(t.name, t.email)} has been deactivated and can no longer sign in.`;
      detail = "Account deactivated (was active).";
      // Loop 166: the notice row is written even though a
      // deactivated user cannot sign in to read it yet — after a
      // later reactivation they can see when/that it happened,
      // instead of only ever seeing "active again".
      notice = ["account_deactivated", "Your account was deactivated",
        `An admin deactivated your Hopevia account on ` +
        `${nowIso().slice(0, 10)}. If you think this is a mistake, ` +
        "please contact us through the Contact page. This notice " +
        "stays in your notifications so you can read it if your " +
        "account is reactivated."];
      break;
    case "reactivate":
      if (t.isActive) fail(400, "This account is already active.");
      patch = { isActive: true };
      message = `${adminDisplayName(t.name, t.email)} has been reactivated and can sign in again.`;
      detail = "Account reactivated (was deactivated).";
      notice = ["account_reactivated", "Your account is active again",
        "An admin reactivated your Hopevia account. Welcome back!"];
      break;
    case "promote":
      if (t.role === "admin") fail(400, "This user is already an admin.");
      if (!t.isActive)
        fail(400, "Reactivate this account before promoting it to admin.");
      patch = { role: "admin" };
      message = `${adminDisplayName(t.name, t.email)} is now an admin.`;
      detail = "Role changed: user -> admin.";
      notice = ["role_changed", "You are now an admin",
        "An admin promoted your account. You can open the Admin pages now."];
      break;
    case "demote":
      guardSelfAndLastAdmin("demote");
      if (t.role !== "admin") fail(400, "This user is not an admin.");
      patch = { role: "user" };
      message = `${adminDisplayName(t.name, t.email)} is now a regular user.`;
      detail = "Role changed: admin -> user.";
      notice = ["role_changed", "Your admin role was removed",
        "An admin changed your account back to a regular user account."];
      break;
    case "verify": {
      // Loop 170: nobody verifies themselves — the label is a trust
      // signal, so another admin must grant/remove it. A short
      // reason is required and lands in the admin audit log (who +
      // why); it is NOT stored on the public profile row.
      if (t.id === actor.id)
        fail(400, "You cannot change your own verified label. Ask another admin to do it.");
      if (!t.isActive)
        fail(400, "Reactivate this account before changing its verified label.");
      if (t.isVerified) fail(400, "This creator is already verified.");
      const cleanReason = cleanVisibleText(reason);
      if (visibleLength(cleanReason) < 5)
        fail(400, "Please write a short reason for verifying this creator (it is recorded in the admin activity log).");
      if (exceedsCharLimit(cleanReason, 200))
        fail(400, "Verification reason is too long (max 200 characters).");
      patch = { isVerified: true, verifiedAt: nowIso() };
      message = `${adminDisplayName(t.name, t.email)} is now a verified creator.`;
      detail = `Verified creator label added. Reason: ${cleanReason}`;
      notice = ["creator_verified", "You are a verified creator ✓",
        "An admin verified your creator account. The verified label now shows on your campaigns."];
      break;
    }
    case "unverify":
      if (t.id === actor.id)
        fail(400, "You cannot change your own verified label. Ask another admin to do it.");
      if (!t.isActive)
        fail(400, "Reactivate this account before changing its verified label.");
      if (!t.isVerified) fail(400, "This creator is not verified.");
      patch = { isVerified: false, verifiedAt: null };
      message = `Verified label removed from ${adminDisplayName(t.name, t.email)}.`;
      detail = "Verified creator label removed" +
        (t.verifiedAt ? ` (was verified since ${t.verifiedAt.slice(0, 10)}).` : ".");
      notice = ["creator_unverified", "Verified label removed",
        "An admin removed the verified label from your creator account."];
      break;
    default:
      return fail(400, "Unknown action.");
  }

  const user = await be.updateProfile(t.id, patch);
  if (action === "deactivate") be.killSessions(t.id);
  await writeAuditLog(be, actor, action, "user", t.id,
    adminDisplayName(t.name, t.email), detail!);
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
      ...weekBucketLabels(start, end, i === 7),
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

/* ------------- Campaign reports + contact (Loop 162) ------------- *
 * There was no way to flag a wrong campaign and no contact route at
 * all, while the deactivated-account message said "contact the
 * admin". Reporting is signed-in only, one report per user per
 * campaign, never on your own campaign, and only on public campaigns
 * (live/funded/closed — draft/pending/rejected are not public yet and
 * archived is already moderated away). Admins are notified and work
 * the queue at /admin/campaign-reports (dismiss / resolve / archive
 * the campaign). Loop 203: one OPEN report per user per campaign
 * (closed reports do not block a fresh one), closed reports are
 * final, and refund/report decisions join the audit trail. The contact form is public on purpose: a deactivated
 * user cannot sign in, so a signed-in-only form would keep the dead
 * end. Guests give a name + reply email; signed-in senders are
 * identified from their profile. Messages land in admin notifications
 * (no invented support email address anywhere). */

const REPORTABLE_STATUSES = ["live", "funded", "closed"];
export const REPORT_DETAIL_MAX = 500;
export const CONTACT_MESSAGE_MAX = 1000;

export async function reportCampaign(
  token: string, actor: Profile, slug: string, raw: unknown,
): Promise<{ message: string; report: CampaignReport }> {
  const be = backend(token);
  const campaign = await be.getCampaignBySlug(slug);
  if (!campaign) fail(404, "Campaign not found.");
  const c = campaign!;
  // Derived status: an expired live/funded campaign reads closed and
  // stays reportable; the stored status alone would miss that.
  const progress = withProgress(c, await be.listContributions(c.id));
  if (!REPORTABLE_STATUSES.includes(progress.status))
    fail(400, "This campaign cannot be reported.");
  if (c.creatorId === actor.id)
    fail(400, "You cannot report your own campaign. " +
      "You can edit or archive it from My Campaigns.");
  const r = (raw ?? {}) as Record<string, unknown>;
  const reason = typeof r.reason === "string" ? r.reason : "";
  if (!REPORT_REASONS.some((x) => x.value === reason))
    fail(400, "Please choose a reason for this report.");
  const detail = cleanVisibleText(
    typeof r.detail === "string" ? r.detail : "");
  if (exceedsCharLimit(detail, REPORT_DETAIL_MAX))
    fail(400, `Report detail is too long (max ${REPORT_DETAIL_MAX} characters).`);
  // Loop 203: only an OPEN report blocks — a dismissed/resolved one
  // does not silence the reporter against fresh abuse.
  if (await be.findOpenCampaignReport(actor.id, c.id))
    fail(409, "You already have an open report on this campaign. " +
      "An admin will review it.");
  const report: CampaignReport = {
    id: newId(), campaignId: c.id, reporterId: actor.id,
    reason: reason as ReportReason, detail: detail || null,
    status: "open", createdAt: nowIso(),
    reviewedBy: null, reviewedAt: null,
  };
  let saved: CampaignReport;
  try {
    saved = await be.insertCampaignReport(report);
  } catch (e) {
    // Partial-unique (reporter, campaign where open) race: a
    // parallel submit won.
    if (await be.findOpenCampaignReport(actor.id, c.id))
      fail(409, "You already have an open report on this campaign. " +
        "An admin will review it.");
    throw e;
  }
  const reasonLabel = REPORT_REASONS.find((x) => x.value === reason)?.label;
  for (const adminId of await be.listAdminIds()) {
    try {
      await notify(be, adminId, c, "campaign_reported",
        "Campaign reported",
        `“${c.title}” was reported (${reasonLabel}).` +
        (detail ? ` Reporter wrote: ${detail}` : "") +
        " Review it in Admin → Campaign reports.");
    } catch { /* report is saved; the admin queue still shows it */ }
  }
  return {
    message: "Thank you — your report was sent to the admin for review.",
    report: saved!,
  };
}

export async function adminCampaignReports(token: string, actor: Profile) {
  requireAdmin(actor);
  const be = backend(token);
  const [reports, contributions, campaigns] = await Promise.all([
    be.listCampaignReports(), be.listAllContributions(),
    be.listAllCampaigns(),
  ]);
  const byId = new Map(campaigns.map((c) => [c.id, c]));
  // Loop 163: latest completed contributions, so an admin can refund
  // a spam/abuse contribution from the same moderation screen.
  const recentContributions = contributions
    .filter((c) => c.status === "completed")
    .sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt))
    .slice(0, 20)
    .map((c) => ({
      id: c.id, amount: c.amount, createdAt: c.createdAt,
      supporterName: c.isAnonymous ? "Anonymous" : c.supporterName,
      message: c.message,
      campaignTitle: byId.get(c.campaignId)?.title ?? "Campaign removed",
      campaignSlug: byId.get(c.campaignId)?.slug ?? "",
    }));
  return {
    reports,
    openCount: reports.filter((r) => r.status === "open").length,
    recentContributions,
  };
}

export async function adminCampaignReportAction(
  token: string, actor: Profile, reportId: string, action: string,
): Promise<{ message: string }> {
  requireAdmin(actor);
  const be = backend(token);
  const reports = await be.listCampaignReports();
  const report = reports.find((r) => r.id === reportId);
  if (!report) fail(404, "Report not found.");
  const rep0 = report!;
  // Loop 203 Note: a closed report is final. Dismiss/resolve/archive
  // all act on an OPEN report only — no dismiss<->resolve flipping,
  // and archiving via a closed report cannot resurrect it. (The
  // campaign itself can still be archived from the admin campaign
  // list.) Fresh abuse gets a fresh report from the reporter.
  if (rep0.status !== "open")
    fail(409, `This report is already ${rep0.status} and cannot be ` +
      "changed. If the problem happens again, the reporter can " +
      "send a new report.");
  const reasonLabel = REPORT_REASONS.find(
    (x) => x.value === rep0.reason)?.label ?? rep0.reason;
  if (action === "dismiss" || action === "resolve") {
    const status = action === "dismiss" ? "dismissed" : "resolved";
    const updated = await be.updateCampaignReport(reportId, status, actor.id);
    if (!updated)
      fail(409, "This report was just closed by another admin. " +
        "Please refresh to see the latest.");
    // Loop 203 Minor 2: report decisions join the audit trail.
    await writeAuditLog(be, actor,
      action === "dismiss" ? "report_dismiss" : "report_resolve",
      "campaign_report", rep0.id, rep0.campaignTitle,
      `Report (${reasonLabel}) by ${rep0.reporterName} on ` +
      `"${rep0.campaignTitle}" marked ${status}.`);
    return { message: `Report ${status}.` };
  }
  if (action === "archive") {
    // Reuse the existing admin archive path (history + creator and
    // supporter notifications), then close the report as resolved.
    await adminCampaignAction(token, actor, rep0.campaignId, "archive", "");
    const updated = await be.updateCampaignReport(reportId, "resolved", actor.id);
    if (!updated)
      fail(409, "The campaign was archived, but this report was " +
        "just closed by another admin. Please refresh.");
    await writeAuditLog(be, actor, "report_archive",
      "campaign_report", rep0.id, rep0.campaignTitle,
      `Report (${reasonLabel}) by ${rep0.reporterName} on ` +
      `"${rep0.campaignTitle}": campaign archived and report resolved.`);
    return {
      message: "Campaign archived and report resolved. " +
        "The creator and supporters were notified.",
    };
  }
  return fail(400, "Unknown action.");
}

/** Public contact form (Loop 162). Signed-in senders are identified
 * from their profile; guests supply name + reply email. Rate limited
 * per IP because the form is reachable without an account (that is
 * the point: deactivated users cannot sign in). */
export async function contactAdmin(
  token: string | null, actor: Profile | null,
  raw: unknown, ip = "unknown",
): Promise<{ message: string }> {
  requireConfigured();
  const r = (raw ?? {}) as Record<string, unknown>;
  const message = cleanVisibleText(
    typeof r.message === "string" ? r.message : "");
  if (visibleLength(message) < 10)
    fail(400, "Please write a short message (at least 10 characters).");
  if (exceedsCharLimit(message, CONTACT_MESSAGE_MAX))
    fail(400, `Message is too long (max ${CONTACT_MESSAGE_MAX} characters).`);
  let name: string, email: string;
  if (actor) {
    name = cleanSingleLineText(actor.name) || "Hopevia member"; // Loop 192
    email = actor.email;
  } else {
    name = cleanSingleLineText(typeof r.name === "string" ? r.name : ""); // Loop 192
    email = typeof r.email === "string" ? normalizeEmail(r.email) : "";
    if (visibleLength(name) < 2 || exceedsCharLimit(name, 80))
      fail(400, "Please enter your name (2–80 characters).");
    // Loop 203: a guest may not sign as the site team ("Hopevia
    // Admin", "Anonymous", ...) — same reserved-name guard as
    // account/supporter names (Loops 138/202). Signed-in senders
    // keep their profile name untouched.
    if (isReservedDisplayName(name))
      fail(400, "This name is reserved. Please use your own name.");
    if (!isValidEmail(email))
      fail(400, "Please enter a valid email address so the admin can reply.");
  }
  if (recentHits(contactTimes, ip, 3_600_000).length >= CONTACT_MAX_PER_HOUR)
    fail(429, "Too many messages in the last hour. Please wait a little and try again.");
  const be = backend(token ?? "");
  await be.sendContactMessage(name, email, message, !actor);
  const hits = recentHits(contactTimes, ip, 3_600_000);
  hits.push(Date.now());
  contactTimes.set(ip, hits);
  return {
    message: "Thank you — your message was sent to the admin. " +
      `A reply will go to ${email}.`,
  };
}

/* ---------------- Contribution refund (Loop 163) ---------------- *
 * The refunded status, filters, totals and the provider refund()
 * existed, but nothing could trigger a refund. Decision (documented
 * here and in README): the contribution owner OR an admin may refund
 * a completed contribution, on any campaign status — including
 * closed/archived, because a money correction must stay possible
 * after a campaign ends. Totals are derived, so the raised amount,
 * supporter count and supporter wall correct themselves. If the
 * campaign was Funded and the refund drops it below its goal while
 * it is still before its end date (and not closed/archived), it
 * returns Funded -> Live with a status-history entry so it can
 * accept contributions again; closed/archived keep their status.
 * The money step stays inside the payment provider: refund() is
 * called with the stored provider intent id, exactly where a future
 * Stripe provider will issue the real refund. Demo label everywhere:
 * no real money moves. */
export async function refundContribution(
  token: string, actor: Profile, contributionId: string,
) {
  const be = backend(token);
  const contribution = await be.getContributionById(contributionId);
  if (!contribution) {
    // Supabase RLS hides other people's rows, so "not found" for a
    // regular user usually means "not yours" — answer 403 either
    // way (same pattern as campaign update). An admin sees every
    // row, so for an admin a missing id is a plain 404.
    if (actor.role === "admin") fail(404, "Contribution not found.");
    fail(403, "You can only refund your own contribution.");
  }
  const gift = contribution!;
  const isOwner = gift.userId === actor.id;
  if (!isOwner && actor.role !== "admin")
    fail(403, "You can only refund your own contribution.");
  if (gift.status === "refunded")
    fail(409, "This contribution has already been refunded.");
  if (gift.status !== "completed")
    fail(400, "Only a completed contribution can be refunded.");
  const campaign = await be.getCampaignById(gift.campaignId);
  if (!campaign) fail(404, "Campaign not found.");
  const c = campaign!;

  // Provider first (isolated money step), then the record flip. If
  // the provider refuses, nothing in the database has changed.
  const result = await paymentProvider.refund(
    gift.providerIntentId ?? gift.id);
  if (result.status !== "refunded") fail(400, result.message);
  const flipped = await be.markContributionRefunded(gift.id);
  if (!flipped) {
    // A parallel refund won the atomic flip.
    const now = await be.getContributionById(gift.id);
    if (now?.status === "refunded")
      fail(409, "This contribution has already been refunded.");
    fail(400, "This contribution could not be refunded. Please try again.");
  }

  // Loop 203 Minor 2: money corrections join the audit trail —
  // admin refund and owner refund under separate labels, with the
  // amount and campaign. Best-effort like other audit rows.
  await writeAuditLog(be, actor,
    isOwner ? "owner_refund" : "admin_refund",
    "contribution", gift.id, c.title,
    `${isOwner ? "Supporter refunded their own" : "Admin refunded a"} ` +
    `$${gift.amount.toLocaleString("en-US")} contribution to ` +
    `"${c.title}" (demo refund — no real money was returned).`);

  const after = withProgress(c, await be.listContributions(c.id));
  let finalStatus = after.status;
  let revertedToLive = false;
  if (c.status === "funded" && after.raised < c.goalAmount &&
      new Date(c.endDate).getTime() > Date.now()) {
    try {
      const updated = await transition(be, c, "live", actor,
        "A contribution was refunded, so the campaign is below its " +
        "goal again and back to Live.", {}, gift.id);
      finalStatus = updated.status;
      revertedToLive = true;
    } catch {
      // Supabase RLS may block a contributor flipping the campaign
      // row; withProgress derives Live from the totals, and the
      // stored flip happens on the owner/admin's next action.
      finalStatus = "live";
      revertedToLive = true;
    }
  }

  const amountLabel = `$${gift.amount.toLocaleString("en-US")}`;
  const byAdmin = !isOwner;
  // Supporter receipt (also when the admin refunded for them).
  try {
    await notify(be, gift.userId, c, "contribution_refunded",
      "Contribution refunded",
      `Your ${amountLabel} contribution to “${c.title}” was refunded` +
      (byAdmin ? " by the admin" : "") +
      ". Demo refund — no real money was returned. It no longer " +
      "counts in the campaign total.");
  } catch { /* refund itself succeeded */ }
  // Creator hears about it too, unless they are the supporter (no
  // duplicate self-notice) — the supporter receipt above covers them.
  if (c.creatorId !== gift.userId) {
    try {
      await notify(be, c.creatorId, c, "contribution_refunded",
        "A contribution was refunded",
        `A ${amountLabel} contribution to “${c.title}” was refunded` +
        (byAdmin ? " by the admin" : " by the supporter") +
        ". Demo refund — no real money. The campaign total has been " +
        "updated" + (revertedToLive
          ? " and the campaign is Live again, below its goal." : "."));
    } catch { /* refund itself succeeded */ }
  }

  return {
    message: "Demo refund recorded — no real money was returned.",
    contribution: {
      id: gift.id, amount: gift.amount, status: "refunded" as const,
      createdAt: gift.createdAt,
    },
    campaignSlug: c.slug, campaignStatus: finalStatus,
    raised: after.raised, supporters: after.supporters,
    revertedToLive,
  };
}

/* ------------- Supporter message moderation (Loop 191) -------------
 * A support message sits on the public Recent-supporters wall, but
 * nothing could take a wrong/abusive/spam one down — not the admin,
 * not the creator, not even the supporter who wrote it. Now an admin
 * (moderation) or the supporter themselves may remove ONLY the
 * message: amount, supporter count and totals never change, so the
 * money record stays whole. The creator deliberately cannot: hiding
 * criticism of your own campaign is not moderation. An admin hide
 * leaves an audit row and tells the supporter; removing your own
 * message needs neither. */
export async function hideContributionMessage(
  token: string, actor: Profile, contributionId: string,
) {
  const be = backend(token);
  const contribution = await be.getContributionById(contributionId);
  if (!contribution) {
    if (actor.role === "admin") fail(404, "Contribution not found.");
    fail(403, "You can only remove the message on your own contribution.");
  }
  const gift = contribution!;
  const isOwner = gift.userId === actor.id;
  if (!isOwner && actor.role !== "admin")
    fail(403, "Only an admin or the supporter can remove this message.");
  if (!gift.message)
    fail(409, "This contribution has no message to remove.");
  const campaign = await be.getCampaignById(gift.campaignId);
  if (!campaign) fail(404, "Campaign not found.");
  const c = campaign!;
  const cleared = await be.clearContributionMessage(gift.id);
  if (!cleared)
    fail(409, "This contribution has no message to remove.");
  const byAdmin = !isOwner;
  if (byAdmin) {
    await writeAuditLog(be, actor, "hide_message", "contribution",
      gift.id, c.title,
      `Removed the support message on a $${gift.amount} contribution ` +
      `to "${c.title}" (amount and supporter count unchanged).`);
    try {
      await notify(be, gift.userId, c, "support_message_hidden",
        "Your support message was removed",
        `An admin removed the message on your contribution to ` +
        `"${c.title}". Your contribution itself is unchanged and ` +
        "still counts in the campaign total.");
    } catch { /* the removal itself succeeded */ }
  }
  return {
    message: byAdmin
      ? "Support message removed. The contribution and totals are unchanged."
      : "Your message was removed. Your contribution is unchanged.",
    contributionId: gift.id, campaignSlug: c.slug,
  };
}

/* ------------- Owner campaign preview (Loop 191 Note) -------------
 * Draft/pending/rejected/archived campaigns 404 on the public slug
 * for everyone — no leak, but the creator also could not see the
 * real page before submitting. The signed-in creator (or an admin)
 * now gets the same page as a clearly-labelled preview; guests and
 * other users still get the plain 404, and sitemap/Discover/
 * metadata keep using the public repository only. */
export async function getCampaignPreview(token: string | null, slug: string) {
  if (!token || getMode() === "unconfigured") return null;
  let actor: Profile | null = null;
  try { actor = await getActor(token); } catch { return null; }
  if (!actor) return null;
  const be = backend(token);
  const campaign = await be.getCampaignBySlug(slug);
  if (!campaign) return null;
  if (campaign.creatorId !== actor.id && actor.role !== "admin")
    return null;
  if (["live", "funded", "closed"].includes(campaign.status))
    return null; // public page already serves these
  const contributions = await be.listContributions(campaign.id);
  const completed = contributions
    .filter((x) => x.status === "completed")
    .sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt));
  const rows = await be.listUpdates(campaign.id, UPDATES_PAGE_SIZE + 1, 0);
  return {
    campaign: withProgress(campaign, contributions),
    recentSupporters: completed.slice(0, 5).map((x) => {
      const { idempotencyKey: _ik, providerIntentId: _pi, ...row } = x;
      void _ik; void _pi;
      return { ...row, isOrganizer: x.userId === campaign.creatorId };
    }),
    supportersTotal: completed.length,
    updates: rows.slice(0, UPDATES_PAGE_SIZE),
    updatesHasMore: rows.length > UPDATES_PAGE_SIZE,
  };
}

/* --------------------- Settings (Week 4) --------------------- */

export async function updateProfileName(
  token: string, actor: Profile, raw: unknown,
): Promise<{ profile: Profile; message: string }> {
  const parsed = validateProfileName(raw,
    { allowReserved: actor.role === "admin" });
  if ("errors" in parsed) fail(400, parsed.errors.join(" "));
  const { name } = (parsed as { value: { name: string } }).value;
  // Even an admin may not take "Anonymous" (Loop 138) or the deleted
  // account label (Loop 161).
  if (/(^|[^a-z])anonymous([^a-z]|$)/i.test(name) ||
      name.trim().toLowerCase() === DELETED_USER_NAME.toLowerCase())
    fail(400, "This name is reserved. Please use your own name.");
  // Loop 171: lightest write path, still capped against a rename
  // flood (each rename also scrubs past contribution labels).
  rateLimit(settingsTimes, actor.id, SETTINGS_MAX_PER_HOUR,
    "Too many name changes in the last hour. Please wait a little and try again.");
  const profile = await backend(token).updateProfile(actor.id, { name });
  // Demo mode has no separate auth record; Supabase name lives in
  // profiles (the public label), which is what every page reads.
  return {
    profile: { ...profile, email: actor.email },
    message: "Your name has been updated.",
  };
}

/** Change the account email (Loop 160 Note). Current password is
 * required, exactly like a password change, so a hijacked session
 * alone cannot move the account to another inbox. Live mode: Supabase
 * emails a confirmation link to the NEW address and the old email
 * stays the sign-in identity until it is confirmed. Demo mode: the
 * local store is updated directly (uniqueness enforced). */
export async function changeEmail(
  token: string, actor: Profile, raw: unknown,
): Promise<{ message: string; profile: Profile }> {
  requireConfigured();
  const r = (raw ?? {}) as Record<string, unknown>;
  const email = typeof r.email === "string" ? normalizeEmail(r.email) : "";
  const currentPassword =
    typeof r.currentPassword === "string" ? r.currentPassword : "";
  if (!isValidEmail(email)) fail(400, "Please enter a valid email address.");
  if (!currentPassword) fail(400, "Please enter your current password.");
  if (email === normalizeEmail(actor.email))
    fail(400, "That is already your email address.");
  // Loop 214 Minor 1: throttle current-password guessing (see
  // guardCredentialAttempts) before either backend checks it.
  guardCredentialAttempts(actor.id);

  if (getMode() === "demo") {
    const store = getDemoStore();
    const user = store.users.find((u) => u.id === actor.id);
    if (!user) fail(404, "Account not found.");
    if (user!.passwordHash !== hashPassword(currentPassword)) {
      recordCredentialFailure(actor.id);
      fail(400, "Current password is incorrect.");
    }
    if (store.users.some((u) => u.id !== actor.id && normalizeEmail(u.email) === email))
      fail(409, "That email address cannot be used. Please use a different one.");
    const oldEmail = user!.email;
    user!.email = email;
    credentialFailures.delete(actor.id);
    // Loop 214 Minor 2: the account's most important change leaves
    // an in-app record the owner can see (best-effort, like the
    // admin notices — the change itself already succeeded).
    try {
      await notifyUser(backend(token), actor.id,
        "account_email_changed", "Your sign-in email was changed",
        `Your sign-in email was changed from ${oldEmail} to ${email} ` +
        `on ${nowIso().slice(0, 10)}. Other sessions were signed out. ` +
        "If you did not do this, please contact us through the " +
        "Contact page right away.");
    } catch { /* best-effort */ }
    for (const [sessionToken, uid] of store.sessions)
      if (uid === actor.id && sessionToken !== token)
        store.sessions.delete(sessionToken);
    return {
      message: "Email changed (demo mode). Other sessions were signed out. " +
        "Use the new email next time you sign in.",
      profile: publicProfile(user!),
    };
  }

  const check = await supabaseFetch("/auth/v1/token?grant_type=password", {
    method: "POST",
    body: JSON.stringify({ email: actor.email, password: currentPassword }),
  });
  if (!check.ok) {
    recordCredentialFailure(actor.id);
    fail(400, "Current password is incorrect.");
  }
  const { ok, body } = await supabaseFetch("/auth/v1/user", {
    method: "PUT", body: JSON.stringify({ email }),
  }, token);
  if (!ok) {
    const b = (body ?? {}) as Row;
    const msg = str(b.msg) || str(b.message);
    if (/exist|registered|taken|already/i.test(msg))
      fail(409, "That email address cannot be used. Please use a different one.");
    fail(400, msg || "Email could not be changed. Please try again.");
  }
  credentialFailures.delete(actor.id);
  // Loop 214 Minor 2: in-app record of the request. Supabase sends
  // the confirmation link only to the NEW address, so this notice
  // (readable while still signed in with the old email) is the
  // owner's warning if the session was not theirs. Best-effort:
  // on a live database that has not run the updated schema block
  // yet the RPC rejects the new type and the change still stands.
  try {
    await notifyUser(backend(token), actor.id,
      "account_email_changed", "Email change requested",
      `An email change from ${actor.email} to ${email} was ` +
      `requested on ${nowIso().slice(0, 10)}. Your sign-in email ` +
      "changes only after the confirmation link sent to the new " +
      "address is opened. If you did not do this, please contact " +
      "us through the Contact page right away.");
  } catch { /* best-effort */ }
  return {
    message: "Confirmation link sent to your new email. Your sign-in email " +
      "changes only after you open that link; until then keep signing in " +
      "with your current email.",
    profile: actor,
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
  // Loop 214 Minor 1: same current-password throttle as email change.
  guardCredentialAttempts(actor.id);

  if (getMode() === "demo") {
    const store = getDemoStore();
    const user = store.users.find((u) => u.id === actor.id);
    if (!user) fail(404, "Account not found.");
    if (user!.passwordHash !== hashPassword(currentPassword)) {
      recordCredentialFailure(actor.id);
      fail(400, "Current password is incorrect.");
    }
    user!.passwordHash = hashPassword(newPassword);
    credentialFailures.delete(actor.id);
    // Loop 214 Minor 2 (same class): password change also leaves an
    // in-app record. Best-effort.
    try {
      await notifyUser(backend(token), actor.id,
        "account_password_changed", "Your password was changed",
        `Your password was changed on ${nowIso().slice(0, 10)}. ` +
        "Other sessions were signed out. If you did not do this, " +
        "please use Forgot password and contact us through the " +
        "Contact page right away.");
    } catch { /* best-effort */ }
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
  if (!check.ok) {
    recordCredentialFailure(actor.id);
    fail(400, "Current password is incorrect.");
  }
  const { ok, body } = await supabaseFetch("/auth/v1/user", {
    method: "PUT", body: JSON.stringify({ password: newPassword }),
  }, token);
  if (!ok) {
    const b = (body ?? {}) as Row;
    fail(400, str(b.msg) || str(b.message) ||
      "Password could not be changed. Please try again.");
  }
  credentialFailures.delete(actor.id);
  // Loop 214 Minor 2 (same class): in-app record, best-effort.
  try {
    await notifyUser(backend(token), actor.id,
      "account_password_changed", "Your password was changed",
      `Your password was changed on ${nowIso().slice(0, 10)}. ` +
      "Other sessions were signed out. If you did not do this, " +
      "please use Forgot password and contact us through the " +
      "Contact page right away.");
  } catch { /* best-effort */ }
  // Loop 01: revoke other sessions (best-effort — the password change
  // itself already succeeded).
  try {
    await supabaseFetch("/auth/v1/logout?scope=others", { method: "POST" }, token);
  } catch { /* ignore */ }
  return { message: "Password changed. Other sessions were signed out. Use the new password next time you sign in." };
}

/* ------------- Data export + account deletion (Loop 161) ------------- *
 * There was no way to download your data or delete your account, and
 * deleting the auth user in the Supabase dashboard would CASCADE
 * through profiles -> campaigns -> other people's contributions.
 * Deletion here therefore ANONYMISES instead of hard-deleting the
 * profile row: name becomes "Deleted user", supporter labels/messages
 * are scrubbed (amounts stay, so totals never move), drafts are
 * hard-deleted (locked decision), every other campaign is archived
 * (leaves the public site, supporters notified), notifications are
 * removed, and the account can never sign in again. */

export async function exportMyData(token: string, actor: Profile) {
  const be = backend(token);
  const [campaigns, contributions, notifications, filedReports] =
    await Promise.all([
      be.listMine(actor.id),
      be.listContributionsByUser(actor.id),
      // Loop 204 Note: fetch one extra so a cut list is flagged,
      // never silently truncated at 1000.
      be.listNotifications(actor.id, 1001, 0),
      be.listReportsByReporter(actor.id),
    ]);
  // Loop 204 Minor 1: the updates the user wrote on their own
  // campaigns are their data too — export every page of them.
  const campaignUpdates = [];
  for (const c of campaigns) {
    for (let offset = 0; ; offset += 1000) {
      const page = await be.listUpdates(c.id, 1000, offset);
      campaignUpdates.push(
        ...page.map((u) => ({ ...u, campaignTitle: c.title })));
      if (page.length < 1000) break;
    }
  }
  return {
    exportedAt: nowIso(),
    note: "Your Hopevia data: profile, campaigns, campaign updates, " +
      "contributions, reports you filed and notifications. " +
      "Contributions are demo/simulated — no real money moved.",
    profile: actor,
    campaigns: campaigns.map(publicCampaign),
    campaignUpdates,
    contributions: contributions.map(
      ({ idempotencyKey: _k, providerIntentId: _p, ...rest }) => rest),
    filedReports,
    notifications: notifications.slice(0, 1000),
    notificationsTruncated: notifications.length > 1000,
  };
}

async function anonymizeAccount(
  be: Backend, target: Profile, changedBy: Profile,
): Promise<void> {
  const campaigns = await be.listMine(target.id);
  for (const c of campaigns) {
    if (c.status === "draft") {
      await be.deleteCampaign(c.id); // hard delete — locked decision
      continue;
    }
    // Loop 204 Minor 2: remove the creator's own campaign text —
    // every update first, then title/story/image/rejection reason —
    // so "delete" does not leave personal text readable by admins.
    // Amounts, dates and status stay: supporters' records and totals
    // never move. (Schema guard_campaign_update has a matching
    // narrow exception for exactly this scrub-archive write, which
    // pending/closed/archived owner edits otherwise cannot make.)
    for (;;) {
      const page = await be.listUpdates(c.id, 1000, 0);
      if (!page.length) break;
      for (const u of page) await be.deleteUpdate(u.id);
      if (page.length < 1000) break;
    }
    const scrub = {
      title: DELETED_CAMPAIGN_TITLE, story: DELETED_CAMPAIGN_STORY,
      imageUrl: null, rejectionReason: null,
    };
    if (c.status === "archived") {
      await be.updateCampaign(c.id, scrub);
    } else {
      const updated = await transition(be, c, "archived", changedBy,
        "Account deleted — campaign archived.", scrub);
      await notifySupporters(be, updated, "campaign_archived",
        "Campaign archived",
        "A campaign you supported was archived because its creator " +
        "deleted their account. It no longer accepts contributions. " +
        "Your contribution record stays in My Contributions.");
    }
  }
  await be.deleteNotifications(target.id);
  // Name change fires the contribution scrub (demo updateProfile /
  // Supabase sync_supporter_name trigger). Role/verified/active all
  // reset so a deleted admin leaves no privileges behind.
  await be.updateProfile(target.id, {
    name: DELETED_USER_NAME, role: "user",
    isVerified: false, verifiedAt: null, isActive: false,
  });
  be.killSessions(target.id);
  if (getMode() === "demo") {
    const user = getDemoStore().users.find((u) => u.id === target.id);
    if (user) {
      user.email = `deleted-${target.id}@deleted.hopevia.invalid`;
      user.passwordHash = hashPassword(newId() + newId());
    }
  } else {
    // Best-effort with the service-role key (same key Cron uses): ban
    // the auth user and free the original email for a future signup.
    // NEVER delete the auth user — the cascade would wipe campaigns
    // and other people's contributions (see schema.sql warning).
    const serviceKey = serviceRoleKey();
    if (serviceKey) {
      try {
        const { url } = supabaseConfig();
        await fetch(`${url}/auth/v1/admin/users/${target.id}`, {
          method: "PUT",
          headers: {
            apikey: serviceKey,
            Authorization: `Bearer ${serviceKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            ban_duration: "876000h",
            email: `deleted-${target.id}@deleted.hopevia.invalid`,
            email_confirm: true,
          }),
          cache: "no-store",
        });
      } catch { /* profile is already anonymised + deactivated */ }
    }
  }
}

export async function deleteMyAccount(
  token: string, actor: Profile, raw: unknown,
): Promise<{ message: string }> {
  requireConfigured();
  const r = (raw ?? {}) as Record<string, unknown>;
  const currentPassword =
    typeof r.currentPassword === "string" ? r.currentPassword : "";
  if (!currentPassword) fail(400, "Please enter your current password.");
  if (r.confirm !== "DELETE")
    fail(400, "Please type DELETE to confirm account deletion.");
  const be = backend(token);
  if (actor.role === "admin" && (await be.listAdminIds()).length <= 1)
    fail(400, "You are the last active admin — promote another admin " +
      "before deleting your account.");
  if (getMode() === "demo") {
    const user = getDemoStore().users.find((u) => u.id === actor.id);
    if (!user) fail(404, "Account not found.");
    if (user!.passwordHash !== hashPassword(currentPassword))
      fail(400, "Current password is incorrect.");
  } else {
    const check = await supabaseFetch("/auth/v1/token?grant_type=password", {
      method: "POST",
      body: JSON.stringify({ email: actor.email, password: currentPassword }),
    });
    if (!check.ok) fail(400, "Current password is incorrect.");
  }
  await anonymizeAccount(be, actor, actor);
  return {
    message: "Your account has been deleted. Your name, messages, " +
      "campaign stories and updates were removed, draft campaigns " +
      "deleted and other campaigns archived. You have been signed out.",
  };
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
  mode: Mode; closed: number; funded: number; failures?: number;
  note: string;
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
  const serviceKey = serviceRoleKey();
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
  // Loop 199 Minor 2: PostgREST caps one response at 1000 rows, so
  // page through with a stable order — campaigns past the first 1000
  // (and contribution sums past 1000 gifts) were silently skipped.
  const svcAll = async (path: string): Promise<Row[]> => {
    const rows: Row[] = [];
    for (let offset = 0; ; offset += 1000) {
      const page = await svc(
        `${path}&order=id.asc&limit=1000&offset=${offset}`) as Row[];
      rows.push(...page);
      if (page.length < 1000) return rows;
    }
  };
  const open = await svcAll(
    "/rest/v1/campaigns?select=id,status,goal_amount,end_date,creator_id,title" +
    "&status=in.(live,funded)");
  let closed = 0, funded = 0, failures = 0;
  for (const row of open) {
    // Loop 199 Minor 3: one campaign's failure must not stop the
    // rest of the job — count it, note it, move on.
    try {
    const id = str(row.id);
    const expired = new Date(str(row.end_date)).getTime() < Date.now();
    let newStatus: string | null = null;
    if (expired) newStatus = "closed";
    else if (row.status === "live") {
      const gifts = await svcAll(
        `/rest/v1/contributions?select=id,amount&campaign_id=eq.${id}` +
        "&status=eq.completed");
      const raised = gifts.reduce((sum, g) => sum + num(g.amount), 0);
      if (raised >= num(row.goal_amount)) newStatus = "funded";
    }
    if (!newStatus) continue;
    // Loop 199 Note 2: conditional PATCH (Loop 172 pattern) — if an
    // admin archived/closed it since the read, 0 rows come back and
    // the cron leaves their decision alone.
    const patched = await svc(
      `/rest/v1/campaigns?id=eq.${id}&status=eq.${str(row.status)}`, {
        method: "PATCH",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify({ status: newStatus, updated_at: nowIsoStr }),
      }) as Row[];
    if (!Array.isArray(patched) || patched.length === 0) continue;
    try {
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
    } catch (historyError) {
      // Loop 199 Minor 3: status moved but history did not — roll the
      // status back (conditionally) so tomorrow's run retries the
      // whole transition instead of losing history/notification for
      // good. Best-effort: if the rollback also fails, the failure is
      // still counted and reported below.
      try {
        await svc(`/rest/v1/campaigns?id=eq.${id}&status=eq.${newStatus}`, {
          method: "PATCH",
          body: JSON.stringify({
            status: str(row.status), updated_at: nowIsoStr }),
        });
      } catch { /* counted below */ }
      throw historyError;
    }
    if (newStatus === "closed") {
      closed++;
      // Loop 10 / spec 6.1: the owner is told their campaign closed.
      // Service-role insert bypasses RLS (the create_notification RPC
      // whitelist covers the admin-close path, which uses a user token).
      try {
        const gifts = await svcAll(
          `/rest/v1/contributions?select=id,amount,user_id&campaign_id=eq.${id}` +
          "&status=eq.completed");
        const raised = gifts.reduce((sum, g) => sum + num(g.amount), 0);
        await svc("/rest/v1/notifications", {
          method: "POST",
          body: JSON.stringify({
            user_id: str(row.creator_id), campaign_id: id,
            type: "campaign_closed", title: "Campaign closed",
            body: `\u201c${str(row.title)}\u201d reached its end date and is now closed. ` +
              `It raised $${raised.toLocaleString("en-US")} of its ` +
              `$${num(row.goal_amount).toLocaleString("en-US")} goal. ` +
              "Thank you to every supporter.",
          }),
        });
        // Loop 140: supporters hear about the expiry close too
        // (distinct completed contributors, creator excluded).
        const supporterIds = [...new Set(gifts.map((g) => str(g.user_id)))]
          .filter((uid) => uid && uid !== str(row.creator_id));
        for (const uid of supporterIds) {
          try {
            await svc("/rest/v1/notifications", {
              method: "POST",
              body: JSON.stringify({
                user_id: uid, campaign_id: id,
                type: "campaign_closed", title: "Campaign closed",
                body: `\u201c${str(row.title)}\u201d reached its end date and is now ` +
                  "closed. Thank you for supporting it \u2014 your record " +
                  "stays in My Contributions.",
              }),
            });
          } catch { /* best-effort per supporter */ }
        }
      } catch { /* closure persisted; notification is best-effort */ }
    } else funded++;
    } catch { failures++; }
  }
  return {
    mode: "supabase", closed, funded, failures,
    note: `Cron expiry done: ${closed} closed, ${funded} marked funded.` +
      (failures
        ? ` ${failures} campaign(s) failed and will be retried on the ` +
          "next run (lazy expiry still applies on every read)."
        : ""),
  };
}
