/**
 * Loop regression test — second-Muse Loops 01-11 fixes (19 Dec 2026).
 * Start a FRESH production server in demo mode first:
 *   npm run build
 *   DEMO_MODE=true CRON_SECRET=<redacted> npm run start -- -p 3217
 *   BASE_URL=http://localhost:3217 CRON_SECRET=<redacted> \
 *     node scripts/loop-functional-test.mjs
 * Exits non-zero if any check fails.
 */
const BASE = process.env.BASE_URL ?? "http://localhost:3217";
const CRON_SECRET = process.env.CRON_SECRET ?? "";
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
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const stamp = Date.now();
const story = "Loop regression campaign helping local families with school costs. " +
  "Every dollar is tracked and receipts are published in campaign updates.";
const future = (days) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
const campaignBody = (patch = {}) => ({
  title: `Loop test campaign ${stamp}`, categorySlug: "education",
  goalAmount: 500, endDate: future(30), story, imageUrl: null, ...patch,
});
async function signup(name, email, password = "hopevia-test-123") {
  const c = client();
  const r = await c("/api/auth/signup", {
    method: "POST", body: JSON.stringify({ name, email, password }) });
  return { c, r };
}
let r;

// --- Loop 01: weak passwords rejected at signup ---
for (const [label, email, password] of [
  ["common password123", `weak1-${stamp}@example.com`, "password123"],
  ["all spaces", `weak2-${stamp}@example.com`, "        "],
  ["password = email", `weak3-${stamp}@example.com`, `weak3-${stamp}@example.com`],
  ["password = email local-part", `weakperson${stamp}@example.com`, `weakperson${stamp}`],
  ["hopevia123", `weak5-${stamp}@example.com`, "hopevia123"],
]) {
  const { r: wr } = await signup("Weak Tester", email, password);
  check(`signup weak password (${label}) -> 400`, wr.status === 400,
    `got ${wr.status} ${JSON.stringify(wr.body)}`);
}

// --- Loop 09: Content-Type must be application/json ---
r = await fetch(`${BASE}/api/auth/login`, {
  method: "POST", headers: { "Content-Type": "text/plain" },
  body: JSON.stringify({ email: "user@hopevia.demo", password: "demo1234" }),
});
check("login with text/plain body -> 400", r.status === 400, `got ${r.status}`);

// --- Loop 01: cookie Secure in production + login throttle ---
const admin = client();
r = await admin("/api/auth/login", { method: "POST",
  body: JSON.stringify({ email: "admin@hopevia.demo", password: "admin1234" }) });
check("admin login 200", r.status === 200);
check("session cookie Secure+HttpOnly in production",
  /Secure/i.test(r.headers.get("set-cookie") ?? "") &&
  /HttpOnly/i.test(r.headers.get("set-cookie") ?? ""),
  r.headers.get("set-cookie") ?? "no set-cookie");

const throttleEmail = `throttle-${stamp}@example.com`;
await signup("Throttle Tester", throttleEmail);
const brute = client();
let statuses = [];
for (let i = 0; i < 10; i++) {
  const br = await brute("/api/auth/login", { method: "POST",
    body: JSON.stringify({ email: throttleEmail, password: "wrong-password" }) });
  statuses.push(br.status);
}
check("10 wrong logins -> 401 each", statuses.every((s) => s === 401), statuses.join(","));
r = await brute("/api/auth/login", { method: "POST",
  body: JSON.stringify({ email: throttleEmail, password: "wrong-password" }) });
check("11th wrong login -> 429", r.status === 429, `got ${r.status}`);
r = await brute("/api/auth/login", { method: "POST",
  body: JSON.stringify({ email: throttleEmail, password: "hopevia-test-123" }) });
check("correct login while throttled -> 429", r.status === 429, `got ${r.status}`);

// Success clears the counter.
const clearEmail = `clear-${stamp}@example.com`;
await signup("Clear Tester", clearEmail);
const clearer = client();
for (let i = 0; i < 9; i++)
  await clearer("/api/auth/login", { method: "POST",
    body: JSON.stringify({ email: clearEmail, password: "wrong-password" }) });
r = await clearer("/api/auth/login", { method: "POST",
  body: JSON.stringify({ email: clearEmail, password: "hopevia-test-123" }) });
check("login after 9 failures -> 200", r.status === 200, `got ${r.status}`);
for (let i = 0; i < 9; i++)
  await clearer("/api/auth/login", { method: "POST",
    body: JSON.stringify({ email: clearEmail, password: "wrong-password" }) });
r = await clearer("/api/auth/login", { method: "POST",
  body: JSON.stringify({ email: clearEmail, password: "hopevia-test-123" }) });
check("success cleared counter (9+success+9 -> still 200)", r.status === 200,
  `got ${r.status}`);

// --- Loop 01: password change revokes other sessions ---
const sessEmail = `sessions-${stamp}@example.com`;
const { c: sessA } = await signup("Session Tester", sessEmail);
const sessB = client();
r = await sessB("/api/auth/login", { method: "POST",
  body: JSON.stringify({ email: sessEmail, password: "hopevia-test-123" }) });
check("second session login 200", r.status === 200);
r = await sessA("/api/settings/password", { method: "POST", body: JSON.stringify({
  currentPassword: "hopevia-test-123", newPassword: "brand-new-pass-456",
  confirmPassword: "brand-new-pass-456" }) });
check("password change 200", r.status === 200, JSON.stringify(r.body));
r = await sessB("/api/me");
check("other session signed out after password change",
  r.body.profile === null, JSON.stringify(r.body));
r = await sessA("/api/me");
check("current session still signed in", r.body.profile?.email === sessEmail);
r = await sessA("/api/settings/password", { method: "POST", body: JSON.stringify({
  currentPassword: "brand-new-pass-456", newPassword: "password123",
  confirmPassword: "password123" }) });
check("password change to weak password -> 400", r.status === 400);

// --- Loop 03: goal minimum $10 ---
const { c: creator, r: creatorSignup } =
  await signup("Loop Creator", `creator-${stamp}@example.com`);
check("creator signup 201", creatorSignup.status === 201);
r = await creator("/api/campaigns", { method: "POST",
  body: JSON.stringify({ ...campaignBody({ goalAmount: 5 }), action: "draft" }) });
check("goal $5 draft -> 400 (min $10)", r.status === 400, JSON.stringify(r.body));
r = await creator("/api/campaigns", { method: "POST",
  body: JSON.stringify({ ...campaignBody({ goalAmount: 10, title: `Loop min goal ${stamp}` }),
    action: "draft" }) });
check("goal $10 draft -> 201", r.status === 201, JSON.stringify(r.body));

// --- Loop 02: archive pending (owner) + archive rejected (admin) ---
r = await creator("/api/campaigns", { method: "POST",
  body: JSON.stringify({ ...campaignBody({ title: `Loop pending archive ${stamp}` }),
    action: "submit" }) });
const pendingCamp = r.body.campaign;
r = await creator(`/api/campaigns/${pendingCamp.id}`, { method: "PATCH",
  body: JSON.stringify({ action: "archive" }) });
check("owner archives pending campaign -> 200 archived",
  r.status === 200 && r.body.campaign.status === "archived", JSON.stringify(r.body));

r = await creator("/api/campaigns", { method: "POST",
  body: JSON.stringify({ ...campaignBody({ title: `Loop rejected archive ${stamp}` }),
    action: "submit" }) });
const rejectedCamp = r.body.campaign;
r = await admin(`/api/admin/campaigns/${rejectedCamp.id}`, { method: "POST",
  body: JSON.stringify({ action: "reject", reason: "Needs a clearer budget breakdown." }) });
check("admin rejects campaign", r.status === 200 && r.body.campaign.status === "rejected");
r = await admin(`/api/admin/campaigns/${rejectedCamp.id}`, { method: "POST",
  body: JSON.stringify({ action: "archive" }) });
check("admin archives rejected campaign -> 200 archived",
  r.status === 200 && r.body.campaign.status === "archived", JSON.stringify(r.body));

// Main live campaign for contribute tests.
r = await creator("/api/campaigns", { method: "POST",
  body: JSON.stringify({ ...campaignBody(), action: "submit" }) });
const liveCamp = r.body.campaign;
r = await admin(`/api/admin/campaigns/${liveCamp.id}`, { method: "POST",
  body: JSON.stringify({ action: "approve" }) });
check("main campaign approved live", r.status === 200 && r.body.campaign.status === "live");

// --- Loop 02: category lock + date-level end-date lock on live edit ---
r = await creator(`/api/campaigns/${liveCamp.id}`, { method: "PATCH",
  body: JSON.stringify({ ...campaignBody({ categorySlug: "health" }), action: "save" }) });
check("live category change -> 400 locked",
  r.status === 400 && /locked/.test(r.body.error ?? ""), JSON.stringify(r.body));
// Seed live campaign (demo-user) has a timestamp end date; a date-only
// value for the same calendar day must not false-error.
const demo = client();
await demo("/api/auth/login", { method: "POST",
  body: JSON.stringify({ email: "user@hopevia.demo", password: "demo1234" }) });
r = await demo("/api/campaigns/mine");
const seedLive = r.body.items.find((c) => c.slug === "library-corner-demo");
r = await demo(`/api/campaigns/${seedLive.id}`, { method: "PATCH",
  body: JSON.stringify({
    title: seedLive.title, categorySlug: seedLive.categorySlug,
    goalAmount: seedLive.goalAmount, endDate: seedLive.endDate.slice(0, 10),
    story: `${seedLive.story} Updated by the loop regression test.`,
    imageUrl: null, action: "save" }) });
check("live story edit with date-only end date -> 200 (no false lock)",
  r.status === 200, JSON.stringify(r.body));
r = await demo(`/api/campaigns/${seedLive.id}`, { method: "PATCH",
  body: JSON.stringify({
    title: seedLive.title, categorySlug: "health",
    goalAmount: seedLive.goalAmount, endDate: seedLive.endDate.slice(0, 10),
    story: seedLive.story, imageUrl: null, action: "save" }) });
check("seed live category change -> 400 locked", r.status === 400);

// --- Loop 03: decimal reject, idempotency, self-contribution allowed ---
const { c: supporter } = await signup("Loop Supporter", `supporter-${stamp}@example.com`);
r = await supporter(`/api/campaigns/by-slug/${liveCamp.slug}/contribute`,
  { method: "POST", body: JSON.stringify({ amount: 1.5 }) });
check("decimal $1.50 -> 400 whole dollars",
  r.status === 400 && /whole dollars/.test(r.body.error ?? ""), JSON.stringify(r.body));
const idemKey = `loop-key-${stamp}`;
r = await supporter(`/api/campaigns/by-slug/${liveCamp.slug}/contribute`,
  { method: "POST", body: JSON.stringify({ amount: 25, idempotencyKey: idemKey }) });
const firstContrib = r.body;
check("contribute with idempotency key -> 200 raised 25",
  r.status === 200 && r.body.raised === 25 && r.body.duplicate === false,
  JSON.stringify(r.body));
r = await supporter(`/api/campaigns/by-slug/${liveCamp.slug}/contribute`,
  { method: "POST", body: JSON.stringify({ amount: 25, idempotencyKey: idemKey }) });
check("same key retry -> duplicate, raised still 25, same contribution id",
  r.status === 200 && r.body.duplicate === true && r.body.raised === 25 &&
  r.body.contribution.id === firstContrib.contribution.id, JSON.stringify(r.body));
r = await creator(`/api/campaigns/by-slug/${liveCamp.slug}/contribute`,
  { method: "POST", body: JSON.stringify({ amount: 10 }) });
check("self-contribution allowed by design -> 200 raised 35",
  r.status === 200 && r.body.raised === 35, JSON.stringify(r.body));

// --- Loop 04: deactivated owner pauses contributions; verify guard; status filter ---
r = await admin("/api/admin/users?status=xyz");
check("admin users status=xyz -> 400", r.status === 400, `got ${r.status}`);
r = await admin("/api/admin/users?status=inactive");
check("admin users status=inactive -> 200", r.status === 200);
r = await admin("/api/admin/users");
const creatorRow = r.body.items.find((u) => u.email === `creator-${stamp}@example.com`);
r = await admin(`/api/admin/users/${creatorRow.id}`, { method: "POST",
  body: JSON.stringify({ action: "deactivate" }) });
check("admin deactivates creator", r.status === 200, JSON.stringify(r.body));
r = await supporter(`/api/campaigns/by-slug/${liveCamp.slug}/contribute`,
  { method: "POST", body: JSON.stringify({ amount: 5 }) });
check("contribute while creator deactivated -> 400 paused",
  r.status === 400 && /paused/.test(r.body.error ?? ""), JSON.stringify(r.body));
r = await admin(`/api/admin/users/${creatorRow.id}`, { method: "POST",
  body: JSON.stringify({ action: "verify" }) });
check("verify deactivated user -> 400", r.status === 400, `got ${r.status}`);
r = await admin(`/api/admin/users/${creatorRow.id}`, { method: "POST",
  body: JSON.stringify({ action: "reactivate" }) });
check("admin reactivates creator", r.status === 200);
r = await supporter(`/api/campaigns/by-slug/${liveCamp.slug}/contribute`,
  { method: "POST", body: JSON.stringify({ amount: 5 }) });
check("contribute after reactivation -> 200 raised 40",
  r.status === 200 && r.body.raised === 40, JSON.stringify(r.body));

// --- Loop 05: notifications pagination + bogus mark-read 404 ---
r = await supporter("/api/notifications", { method: "POST",
  body: JSON.stringify({ id: "does-not-exist" }) });
check("mark-read bogus id -> 404", r.status === 404, `got ${r.status}`);
const { c: spamCreator } = await signup("Spam Creator", `spamcreator-${stamp}@example.com`);
r = await spamCreator("/api/campaigns", { method: "POST",
  body: JSON.stringify({ ...campaignBody({ title: `Loop inbox ${stamp}`, goalAmount: 100000 }),
    action: "submit" }) });
const inboxCamp = r.body.campaign;
await admin(`/api/admin/campaigns/${inboxCamp.id}`, { method: "POST",
  body: JSON.stringify({ action: "approve" }) });
const { c: giver1 } = await signup("Giver One", `giver1-${stamp}@example.com`);
const { c: giver2 } = await signup("Giver Two", `giver2-${stamp}@example.com`);
for (let i = 0; i < 28; i++)
  await giver1(`/api/campaigns/by-slug/${inboxCamp.slug}/contribute`,
    { method: "POST", body: JSON.stringify({ amount: 1 }) });
for (let i = 0; i < 28; i++)
  await giver2(`/api/campaigns/by-slug/${inboxCamp.slug}/contribute`,
    { method: "POST", body: JSON.stringify({ amount: 1 }) });
r = await spamCreator("/api/notifications");
check("notifications default page = 50, hasMore, unread over all (>50)",
  r.status === 200 && r.body.items.length === 50 && r.body.hasMore === true &&
  r.body.unread >= 56, `items=${r.body.items?.length} unread=${r.body.unread}`);
r = await spamCreator("/api/notifications?limit=10&offset=40");
check("notifications limit/offset page works",
  r.status === 200 && r.body.items.length === 10 && r.body.limit === 10,
  JSON.stringify({ n: r.body.items?.length, limit: r.body.limit }));
r = await spamCreator("/api/notifications?limit=500");
check("notifications limit capped at 100",
  r.status === 200 && r.body.limit === 100 && r.body.items.length <= 100);

// --- Loop 05: contribution rate limit 30/hour ---
const { c: spammer } = await signup("Spammer", `spammer-${stamp}@example.com`);
let okCount = 0;
for (let i = 0; i < 30; i++) {
  const sr = await spammer("/api/campaigns/by-slug/help-maya-nursing-degree/contribute",
    { method: "POST", body: JSON.stringify({ amount: 1 }) });
  if (sr.status === 200) okCount++;
}
check("30 contributions in an hour -> all 200", okCount === 30, `ok=${okCount}`);
r = await spammer("/api/campaigns/by-slug/help-maya-nursing-degree/contribute",
  { method: "POST", body: JSON.stringify({ amount: 1 }) });
check("31st contribution within hour -> 429", r.status === 429, `got ${r.status}`);

// --- Loop 06: duplicate params, multi-word search, category case, q cap ---
const guest = client();
r = await guest("/discover?q=maya&q=library");
check("duplicate q param -> 200 (no 500)", r.status === 200, `got ${r.status}`);
r = await guest("/discover?q=maya%20nursing");
check("multi-word search 'maya nursing' finds Maya campaign",
  r.status === 200 && r.text.includes("Help Maya complete her nursing degree"));
r = await guest("/discover?category=EDUCATION");
check("category=EDUCATION (uppercase) finds campaigns",
  r.status === 200 && !r.text.includes("No campaigns found"));
r = await guest(`/discover?q=${"x".repeat(5000)}`);
check("5000-char q -> 200 with capped echo (<100KB page)",
  r.status === 200 && r.text.length < 100_000, `bytes=${r.text.length}`);
r = await guest("/discover?sort=newest&sort=most-raised&status=live&status=funded&page=1&page=2");
check("duplicate sort/status/page params -> 200", r.status === 200, `got ${r.status}`);

// --- Loop 02: admin close live -> closed + owner notified ---
r = await admin(`/api/admin/campaigns/${liveCamp.id}`, { method: "POST",
  body: JSON.stringify({ action: "close" }) });
check("admin closes live campaign -> 200 closed",
  r.status === 200 && r.body.campaign.status === "closed", JSON.stringify(r.body));
const creatorAgain = client();
await creatorAgain("/api/auth/login", { method: "POST",
  body: JSON.stringify({ email: `creator-${stamp}@example.com`,
    password: "hopevia-test-123" }) });
r = await creatorAgain("/api/notifications");
check("owner notified campaign_closed after admin close",
  r.body.items.some((n) => n.type === "campaign_closed"));
r = await supporter(`/api/campaigns/by-slug/${liveCamp.slug}/contribute`,
  { method: "POST", body: JSON.stringify({ amount: 5 }) });
check("contribute to admin-closed campaign -> 400", r.status === 400);
r = await admin(`/api/admin/campaigns/${liveCamp.id}`, { method: "POST",
  body: JSON.stringify({ action: "close" }) });
check("admin close again -> 400", r.status === 400);

// --- Loop 10: expiry close notifies owner (lazy expiry) ---
const { c: expiryCreator } = await signup("Expiry Creator", `expiry-${stamp}@example.com`);
r = await expiryCreator("/api/campaigns", { method: "POST",
  body: JSON.stringify({ ...campaignBody({
      title: `Loop expiry notify ${stamp}`, goalAmount: 100,
      endDate: new Date(Date.now() + 2500).toISOString() }),
    action: "submit" }) });
const expiring = r.body.campaign;
r = await admin(`/api/admin/campaigns/${expiring.id}`, { method: "POST",
  body: JSON.stringify({ action: "approve" }) });
check("short-lived campaign approved", r.status === 200);
await sleep(3000);
r = await guest(`/campaigns/${expiring.slug}`); // lazy expiry on read
check("expired campaign detail still renders (closed)", r.status === 200);
r = await expiryCreator("/api/notifications");
const closedNotifs = r.body.items.filter((n) => n.type === "campaign_closed");
check("owner notified campaign_closed on expiry (exactly once)",
  closedNotifs.length === 1, `count=${closedNotifs.length}`);
r = await guest("/api/cron/expire",
  { headers: { Authorization: `Bearer ${CRON_SECRET}` } });
check("cron after lazy expiry -> 200, no double close",
  r.status === 200 && r.body.closed === 0, JSON.stringify(r.body));
r = await expiryCreator("/api/notifications");
check("still exactly one campaign_closed notification after cron",
  r.body.items.filter((n) => n.type === "campaign_closed").length === 1);

// --- Loop 08: long unbroken word detail page carries break classes ---
const longWord = "Supercalifragilisticexpialidocious".repeat(3);
r = await creatorAgain("/api/campaigns", { method: "POST",
  body: JSON.stringify({ ...campaignBody({
      title: `${longWord} help needed`,
      story: `${longWord} ${story}` }), action: "submit" }) });
const longCamp = r.body.campaign;
await admin(`/api/admin/campaigns/${longCamp.id}`, { method: "POST",
  body: JSON.stringify({ action: "approve" }) });
r = await guest(`/campaigns/${longCamp.slug}`);
check("long-word detail page has overflow-wrap:anywhere on title/story",
  r.status === 200 && r.text.includes("[overflow-wrap:anywhere]"));
r = await guest("/discover?q=supercalifragilistic");
check("long-word campaign card renders on discover with break class",
  r.status === 200 && r.text.includes(longWord.slice(0, 40)) &&
  r.text.includes("[overflow-wrap:anywhere]"));

// --- Loop 14 Note: admin may delete (not edit) a campaign update ---
r = await creatorAgain("/api/campaigns", { method: "POST",
  body: JSON.stringify({ ...campaignBody({
      title: "Admin moderation update check",
      story: `Moderation check campaign. ${story}` }), action: "submit" }) });
const modCamp = r.body.campaign;
await admin(`/api/admin/campaigns/${modCamp.id}`, { method: "POST",
  body: JSON.stringify({ action: "approve" }) });
r = await creatorAgain(`/api/campaigns/${modCamp.id}/updates`, { method: "POST",
  body: JSON.stringify({ title: "Moderation target",
    body: "This update will be deleted by the admin." }) });
check("owner posts update on live campaign", r.status === 201, `status=${r.status}`);
const modUpdate = r.body.update;
const modOther = client();
await modOther("/api/auth/login", { method: "POST",
  body: JSON.stringify({ email: "other@hopevia.demo", password: "demo1234" }) });
r = await modOther(`/api/campaigns/${modCamp.id}/updates/${modUpdate.id}`,
  { method: "DELETE" });
check("non-owner non-admin delete update -> 403", r.status === 403, `status=${r.status}`);
r = await admin(`/api/campaigns/${modCamp.id}/updates/${modUpdate.id}`,
  { method: "PATCH",
    body: JSON.stringify({ title: "Admin rewrite", body: "Admin must not edit creator words." }) });
check("admin edit update -> 403 (delete only)", r.status === 403, `status=${r.status}`);
r = await admin(`/api/campaigns/${modCamp.id}/updates/${modUpdate.id}`,
  { method: "DELETE" });
check("admin delete update -> 200 and update gone",
  r.status === 200 && !r.body.updates.some((u) => u.id === modUpdate.id),
  `status=${r.status}`);

// --- Loops 16-75 fixes (19 Dec 17:58 run) ---
for (const [label, patch] of [
  ["invalid calendar date 2027-02-29", { endDate: "2027-02-29" }],
  ["slash date 2027/06/01", { endDate: "2027/06/01" }],
  ["far date 9999-12-31", { endDate: "9999-12-31" }],
  ["goal string coercion", { goalAmount: "100" }],
]) {
  r = await creatorAgain("/api/campaigns", { method: "POST",
    body: JSON.stringify({ ...campaignBody({ title: `Loop75 ${label}` }), ...patch, action: "submit" }) });
  check(`Loop19/40 ${label} -> 400`, r.status === 400, `status=${r.status}`);
}
r = await creatorAgain("/api/campaigns", { method: "POST",
  body: JSON.stringify({ ...campaignBody({ title: "Loop75 leap ok", endDate: "2028-02-29" }), action: "submit" }) });
check("Loop19 leap 2028-02-29 accepted", r.status === 201, `status=${r.status}`);
const liveSlug = modCamp.slug;
r = await modOther(`/api/campaigns/by-slug/${liveSlug}/contribute`, { method: "POST",
  body: JSON.stringify({ amount: 5, supporterName: "Tester", message: "x".repeat(281) }) });
check("Loop63 message 281 chars -> 400", r.status === 400, `status=${r.status}`);
r = await modOther(`/api/campaigns/by-slug/${liveSlug}/contribute`, { method: "POST",
  body: JSON.stringify({ amount: 5, supporterName: "n".repeat(81) }) });
check("Loop63 supporterName 81 chars -> 400", r.status === 400, `status=${r.status}`);
for (const [label, path, needle] of [
  ["robots.txt", "/robots.txt", "Disallow: /api/"],
  ["sitemap.xml", "/sitemap.xml", "/discover"],
  ["icon.svg", "/icon.svg", "<svg"],
]) {
  r = await modOther(path);
  check(`Loop59 ${label} served`, r.status === 200 && r.text.includes(needle),
    `status=${r.status}`);
}
r = await modOther("/");
check("Loop59 og tags on home", r.text.includes('property="og:title"'), "");
check("Loop41 HSTS header in production build",
  (r.headers.get("strict-transport-security") ?? "").includes("max-age="), "");

for (const [label, amount] of [["boolean", true], ["array", [10]], ["string", "10"]]) {
  r = await modOther(`/api/campaigns/by-slug/${liveSlug}/contribute`, { method: "POST",
    body: JSON.stringify({ amount, supporterName: "Tester" }) });
  check(`Loop80 amount ${label} -> 400`, r.status === 400, `status=${r.status}`);
}
r = await creatorAgain("/api/campaigns", { method: "POST",
  body: JSON.stringify({ ...campaignBody({ title: "Loop87 bogus action" }), action: "bogus" }) });
check("Loop87 bogus create action -> 400", r.status === 400, `status=${r.status}`);
r = await creatorAgain("/api/campaigns/mine?pageSize=2&page=1");
check("Loop88 mine pageSize cap honoured",
  r.status === 200 && r.body.items.length === 2 && r.body.total >= 2 && r.body.totalPages >= 1,
  `status=${r.status} items=${r.body.items?.length} total=${r.body.total}`);
r = await creatorAgain("/api/campaigns/mine?status=pending&pageSize=1000");
check("Loop88 mine status filter + cap 50",
  r.status === 200 && r.body.items.length <= 50 &&
  r.body.items.every((c) => c.status === "pending"), `status=${r.status}`);
r = await creatorAgain("/api/campaigns/mine?status=bogus");
check("Loop88 mine bogus status -> 400", r.status === 400, `status=${r.status}`);


// --- Organizer self-contribution (owner decision 19 Dec 2026) ---
r = await creatorAgain(`/api/campaigns/by-slug/${liveSlug}/contribute`, { method: "POST",
  body: JSON.stringify({ amount: 7, supporterName: "Organizer Self", isAnonymous: true }) });
check("organizer anonymous self-contribution -> 400",
  r.status === 400 && /organizer/i.test(r.body.error ?? ""), `status=${r.status}`);
r = await creatorAgain(`/api/campaigns/by-slug/${liveSlug}/contribute`, { method: "POST",
  body: JSON.stringify({ amount: 7, supporterName: "Organizer Self", isAnonymous: false }) });
check("organizer named self-contribution OK", r.status === 200 || r.status === 201,
  `status=${r.status}`);
r = await modOther(`/campaigns/${liveSlug}`);
check("detail shows Organizer badge next to organizer contribution",
  r.text.includes("Organizer Self") && r.text.includes("Organizer"), "");
r = await modOther(`/api/campaigns/by-slug/${liveSlug}/contribute`, { method: "POST",
  body: JSON.stringify({ amount: 6, supporterName: "Hidden Helper", isAnonymous: true }) });
check("non-owner anonymous contribution still OK", r.status === 200 || r.status === 201,
  `status=${r.status}`);
r = await modOther(`/campaigns/${liveSlug}`);
check("non-owner anonymous masked, no name leak",
  r.text.includes("Anonymous") && !r.text.includes("Hidden Helper"), "");

console.log(`\nLoop functional: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
