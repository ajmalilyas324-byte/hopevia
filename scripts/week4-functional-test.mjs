/**
 * Week 4 functional test — admin metrics/users/reports, settings
 * (name + password), Cron expiry, validation/security hardening.
 * Start a FRESH server in demo mode WITH a cron secret first:
 *   npm run build
 *   DEMO_MODE=true CRON_SECRET=week4-test-secret npm run start -- -p 3100
 *   BASE_URL=http://localhost:3100 CRON_SECRET=week4-test-secret \
 *     node scripts/week4-functional-test.mjs
 * Exits non-zero if any check fails. Exact seed totals assume a fresh
 * server (same convention as the Week 3 suite).
 */
const BASE = process.env.BASE_URL ?? "http://localhost:3100";
const CRON_SECRET = process.env.CRON_SECRET ?? "week4-test-secret";
let passed = 0, failed = 0;
function check(name, cond, extra = "") {
  if (cond) { passed++; console.log(`PASS ${name}`); }
  else { failed++; console.log(`FAIL ${name} ${extra}`); }
}
function client() {
  let cookie = "";
  return async (path, init = {}) => {
    const res = await fetch(`${BASE}${path}`, {
      ...init, redirect: "manual",
      headers: { "Content-Type": "application/json", cookie, ...(init.headers ?? {}) },
    });
    const setCookie = res.headers.get("set-cookie");
    if (setCookie) cookie = setCookie.split(";")[0];
    const text = await res.text();
    let body = null;
    try { body = JSON.parse(text); } catch { body = text; }
    return { status: res.status, body, text, headers: res.headers };
  };
}
const plain = (html) => html.replace(/<!-- -->/g, "");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const stamp = Date.now();
const guest = client(), demo = client(), other = client(), admin = client();
let r;

// --- Guest guards + Cron fail-closed ---
r = await guest("/api/admin/users");
check("guest admin users -> 401", r.status === 401);
r = await guest("/api/admin/reports");
check("guest admin reports -> 401", r.status === 401);
r = await guest("/api/settings", { method: "PATCH", body: JSON.stringify({ name: "Nope" }) });
check("guest settings name -> 401", r.status === 401);
r = await guest("/api/settings/password", { method: "POST", body: "{}" });
check("guest settings password -> 401", r.status === 401);
r = await guest("/api/cron/expire");
check("cron without secret -> 401", r.status === 401);
r = await guest("/api/cron/expire", { headers: { Authorization: "Bearer wrong-secret" } });
check("cron with wrong secret -> 401", r.status === 401);
r = await guest("/api/cron/expire", { headers: { Authorization: `Bearer ${CRON_SECRET}` } });
check("cron with correct secret -> 200 demo, nothing expired yet",
  r.status === 200 && r.body.ok === true && r.body.mode === "demo" && r.body.closed === 0,
  JSON.stringify(r.body));

// --- Security headers ---
r = await guest("/");
check("security headers present (nosniff/DENY/CSP)",
  r.headers.get("x-content-type-options") === "nosniff" &&
  r.headers.get("x-frame-options") === "DENY" &&
  (r.headers.get("content-security-policy") ?? "").includes("frame-ancestors 'none'"));

// --- Non-admin guards ---
r = await demo("/api/auth/login", { method: "POST",
  body: JSON.stringify({ email: "user@hopevia.demo", password: "demo1234" }) });
check("demo user login", r.status === 200);
r = await demo("/api/admin/users");
check("non-admin admin users -> 403", r.status === 403);
r = await demo("/api/admin/reports");
check("non-admin admin reports -> 403", r.status === 403);
r = await demo("/api/admin/users/demo-other", { method: "POST",
  body: JSON.stringify({ action: "deactivate" }) });
check("non-admin user action -> 403", r.status === 403);

// --- Admin metrics + reports (exact seed totals, fresh server) ---
r = await admin("/api/auth/login", { method: "POST",
  body: JSON.stringify({ email: "admin@hopevia.demo", password: "admin1234" }) });
check("admin login", r.status === 200);
r = await admin("/api/admin/overview");
const m = r.body.metrics ?? {};
check("overview metrics: users 4, live 9, pending 1, campaigns 13",
  m.users === 4 && m.live === 9 && m.pending === 1 && m.totalCampaigns === 13,
  JSON.stringify(m));
check("overview metrics: total raised $62,055 (completed only, refunded excluded)",
  m.totalRaised === 62055, JSON.stringify(m));
check("overview metrics: contributions + supporters counted",
  m.contributions > 50 && m.supporters > 20 && m.refunded === 1, JSON.stringify(m));
r = await admin("/api/admin/reports");
const rep = r.body;
check("reports totals match overview metrics",
  rep.totals.totalRaised === m.totalRaised &&
  rep.totals.contributions === m.contributions && rep.totals.users === 4);
check("reports by category sums to total raised",
  rep.byCategory.reduce((s, c) => s + c.raised, 0) === rep.totals.totalRaised &&
  rep.byCategory.length === 6);
const edu = rep.byCategory.find((c) => c.slug === "education");
check("reports education raised $13,050", edu?.raised === 13050, JSON.stringify(edu));
check("reports by week: 8 buckets, within total",
  rep.byWeek.length === 8 &&
  rep.byWeek.reduce((s, w) => s + w.amount, 0) <= rep.totals.totalRaised);
check("reports by status sums to all campaigns",
  rep.byStatus.reduce((s, x) => s + x.count, 0) === 13 &&
  rep.byStatus.find((x) => x.status === "pending")?.count === 1);

// --- Admin users list + filters ---
r = await admin("/api/admin/users");
check("admin users list: 4 seeded users",
  r.status === 200 && r.body.total === 4 && r.body.items.length === 4);
const lena = r.body.items.find((u) => u.id === "demo-other");
check("user row has campaigns/raised/contributed stats",
  lena && lena.campaigns === 1 && typeof lena.raised === "number");
r = await admin("/api/admin/users?search=lena");
check("users search by name", r.body.items.length === 1 && r.body.items[0].id === "demo-other");
r = await admin("/api/admin/users?role=admin");
check("users filter role=admin", r.body.items.length === 1 && r.body.items[0].role === "admin");
r = await admin("/api/admin/users?status=inactive");
check("users filter status=inactive", r.body.items.length === 1 && !r.body.items[0].isActive);
r = await admin("/api/admin/users?search=nobody-matches-this");
check("users search no match -> empty list (empty state data)",
  // Loop 187: total is the FILTERED count now; totalAll keeps the
  // old unfiltered number.
  r.status === 200 && r.body.items.length === 0 && r.body.total === 0
    && r.body.totalAll === 4);

// --- Verify / unverify creator ---
r = await admin("/api/admin/users/demo-other", { method: "POST",
  body: JSON.stringify({ action: "verify", reason: "Known local creator, identity checked" }) });
check("admin verifies creator", r.status === 200 && r.body.user.isVerified === true && !!r.body.user.verifiedAt);
r = await other("/api/auth/login", { method: "POST",
  body: JSON.stringify({ email: "other@hopevia.demo", password: "demo1234" }) });
check("verified user login shows verified", r.body.profile.isVerified === true);
r = await other("/api/notifications");
check("verify notification delivered",
  r.body.items.some((n) => n.type === "creator_verified"));
r = await admin("/api/admin/users/demo-other", { method: "POST",
  body: JSON.stringify({ action: "verify" }) });
check("verify already-verified -> 400", r.status === 400);
r = await admin("/api/admin/users/demo-other", { method: "POST",
  body: JSON.stringify({ action: "unverify" }) });
check("admin removes verified label",
  r.status === 200 && r.body.user.isVerified === false && r.body.user.verifiedAt === null);

// --- Promote / demote ---
r = await admin("/api/admin/users/demo-other", { method: "POST",
  body: JSON.stringify({ action: "promote" }) });
check("admin promotes user to admin", r.status === 200 && r.body.user.role === "admin");
r = await other("/api/admin/overview");
check("promoted user can open admin overview", r.status === 200);
r = await admin("/api/admin/users/demo-other", { method: "POST",
  body: JSON.stringify({ action: "promote" }) });
check("promote already-admin -> 400", r.status === 400);
r = await admin("/api/admin/users/demo-other", { method: "POST",
  body: JSON.stringify({ action: "demote" }) });
check("admin demotes back to user", r.status === 200 && r.body.user.role === "user");
r = await other("/api/admin/overview");
check("demoted user loses admin access -> 403", r.status === 403);

// --- Self-protection (last-admin guard sits behind this + DB trigger) ---
r = await admin("/api/admin/users/demo-admin", { method: "POST",
  body: JSON.stringify({ action: "deactivate" }) });
check("admin cannot deactivate self -> 400", r.status === 400 && /own account/.test(r.body.error));
r = await admin("/api/admin/users/demo-admin", { method: "POST",
  body: JSON.stringify({ action: "demote" }) });
check("admin cannot demote self -> 400", r.status === 400 && /own account/.test(r.body.error));

// --- Deactivate blocks sign-in + existing session; reactivate restores ---
r = await admin("/api/admin/users/demo-other", { method: "POST",
  body: JSON.stringify({ action: "deactivate" }) });
check("admin deactivates user", r.status === 200 && r.body.user.isActive === false);
r = await other("/api/me");
check("deactivated existing session is signed out", r.body.profile === null);
const otherFresh = client();
r = await otherFresh("/api/auth/login", { method: "POST",
  body: JSON.stringify({ email: "other@hopevia.demo", password: "demo1234" }) });
check("deactivated login blocked -> 403", r.status === 403);
r = await admin("/api/admin/users/demo-other", { method: "POST",
  body: JSON.stringify({ action: "promote" }) });
check("promote deactivated -> 400 (reactivate first)", r.status === 400);
r = await admin("/api/admin/users/demo-other", { method: "POST",
  body: JSON.stringify({ action: "deactivate" }) });
check("deactivate already-deactivated -> 400", r.status === 400);
r = await admin("/api/admin/users/demo-other", { method: "POST",
  body: JSON.stringify({ action: "reactivate" }) });
check("admin reactivates user", r.status === 200 && r.body.user.isActive === true);
r = await otherFresh("/api/auth/login", { method: "POST",
  body: JSON.stringify({ email: "other@hopevia.demo", password: "demo1234" }) });
check("reactivated login works again", r.status === 200);
r = await admin("/api/admin/users/demo-other", { method: "POST",
  body: JSON.stringify({ action: "reactivate" }) });
check("reactivate already-active -> 400", r.status === 400);
r = await admin("/api/admin/users/no-such-user", { method: "POST",
  body: JSON.stringify({ action: "verify" }) });
check("unknown user -> 404", r.status === 404);
// Loop 161 added a real admin "delete" (anonymise) action, so the
// unknown-action probe uses a genuinely unknown verb now.
r = await admin("/api/admin/users/demo-other", { method: "POST",
  body: JSON.stringify({ action: "explode" }) });
check("unknown action -> 400", r.status === 400);

// --- Settings: name ---
r = await demo("/api/settings", { method: "PATCH",
  body: JSON.stringify({ name: "  Demo   Creator  " }) });
check("settings name update (whitespace collapsed)",
  r.status === 200 && r.body.profile.name === "Demo Creator");
r = await demo("/api/settings", { method: "PATCH",
  body: JSON.stringify({ name: "Demo Creator Jr" }) });
check("settings name changed", r.status === 200 && r.body.profile.name === "Demo Creator Jr");
r = await demo("/api/me");
check("new name visible in session profile", r.body.profile.name === "Demo Creator Jr");
r = await demo("/api/settings", { method: "PATCH", body: JSON.stringify({ name: "x" }) });
check("settings name too short -> 400", r.status === 400);
r = await demo("/api/settings", { method: "PATCH",
  body: JSON.stringify({ name: "a".repeat(81) }) });
check("settings name too long -> 400", r.status === 400);
await demo("/api/settings", { method: "PATCH",
  body: JSON.stringify({ name: "Demo Creator" }) });

// --- Settings: password (demo-labelled path) ---
r = await demo("/api/settings/password", { method: "POST", body: JSON.stringify({
  currentPassword: "wrong-password", newPassword: "newpass123", confirmPassword: "newpass123" }) });
check("password change wrong current -> 400", r.status === 400);
r = await demo("/api/settings/password", { method: "POST", body: JSON.stringify({
  currentPassword: "demo1234", newPassword: "short", confirmPassword: "short" }) });
check("password change weak new -> 400", r.status === 400);
r = await demo("/api/settings/password", { method: "POST", body: JSON.stringify({
  currentPassword: "demo1234", newPassword: "newpass123", confirmPassword: "different123" }) });
check("password change mismatch -> 400", r.status === 400);
r = await demo("/api/settings/password", { method: "POST", body: JSON.stringify({
  currentPassword: "demo1234", newPassword: "demo1234", confirmPassword: "demo1234" }) });
check("password change same as current -> 400", r.status === 400);
r = await demo("/api/settings/password", { method: "POST", body: JSON.stringify({
  currentPassword: "demo1234", newPassword: "newpass123", confirmPassword: "newpass123" }) });
check("password change succeeds (demo labelled)",
  r.status === 200 && /demo mode/.test(r.body.message), JSON.stringify(r.body));
const relogin = client();
r = await relogin("/api/auth/login", { method: "POST",
  body: JSON.stringify({ email: "user@hopevia.demo", password: "demo1234" }) });
check("old password no longer works -> 401", r.status === 401);
r = await relogin("/api/auth/login", { method: "POST",
  body: JSON.stringify({ email: "user@hopevia.demo", password: "newpass123" }) });
check("new password works", r.status === 200);
r = await relogin("/api/settings/password", { method: "POST", body: JSON.stringify({
  currentPassword: "newpass123", newPassword: "demo1234", confirmPassword: "demo1234" }) });
check("password restored for other suites", r.status === 200);
// Loop 01: password change signs out OTHER sessions — the original
// demo session is now revoked and must sign in again.
r = await demo("/api/me");
check("other session revoked after password change", r.body.profile === null);
r = await demo("/api/auth/login", { method: "POST",
  body: JSON.stringify({ email: "user@hopevia.demo", password: "demo1234" }) });
check("demo re-login after restore", r.status === 200);

// --- Validation hardening ---
r = await guest("/api/auth/signup", { method: "POST", body: JSON.stringify({
  name: "a".repeat(81), email: `long${stamp}@example.com`, password: "hopevia-test-123" }) });
check("signup over-long name -> 400", r.status === 400);
r = await guest("/api/auth/signup", { method: "POST", body: JSON.stringify({
  name: "Long Password", email: `longpw${stamp}@example.com`, password: "p".repeat(73) }) });
check("signup over-long password -> 400", r.status === 400);
r = await demo("/api/campaigns", { method: "POST",
  body: JSON.stringify({ title: "x".repeat(70_000) }) });
check("oversized request body -> 413", r.status === 413, `got ${r.status}`);
r = await demo("/api/campaigns/by-slug/help-maya-nursing-degree/contribute",
  { method: "POST", body: JSON.stringify({ amount: -5 }) });
check("contribute negative amount -> 400", r.status === 400);
r = await demo("/api/campaigns/by-slug/help-maya-nursing-degree/contribute",
  { method: "POST", body: JSON.stringify({ amount: 100001 }) });
check("contribute over demo cap -> 400", r.status === 400);

// --- XSS: user text is escaped on render, never executed ---
const xss = client();
r = await xss("/api/auth/signup", { method: "POST", body: JSON.stringify({
  name: "<img src=x onerror=alert(1)>",
  email: `xss${stamp}@example.com`, password: "hopevia-test-123" }) });
check("xss-named signup accepted as plain text", r.status === 201);
r = await xss("/api/campaigns", { method: "POST", body: JSON.stringify({
  action: "submit",
  title: "<script>alert(1)</script> Books for kids",
  categorySlug: "education", goalAmount: 100,
  endDate: new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 10),
  story: "Week 4 XSS check campaign: books for kids, receipts published in updates for every supporter to see.",
}) });
check("xss-titled campaign submitted", r.status === 201, JSON.stringify(r.body));
const xssCampaign = r.body.campaign;
r = await admin(`/api/admin/campaigns/${xssCampaign.id}`, { method: "POST",
  body: JSON.stringify({ action: "approve" }) });
check("xss campaign approved for render check", r.status === 200);
r = await guest(`/campaigns/${xssCampaign.slug}`);
const html = plain(r.text);
check("campaign page escapes script title (no raw <script>alert)",
  html.includes("&lt;script&gt;alert(1)&lt;/script&gt;") &&
  !html.includes("<script>alert(1)</script>"));
check("campaign page escapes creator name (no raw onerror img)",
  !html.includes("<img src=x onerror=alert(1)>"));
await admin(`/api/admin/campaigns/${xssCampaign.id}`, { method: "POST",
  body: JSON.stringify({ action: "archive" }) });

// --- Cron expiry end-to-end: short-lived live campaign closes ---
r = await demo("/api/campaigns", { method: "POST", body: JSON.stringify({
  action: "submit",
  title: `Week 4 expiry check ${stamp}`,
  categorySlug: "community", goalAmount: 100,
  endDate: new Date(Date.now() + 2500).toISOString(),
  story: "Week 4 expiry check campaign: this live campaign ends in seconds so the daily Cron job can close it.",
}) });
check("short-lived campaign submitted", r.status === 201, JSON.stringify(r.body));
const expiring = r.body.campaign;
r = await admin(`/api/admin/campaigns/${expiring.id}`, { method: "POST",
  body: JSON.stringify({ action: "approve" }) });
check("short-lived campaign approved live", r.status === 200 && r.body.campaign.status === "live");
await sleep(3000);
r = await guest("/api/cron/expire", { headers: { Authorization: `Bearer ${CRON_SECRET}` } });
check("cron closes expired campaign", r.status === 200 && r.body.closed >= 1,
  JSON.stringify(r.body));
r = await demo("/api/campaigns/mine");
const closedRow = r.body.items.find((c) => c.id === expiring.id);
check("expired campaign now Closed with history",
  closedRow?.status === "closed" &&
  closedRow.history.some((h) => h.newStatus === "closed"));
r = await demo(`/api/campaigns/by-slug/${expiring.slug}/contribute`,
  { method: "POST", body: JSON.stringify({ amount: 10 }) });
check("contribute to closed campaign -> 400", r.status === 400);

// --- New pages render ---
for (const path of ["/admin", "/admin/users", "/admin/reports", "/settings"]) {
  r = await guest(path);
  check(`page ${path} renders 200`, r.status === 200);
}

console.log(`\nWeek 4 functional: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
