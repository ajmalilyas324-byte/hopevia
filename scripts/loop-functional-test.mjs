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
let signupIpSeq = 0;
async function signup(name, email, password = "hopevia-test-123") {
  const c = client();
  // Loop 171: signup is capped per IP, so each test account signs up
  // from its own address, like separate real users would.
  signupIpSeq += 1;
  const ip = `10.171.${Math.floor(signupIpSeq / 250)}.${signupIpSeq % 250}`;
  const r = await c("/api/auth/signup", {
    method: "POST", headers: { "x-forwarded-for": ip },
    body: JSON.stringify({ name, email, password }) });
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
r = await admin(`/api/admin/users?search=creator-${stamp}@example.com`);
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
check("non-owner non-admin delete update -> 404 (Loop194)", r.status === 404, `status=${r.status}`);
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
// Fresh creator: creatorAgain has already used the Loop171 hourly
// submit cap (5) by this point in the suite.
const { c: leapCreator } = await signup("Leap Creator",
  `leap-${stamp}@example.com`);
r = await leapCreator("/api/campaigns", { method: "POST",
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

// --- Loop 115: 404 wording / api JSON / /campaigns redirect ---
r = await modOther("/this-page-does-not-exist-xyz");
check("Loop115 generic 404 says Page not found",
  r.status === 404 && r.text.includes("Page not found") && !r.text.includes("Campaign not found"),
  `status=${r.status}`);
r = await modOther("/campaigns/no-such-campaign-xyz");
check("Loop115 campaign 404 says Campaign not found",
  r.status === 404 && r.text.includes("Campaign not found"), `status=${r.status}`);
r = await modOther("/api/this-route-does-not-exist-xyz");
check("Loop115 unknown api route JSON 404",
  r.status === 404 && r.body?.error === "Not found", `status=${r.status}`);
r = await modOther("/campaigns");
check("Loop115 /campaigns redirects to discover",
  (r.status === 307 || r.status === 308) &&
  (r.headers.get("location") ?? "").includes("/discover"), `status=${r.status}`);

// --- Loop 116: share image / theme-color / manifest / icons ---
r = await modOther("/");
check("Loop116 og:image + twitter:image + theme-color on home",
  r.text.includes('property="og:image"') && r.text.includes("/og-image.png") &&
  r.text.includes('name="twitter:image"') && r.text.includes('name="theme-color"'), "");
r = await modOther(`/campaigns/${liveSlug}`);
check("Loop116 og:image on campaign page",
  r.text.includes('property="og:image"') && r.text.includes("/og-image.png"), "");
r = await modOther("/manifest.webmanifest");
check("Loop116 manifest served with icons",
  r.status === 200 && r.text.includes("icon-512.png") && r.text.includes("theme_color"),
  `status=${r.status}`);
for (const asset of ["/og-image.png", "/icon-192.png", "/icon-512.png", "/apple-icon.png"]) {
  r = await modOther(asset);
  check(`Loop116 ${asset} 200`, r.status === 200, `status=${r.status}`);
}


// --- Loop 117: campaign image URL renders + strict https validation ---
{
  const { c: imgCreator } = await signup("Image Tester", `img-${stamp}@example.com`);
  for (const [label, imageUrl] of [
    ["http", "http://example.com/x.jpg"],
    ["credentials", "https://user:pass@example.com/x.jpg"],
    ["quote-breakout", 'https://example.com/x.jpg"><svg'],
    ["javascript", "javascript:alert(1)"],
  ]) {
    r = await imgCreator("/api/campaigns", { method: "POST",
      body: JSON.stringify({ ...campaignBody({ imageUrl }), action: "draft" }) });
    check(`Loop117 image URL ${label} -> 400`, r.status === 400, `got ${r.status}`);
  }
  const imgUrl = `https://example.com/hopevia-loop117-${stamp}.jpg`;
  r = await imgCreator("/api/campaigns", { method: "POST",
    body: JSON.stringify({ ...campaignBody({ title: `Loop117 image campaign ${stamp}`, imageUrl: imgUrl }), action: "submit" }) });
  check("Loop117 https image campaign submitted", r.status === 201, `got ${r.status}`);
  const imgCamp = r.body.campaign;
  r = await admin(`/api/admin/campaigns/${imgCamp.id}`, { method: "POST",
    body: JSON.stringify({ action: "approve" }) });
  check("Loop117 image campaign approved live", r.status === 200, `got ${r.status}`);
  r = await modOther(`/campaigns/${imgCamp.slug}`);
  check("Loop117 detail page renders <img> with the image URL",
    r.text.includes("<img") && r.text.includes(imgUrl), "");
  r = await modOther(`/discover?q=${encodeURIComponent("Loop117 image campaign")}`);
  check("Loop117 discover card renders the image URL",
    r.text.includes(imgUrl), "");
}

// --- Loop 118: ShareButton cancel / copy-fail / demo-label copy ---
{
  const { readFileSync } = await import("node:fs");
  const shareSrc = readFileSync(new URL("../components/ShareButton.tsx", import.meta.url), "utf8");
  check("Loop118 share cancel (AbortError) does not copy",
    shareSrc.includes('name === "AbortError") return'), "");
  check("Loop118 execCommand false -> copy failed",
    shareSrc.includes('if (!document.execCommand("copy")) throw'), "");
  check("Loop118 clipboard copy carries demo label + copied role=status",
    shareSrc.includes("writeText(copyText)") && shareSrc.includes("ta.value = copyText") &&
    shareSrc.includes('role="status" className="sr-only">Link copied'), "");
}

// --- Loop 119: Enter-key forms / aria-pressed / name+autocomplete ---
{
  const { readFileSync } = await import("node:fs");
  const src = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
  const panel = src("components/ContributePanel.tsx");
  const form = src("components/CampaignForm.tsx");
  const updates = src("components/CampaignUpdates.tsx");
  check("Loop119 contribute/campaign/update flows are <form onSubmit> with submit button",
    panel.includes("<form onSubmit=") && panel.includes('<button type="submit"') &&
    form.includes("<form className=") && updates.includes("<form className=") &&
    updates.includes('<button type="submit"'), "");
  check("Loop119 CampaignForm Enter = Save (submit-for-review stays type=button)",
    form.includes('submit(locked ? "save" : "draft")') &&
    form.includes('onClick={() => submit("submit")}'), "");
  check("Loop119 quick amount aria-pressed + supporter autoComplete=name",
    panel.includes("aria-pressed={!custom && amount === q}") &&
    panel.includes('autoComplete="name"'), "");
  check("Loop119 name attrs on auth/settings, branding type=url, users type=search",
    src("components/AuthForm.tsx").includes('name="email"') &&
    src("components/AuthForm.tsx").includes('name="password"') &&
    src("app/settings/page.tsx").includes('name="current-password"') &&
    src("app/admin/branding/page.tsx").includes('type="url"') &&
    src("app/admin/users/page.tsx").includes('type="search"'), "");
}

// --- Loop 120: end-date timezone / daysLeftLabel / aria-valuenow cap ---
{
  const { readFileSync } = await import("node:fs");
  const src = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
  check("Loop120 end date formatted with timeZone UTC (my-campaigns + admin)",
    src("app/my-campaigns/page.tsx").includes('timeZone: "UTC"') &&
    src("app/admin/page.tsx").includes('timeZone: "UTC"') &&
    new Date("2027-01-20T23:59:59.000Z").toLocaleDateString("en-US",
      { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" }) === "January 20, 2027", "");
  const labelFiles = ["components/CampaignCard.tsx", "components/ContributePanel.tsx",
    "components/CampaignForm.tsx", "app/my-campaigns/page.tsx", "app/admin/page.tsx",
    "app/dashboard/page.tsx"];
  check("Loop120 daysLeftLabel used in all six places, no raw 'days left' left",
    src("lib/progress.ts").includes('"1 day left"') &&
    labelFiles.every((f) => src(f).includes("daysLeftLabel(") && !src(f).includes("} days left")), "");
  check("Loop120 aria-valuenow capped at 100 (card/panel/dashboard)",
    src("components/CampaignCard.tsx").includes("aria-valuenow={Math.min(100, campaign.percent)}") &&
    src("components/ContributePanel.tsx").includes("aria-valuenow={Math.min(100, percent)}") &&
    src("app/dashboard/page.tsx").includes("aria-valuenow={Math.min(100, c.percent)}"), "");
}


// --- Loop 121: whole-dollar goal + percent capped at 99 until funded ---
{
  const { c: moneyCreator } = await signup("Money Creator", `money-${stamp}@example.com`);
  r = await moneyCreator("/api/campaigns", { method: "POST",
    body: JSON.stringify({ ...campaignBody({ goalAmount: 10.5, title: `Loop decimal goal ${stamp}` }),
      action: "draft" }) });
  check("Loop121 decimal goal $10.50 -> 400 whole dollars",
    r.status === 400 && JSON.stringify(r.body).includes("whole dollars"), JSON.stringify(r.body));
  r = await moneyCreator("/api/campaigns", { method: "POST",
    body: JSON.stringify({ ...campaignBody({ goalAmount: 1000, title: `Loop percent cap ${stamp}` }),
      action: "submit" }) });
  const pctCamp = r.body.campaign;
  await admin(`/api/admin/campaigns/${pctCamp.id}`, { method: "POST",
    body: JSON.stringify({ action: "approve" }) });
  const { c: pctGiver } = await signup("Percent Giver", `pct-${stamp}@example.com`);
  r = await pctGiver(`/api/campaigns/by-slug/${pctCamp.slug}/contribute`,
    { method: "POST", body: JSON.stringify({ amount: 995 }) });
  check("Loop121 $995 of $1,000 shows 99% (not 100) until funded",
    r.status === 200 && r.body.percent === 99 && r.body.status === "live", JSON.stringify(r.body));
  r = await pctGiver(`/api/campaigns/by-slug/${pctCamp.slug}/contribute`,
    { method: "POST", body: JSON.stringify({ amount: 5 }) });
  check("Loop121 reaching goal shows 100% funded",
    r.status === 200 && r.body.percent === 100 && r.body.status === "funded", JSON.stringify(r.body));
}

// --- Loop 122: slug accents / non-Latin fallback / suffix + retry ---
{
  const { c: slugCreator } = await signup("Slug Creator", `slug-${stamp}@example.com`);
  r = await slugCreator("/api/campaigns", { method: "POST",
    body: JSON.stringify({ ...campaignBody({ title: "École pour tous les enfants" }),
      action: "draft" }) });
  check("Loop122 accented title slug keeps the letter (ecole-...)",
    r.status === 201 && r.body.campaign.slug.startsWith("ecole-pour-tous-les-enfants-"),
    JSON.stringify(r.body.campaign?.slug));
  r = await slugCreator("/api/campaigns", { method: "POST",
    body: JSON.stringify({ ...campaignBody({ title: "میرے گاؤں کا اسکول" }), action: "draft" }) });
  check("Loop122 Urdu title slug falls back to category-campaign + 10-char suffix",
    r.status === 201 && /^education-campaign-[0-9a-f]{10}$/.test(r.body.campaign.slug),
    JSON.stringify(r.body.campaign?.slug));
  const { readFileSync } = await import("node:fs");
  const svc = readFileSync(new URL("../lib/server/service.ts", import.meta.url), "utf8");
  check("Loop122 slug collision retries with fresh suffix (demo + unique index)",
    svc.includes("duplicate slug") && svc.includes("attempt < 4") &&
    svc.includes("slice(0, 10)"), "");
}

// --- Loop 123: campaign form autosave survives refresh/navigation ---
{
  const { readFileSync } = await import("node:fs");
  const form = readFileSync(new URL("../components/CampaignForm.tsx", import.meta.url), "utf8");
  check("Loop123 form autosaves to localStorage and restores on mount",
    form.includes("hopevia-campaign-draft:new") &&
    form.includes("hopevia-campaign-draft:${existing.id}") &&
    form.includes("localStorage.getItem(storageKey)") &&
    form.includes("localStorage.setItem(storageKey") &&
    form.includes("restored from this device"), "");
  check("Loop123 autosave cleared on successful save and when untouched",
    (form.match(/localStorage\.removeItem\(storageKey\)/g) ?? []).length >= 2, "");
  check("Loop123 locked goal/end/category never restored over approved values",
    form.includes("if (!locked) {") && form.includes("setGoal(g)"), "");
}

// --- Loop 124: no-JS message + storage-blocked theme toggle ---
{
  const guest = client();
  const home = await guest("/");
  check("Loop124 noscript message server-rendered (no stuck Loading)",
    home.text.includes("<noscript>") &&
    home.text.includes("signing in") && home.text.includes("JavaScript turned on"), "");
  const { readFileSync } = await import("node:fs");
  const toggle = readFileSync(new URL("../components/ThemeToggle.tsx", import.meta.url), "utf8");
  check("Loop124 theme toggle storage access wrapped in try/catch",
    toggle.includes("try { saved = window.localStorage.getItem(KEY); }") &&
    toggle.includes("try { window.localStorage.setItem(KEY"), "");
}

// --- Loop 125: dir="auto" on user-written text (Urdu/RTL) ---
{
  const { readFileSync } = await import("node:fs");
  const files = ["app/campaigns/[slug]/page.tsx", "components/CampaignCard.tsx",
    "components/CampaignUpdates.tsx", "components/CampaignForm.tsx",
    "components/ContributePanel.tsx", "components/AuthForm.tsx",
    "app/my-campaigns/page.tsx", "app/admin/page.tsx", "app/dashboard/page.tsx",
    "app/my-contributions/page.tsx", "app/notifications/page.tsx"];
  const missing = files.filter((f) =>
    !readFileSync(new URL(`../${f}`, import.meta.url), "utf8").includes('dir="auto"'));
  check("Loop125 dir=auto on title/story/updates/names/messages + inputs",
    missing.length === 0, missing.join(","));
  const guest = client();
  const discover = await guest("/discover");
  check("Loop125 discover cards render dir=auto titles",
    discover.text.includes('dir="auto"'), "");
}

// --- Loop 126: reduced-motion / print / forced-colors ---
{
  const { readFileSync } = await import("node:fs");
  const css = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");
  check("Loop126 reduced-motion: smooth scroll + transitions off",
    css.includes("@media (prefers-reduced-motion: reduce)") &&
    css.includes("scroll-behavior: auto") &&
    css.includes("transition-duration: 0.01ms"), "");
  check("Loop126 print: light vars forced, chrome + search hidden",
    css.includes("@media print") &&
    css.includes("--color-page: #ffffff") &&
    css.includes('nav[aria-label="Mobile"]') &&
    css.includes('form[role="search"]'), "");
  check("Loop126 forced-colors: progress fill stays visible",
    css.includes("@media (forced-colors: active)") &&
    css.includes('[role="progressbar"] > *') &&
    css.includes("background: Highlight"), "");
  const guest = client();
  const discover = await guest("/discover");
  check("Loop126 discover search form carries role=search",
    discover.text.includes('role="search"'), "");
}



// --- Loop 127: multi-tab auth/theme sync + logged-in auth redirect ---
{
  const { readFileSync } = await import("node:fs");
  const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
  check("Loop127 notifyAuthChanged writes hopevia-auth for other tabs",
    read("lib/client/api.ts").includes('localStorage.setItem("hopevia-auth"'), "");
  const header = read("components/Header.tsx");
  check("Loop127 header listens for storage + refreshes",
    header.includes('e.key !== "hopevia-auth"') &&
    header.includes('window.addEventListener("storage", onStorage)') &&
    header.includes("router.refresh()"), "");
  const toggle = read("components/ThemeToggle.tsx");
  check("Loop127 theme follows other tab without reload",
    toggle.includes("e.key !== KEY") &&
    toggle.includes('window.addEventListener("storage", onStorage)'), "");
  check("Loop127 signed-in /login+/signup redirect away from form",
    read("components/AuthForm.tsx").includes("if (me.profile) router.replace(next)"), "");
}

// --- Loop 128: offline message + offline fallback page ---
{
  const { readFileSync } = await import("node:fs");
  const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
  check("Loop128 fetch failure becomes a plain connection message",
    read("lib/client/api.ts").includes(
      "Connection problem — check your internet and try again."), "");
  const sw = read("public/sw.js");
  check("Loop128 service worker network-first, caches only offline page",
    sw.includes('const OFFLINE_URL = "/offline.html"') &&
    sw.includes("cache.add(OFFLINE_URL)") &&
    sw.includes('event.request.mode !== "navigate"') &&
    !sw.includes("cache.addAll"), "");
  const guest = client();
  const offline = await guest("/offline");
  check("Loop128 /offline page renders",
    offline.status === 200 && offline.text.includes("You are offline"), `${offline.status}`);
  const swRes = await guest("/sw.js");
  check("Loop128 /sw.js served", swRes.status === 200, `${swRes.status}`);
}

// --- Loop 129: stale edit copy must not silently overwrite a newer save ---
{
  const { c: tabUser } = await signup("Loop129 User", `loop129-${stamp}@example.com`);
  let rr = await tabUser("/api/campaigns", { method: "POST",
    body: JSON.stringify({ ...campaignBody({ title: `Loop129 original ${stamp}` }),
      action: "draft" }) });
  const camp = rr.body.campaign;
  const v0 = camp.updatedAt;
  // Tab 1 saves a new title with the loaded version -> 200.
  rr = await tabUser(`/api/campaigns/${camp.id}`, { method: "PATCH",
    body: JSON.stringify({ ...campaignBody({ title: `Loop129 tab1 title ${stamp}` }),
      action: "save", expectedUpdatedAt: v0 }) });
  check("Loop129 fresh-version save -> 200", rr.status === 200, JSON.stringify(rr.body));
  const v1 = rr.body.campaign.updatedAt;
  // Tab 2 (stale copy, old title + old version) edits only the story -> 409,
  // and tab 1's title must survive.
  rr = await tabUser(`/api/campaigns/${camp.id}`, { method: "PATCH",
    body: JSON.stringify({ ...campaignBody({
      title: `Loop129 original ${stamp}`,
      story: story + " Tab two story edit that must not overwrite." }),
      action: "save", expectedUpdatedAt: v0 }) });
  check("Loop129 stale save -> 409 changed somewhere else",
    rr.status === 409 && /changed somewhere else/.test(rr.body.error ?? ""),
    `${rr.status} ${JSON.stringify(rr.body)}`);
  rr = await tabUser(`/api/campaigns/${camp.id}`);
  check("Loop129 newer title survives stale save attempt",
    rr.body.campaign.title === `Loop129 tab1 title ${stamp}` &&
    rr.body.campaign.updatedAt === v1, JSON.stringify(rr.body.campaign?.title));
  // Stale submit-for-review is blocked the same way.
  rr = await tabUser(`/api/campaigns/${camp.id}`, { method: "PATCH",
    body: JSON.stringify({ ...campaignBody({ title: `Loop129 original ${stamp}` }),
      action: "submit", expectedUpdatedAt: v0 }) });
  check("Loop129 stale submit -> 409", rr.status === 409, `${rr.status}`);
  // Malformed version -> 400, never ignored.
  rr = await tabUser(`/api/campaigns/${camp.id}`, { method: "PATCH",
    body: JSON.stringify({ ...campaignBody(), action: "save",
      expectedUpdatedAt: "not-a-date" }) });
  check("Loop129 malformed expectedUpdatedAt -> 400", rr.status === 400, `${rr.status}`);
  // Stale delete blocked; fresh delete works.
  rr = await tabUser(`/api/campaigns/${camp.id}?expectedUpdatedAt=${
    encodeURIComponent(v0)}`, { method: "DELETE" });
  check("Loop129 stale delete -> 409", rr.status === 409, `${rr.status}`);
  rr = await tabUser(`/api/campaigns/${camp.id}?expectedUpdatedAt=${
    encodeURIComponent(v1)}`, { method: "DELETE" });
  check("Loop129 fresh delete -> 200", rr.status === 200, `${rr.status}`);
  // Form + updates UI actually send the version.
  const { readFileSync } = await import("node:fs");
  const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
  check("Loop129 campaign form sends expectedUpdatedAt + reload-latest",
    read("components/CampaignForm.tsx").includes(
      "expectedUpdatedAt: existing.updatedAt") &&
    read("components/CampaignForm.tsx").includes("Reload latest version"), "");
  check("Loop129 update edit sends its version",
    read("components/CampaignUpdates.tsx").includes(
      "expectedUpdatedAt: editingVersion"), "");
  check("Loop129 Supabase update is version-guarded (atomic)",
    read("lib/server/service.ts").includes("&updated_at=eq."), "");
}

// --- Loop 130: header fits 320/280px + text zoom (no side scroll) ---
{
  const { readFileSync } = await import("node:fs");
  const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
  const header = read("components/Header.tsx");
  check("Loop130 header wraps instead of overflowing sideways",
    header.includes("flex-wrap items-center justify-between"), "");
  check("Loop130 site name hides under 360px, logo stays, link labelled",
    header.includes("hidden min-w-0 max-w-24 truncate") &&
    header.includes("min-[360px]:block") &&
    header.includes("home`}"), "");
  check("Loop130 small-screen paddings/icons tightened",
    header.includes("px-2 py-3 min-[360px]:px-3") &&
    read("components/ThemeToggle.tsx").includes("px-2 text-sm"), "");
}

// --- Loop 131: next= backslash open redirect closed ---
{
  const { readFileSync } = await import("node:fs");
  const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
  const safe = read("lib/safe-next.ts");
  check("Loop131 backslash next rejected",
    safe.includes('raw.includes("\\\\")'), "");
  check("Loop131 next parsed against dummy origin, origin must match",
    safe.includes("new URL(raw, DUMMY_ORIGIN)") &&
    safe.includes("url.origin !== DUMMY_ORIGIN"), "");
  check("Loop131 /api and auth pages never a landing",
    safe.includes('path.startsWith("/api/")') &&
    safe.includes('path === "/login"') &&
    safe.includes('path === "/signup"'), "");
  check("Loop131 AuthForm uses safeNextPath (login + signup + cross-link)",
    read("components/AuthForm.tsx").includes(
      "const next = safeNextPath(params.get(\"next\"));"), "");
}


// --- Loop 132: campaign create idempotency (no duplicate on retry) ---
{
  const { c: dupUser } = await signup("Loop132 User", `loop132-${stamp}@example.com`);
  const key = `loop132-key-${stamp}`;
  const payload = { ...campaignBody({ title: `Loop132 duplicate test ${stamp}` }),
    action: "draft", idempotencyKey: key };
  const [a, b] = await Promise.all([
    dupUser("/api/campaigns", { method: "POST", body: JSON.stringify(payload) }),
    dupUser("/api/campaigns", { method: "POST", body: JSON.stringify(payload) }),
  ]);
  check("Loop132 parallel same-key create -> same campaign id",
    a.status === 201 && b.status === 201 &&
    a.body.campaign.id === b.body.campaign.id,
    `${a.status}/${b.status} ${a.body.campaign?.id} ${b.body.campaign?.id}`);
  let rr = await dupUser("/api/campaigns", { method: "POST",
    body: JSON.stringify(payload) });
  check("Loop132 sequential retry -> original campaign, no duplicate",
    rr.status === 201 && rr.body.campaign.id === a.body.campaign.id,
    `${rr.status} ${JSON.stringify(rr.body.campaign?.id)}`);
  check("Loop132 idempotency key never in create response",
    !("idempotencyKey" in (rr.body.campaign ?? {})), JSON.stringify(rr.body.campaign));
  rr = await dupUser("/api/campaigns/mine?pageSize=50");
  const copies = (rr.body.items ?? []).filter(
    (c) => c.title === `Loop132 duplicate test ${stamp}`);
  check("Loop132 My Campaigns holds exactly one copy + no key leak",
    copies.length === 1 && !("idempotencyKey" in copies[0]),
    `copies=${copies.length}`);
  // Different key = intentional second similar campaign still allowed.
  rr = await dupUser("/api/campaigns", { method: "POST",
    body: JSON.stringify({ ...payload, idempotencyKey: `${key}-second` }) });
  check("Loop132 different key creates a second campaign",
    rr.status === 201 && rr.body.campaign.id !== a.body.campaign.id,
    `${rr.status}`);
  // Same key under a different creator is a different campaign.
  const { c: otherUser } = await signup("Loop132 Other", `loop132b-${stamp}@example.com`);
  rr = await otherUser("/api/campaigns", { method: "POST",
    body: JSON.stringify(payload) });
  check("Loop132 same key, other creator -> own campaign",
    rr.status === 201 && rr.body.campaign.id !== a.body.campaign.id,
    `${rr.status}`);
  // Submit-for-review retry: one pending campaign, one pending history row.
  const submitPayload = { ...campaignBody({ title: `Loop132 submit test ${stamp}` }),
    action: "submit", idempotencyKey: `${key}-submit` };
  const s1 = await dupUser("/api/campaigns", { method: "POST",
    body: JSON.stringify(submitPayload) });
  const s2 = await dupUser("/api/campaigns", { method: "POST",
    body: JSON.stringify(submitPayload) });
  check("Loop132 submit retry -> same pending campaign",
    s1.body.campaign.id === s2.body.campaign.id &&
    s2.body.campaign.status === "pending",
    `${s1.body.campaign?.id} ${s2.body.campaign?.id} ${s2.body.campaign?.status}`);
  rr = await dupUser("/api/campaigns/mine?pageSize=50");
  const submitted = (rr.body.items ?? []).find(
    (c) => c.id === s1.body.campaign.id);
  check("Loop132 submit retry writes no duplicate history",
    (submitted?.history ?? []).filter((h) => h.newStatus === "pending").length === 1,
    JSON.stringify(submitted?.history));
  // Malformed key -> 400, never silently ignored.
  rr = await dupUser("/api/campaigns", { method: "POST",
    body: JSON.stringify({ ...payload, idempotencyKey: 12345 }) });
  check("Loop132 malformed idempotencyKey -> 400", rr.status === 400, `${rr.status}`);
  const { readFileSync } = await import("node:fs");
  const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
  check("Loop132 form sends key + keeps it in autosave",
    read("components/CampaignForm.tsx").includes(
      "idempotencyKey: idempotencyKey.current") &&
    read("components/CampaignForm.tsx").includes(
      "if (!existing && key) idempotencyKey.current = key;"), "");
  check("Loop132 schema unique (creator_id, idempotency_key) + anon revoke",
    read("supabase/schema.sql").includes("campaigns_idempotency_idx") &&
    read("supabase/schema.sql").includes(
      "revoke select (idempotency_key) on public.campaigns from anon;"), "");
  check("Loop132 campaign reads select explicit columns (no key)",
    !read("lib/server/service.ts").includes('"select=*,categories') &&
    !read("lib/data/repository.ts").includes("campaigns?select=*"), "");
}

// --- Loop 133: amount typing (e-notation / Arabic digits) ---
{
  const { readFileSync } = await import("node:fs");
  const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
  const panel = read("components/ContributePanel.tsx");
  check("Loop133 custom amount is text+numeric, digits normalized",
    panel.includes('id="custom-amount"') && panel.includes('type="text"') &&
    panel.includes("normalizeAmountDigits(e.target.value)"), "");
  check("Loop133 button shows the amount being sent",
    panel.includes("Contribute ${formatUSD(shownAmount)}"), "");
  check("Loop133 no Number(custom) e-notation path",
    !panel.includes("Number(custom)"), "");
  const form = read("components/CampaignForm.tsx");
  check("Loop133 goal digits-only (no Number(goal))",
    !form.includes("Number(goal)") && form.includes("parseWholeDollars(goal)"), "");
  const helper = read("lib/amount-input.ts");
  check("Loop133 helper converts Arabic-Indic digits, rejects e-notation",
    helper.includes("0x0660") && helper.includes("0x06f0") &&
    helper.includes("/^\\d+$/"), "");
}

// --- Loop 134: branding main-colour contrast guard ---
{
  for (const light of ["#ffffff", "#ffff00", "#eeeeee"]) {
    r = await admin("/api/admin/branding", { method: "POST",
      body: JSON.stringify({ siteName: "Hopevia", tagline: "Small help. Big change.",
        primaryColor: light, logoUrl: null }) });
    check(`Loop134 light colour ${light} -> 400`, r.status === 400,
      `got ${r.status} ${JSON.stringify(r.body)}`);
  }
  r = await admin("/api/admin/branding", { method: "POST",
    body: JSON.stringify({ siteName: "Hopevia", tagline: "Small help. Big change.",
      primaryColor: "#009688", logoUrl: null }) });
  check("Loop134 default colour still saves 200", r.status === 200,
    `got ${r.status} ${JSON.stringify(r.body)}`);
  const { readFileSync } = await import("node:fs");
  const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
  check("Loop134 guard is 4.5:1 + sanitize fallback + live page warning",
    read("lib/branding.ts").includes("MIN_BRAND_CONTRAST = 4.5") &&
    read("lib/server/branding.ts").includes("contrastWithWhite(raw.primaryColor)") &&
    read("app/admin/branding/page.tsx").includes("This colour is too light"), "");
}


// --- Loop 135: story/update/message links + admin paragraphs ---
{
  const { c: linkCreator } = await signup("Loop135 Creator", `loop135-${stamp}@example.com`);
  let rr = await linkCreator("/api/campaigns", { method: "POST",
    body: JSON.stringify({ ...campaignBody({
      title: `Loop135 link test ${stamp}`,
      story: "First paragraph with a report (see https://example.com/report).\n\n" +
        "Second paragraph: www.example.com/help or madad@example.com. " +
        "Never javascript:alert(1) as a link. " + story }),
      action: "submit" }) });
  const linkCamp = rr.body.campaign;
  rr = await admin(`/api/admin/campaigns/${linkCamp.id}`, { method: "POST",
    body: JSON.stringify({ action: "approve" }) });
  check("Loop135 campaign approved live", rr.status === 200, `status=${rr.status}`);
  rr = await linkCreator(`/api/campaigns/${linkCamp.id}/updates`, { method: "POST",
    body: JSON.stringify({ title: "Report published",
      body: "Full report: https://example.com/report.pdf — thank you." }) });
  check("Loop135 owner posts update with link", rr.status === 201, `status=${rr.status}`);
  const { c: linkGiver } = await signup("Loop135 Giver", `loop135g-${stamp}@example.com`);
  rr = await linkGiver(`/api/campaigns/by-slug/${linkCamp.slug}/contribute`,
    { method: "POST", body: JSON.stringify({ amount: 10,
      message: "See www.example.com/thanks for photos" }) });
  check("Loop135 contribution with message link -> 200", rr.status === 200,
    `status=${rr.status} ${JSON.stringify(rr.body)}`);
  const page = await client()(`/campaigns/${linkCamp.slug}`);
  check("Loop135 story https link clickable, bracket/period outside href",
    page.text.includes('href="https://example.com/report"'), "");
  check("Loop135 www link + email become https/mailto anchors",
    page.text.includes('href="https://www.example.com/help"') &&
    page.text.includes('href="mailto:madad@example.com"'), "");
  check("Loop135 update + supporter message links clickable",
    page.text.includes('href="https://example.com/report.pdf"') &&
    page.text.includes('href="https://www.example.com/thanks"'), "");
  check("Loop135 javascript: never becomes a link, links open safely",
    !page.text.includes('href="javascript:') &&
    page.text.includes('rel="noopener noreferrer nofollow ugc"'), "");
  const { readFileSync } = await import("node:fs");
  const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
  check("Loop135 admin story keeps paragraphs (whitespace-pre-line)",
    read("app/admin/page.tsx").includes(
      'whitespace-pre-line break-words [overflow-wrap:anywhere] leading-relaxed text-muted"><LinkedText'), "");
  check("Loop135 form says plain text + preview shows the story",
    read("components/CampaignForm.tsx").includes("Plain text — leave a blank line") &&
    read("components/CampaignForm.tsx").includes("Your story will appear here"), "");
}

// --- Loop 136/137: stale search box + public payload allowlist ---
{
  const { readFileSync } = await import("node:fs");
  const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
  check("Loop136 search box remounts when q changes (no stale word)",
    read("app/discover/page.tsx").includes('key={params.q ?? ""}'), "");
  const disc = await client()("/discover?q=Maya&sort=newest");
  check("Loop136 box shows the URL word when q is set",
    disc.text.includes('value="Maya"'), "");
  const discPlain = await client()("/discover");
  check("Loop136 box empty without q",
    !discPlain.text.includes('value="Maya"'), "");
  check("Loop137 panel takes an allowlisted public type only",
    read("lib/types.ts").includes("PublicCampaignPanel") &&
    read("components/ContributePanel.tsx").includes("campaign: PublicCampaignPanel") &&
    read("app/campaigns/[slug]/page.tsx").includes("Allowlist only (Loop 137)"), "");
  const slugMatch = discPlain.text.match(/\/campaigns\/([a-z0-9-]+)/);
  const detail = await client()(`/campaigns/${slugMatch[1]}`);
  check("Loop137 guest detail payload has no rejectionReason/idempotencyKey",
    detail.status === 200 &&
    !detail.text.includes("rejectionReason") &&
    !detail.text.includes("idempotencyKey"), `status=${detail.status}`);
}

// --- Loop 138: reserved names + rename updates past contributions ---
{
  let rr = await client()("/api/auth/signup", { method: "POST",
    body: JSON.stringify({ name: "Hopevia Admin",
      email: `loop138a-${stamp}@example.com`, password: "loop138pass" }) });
  check("Loop138 signup 'Hopevia Admin' -> 400 reserved", rr.status === 400,
    `status=${rr.status} ${JSON.stringify(rr.body)}`);
  const { c: giver } = await signup("Purana Naam138",
    `loop138g-${stamp}@example.com`);
  rr = await giver("/api/settings", { method: "PATCH",
    body: JSON.stringify({ name: "Anonymous" }) });
  check("Loop138 rename to Anonymous -> 400", rr.status === 400, `status=${rr.status}`);
  rr = await giver("/api/settings", { method: "PATCH",
    body: JSON.stringify({ name: "hopevia-admin" }) });
  check("Loop138 rename to hopevia-admin -> 400", rr.status === 400, `status=${rr.status}`);
  // Contribute with profile name, then rename: old entry follows.
  const disc = await client()("/discover?status=live");
  const slug = disc.text.match(/\/campaigns\/([a-z0-9-]+)/)[1];
  rr = await giver(`/api/campaigns/by-slug/${slug}/contribute`,
    { method: "POST", body: JSON.stringify({ amount: 15 }) });
  check("Loop138 contribute with profile name -> 200", rr.status === 200,
    `status=${rr.status} ${JSON.stringify(rr.body)}`);
  rr = await giver(`/api/campaigns/by-slug/${slug}/contribute`,
    { method: "POST", body: JSON.stringify({ amount: 5,
      supporterName: "Anonymous" }) });
  check("Loop138 named contribution as Anonymous -> 400", rr.status === 400,
    `status=${rr.status}`);
  rr = await giver(`/api/campaigns/by-slug/${slug}/contribute`,
    { method: "POST", body: JSON.stringify({ amount: 5,
      supporterName: "Custom Label138" }) });
  check("Loop138 custom supporter name -> 200", rr.status === 200, `status=${rr.status}`);
  rr = await giver("/api/settings", { method: "PATCH",
    body: JSON.stringify({ name: "Naya Naam138" }) });
  check("Loop138 rename ok", rr.status === 200, `status=${rr.status}`);
  const mine = await giver("/api/contributions/mine");
  const names = (mine.body.contributions ?? mine.body.items ?? [])
    .map((x) => x.supporterName);
  check("Loop138 past contribution renamed, custom name kept",
    names.includes("Naya Naam138") && names.includes("Custom Label138") &&
    !names.includes("Purana Naam138"), JSON.stringify(names));
  const detail = await client()(`/campaigns/${slug}`);
  check("Loop138 guest detail shows new name, not old",
    detail.text.includes("Naya Naam138") &&
    !detail.text.includes("Purana Naam138"), "");
}

// --- Loop 139: invisible / bidi characters cannot fake visible text ---
{
  const ZWSP = "\u200b", ZWNJ = "\u200c", WJ = "\u2060", RLO = "\u202e";
  let rr = await client()("/api/auth/signup", { method: "POST",
    body: JSON.stringify({ name: ZWSP.repeat(6),
      email: `loop139a-${stamp}@example.com`, password: "loop139pass" }) });
  check("Loop139 signup ZWSP-only name -> 400", rr.status === 400,
    `status=${rr.status} ${JSON.stringify(rr.body)}`);
  const { c: bidiUser, r: bidiSignup } = await signup(
    `Ali${RLO}nimdA139`, `loop139b-${stamp}@example.com`);
  check("Loop139 signup bidi name stored stripped",
    bidiSignup.status === 201 &&
    bidiSignup.body.profile.name === "AlinimdA139",
    `status=${bidiSignup.status} name=${JSON.stringify(bidiSignup.body.profile?.name)}`);
  rr = await bidiUser("/api/settings", { method: "PATCH",
    body: JSON.stringify({ name: ZWNJ + WJ }) });
  check("Loop139 rename to ZWNJ+WJ only -> 400", rr.status === 400,
    `status=${rr.status}`);

  const { c: creator139 } = await signup("Creator139",
    `loop139c-${stamp}@example.com`);
  rr = await creator139("/api/campaigns", { method: "POST",
    body: JSON.stringify({ ...campaignBody({ title: ZWSP.repeat(10) }),
      action: "submit" }) });
  check("Loop139 ZWSP-only title -> 400", rr.status === 400,
    `status=${rr.status} ${JSON.stringify(rr.body)}`);
  rr = await creator139("/api/campaigns", { method: "POST",
    body: JSON.stringify({ ...campaignBody({
        title: `Loop139 padded story ${stamp}`,
        story: "x" + ZWSP.repeat(60) }), action: "submit" }) });
  check("Loop139 ZWSP-padded story (1 visible char) -> 400",
    rr.status === 400, `status=${rr.status} ${JSON.stringify(rr.body)}`);
  rr = await creator139("/api/campaigns", { method: "POST",
    body: JSON.stringify({ ...campaignBody({
        title: `Madad${RLO}nimdA139 test ${stamp}` }), action: "draft" }) });
  check("Loop139 bidi title stored stripped",
    rr.status === 201 && !rr.body.campaign.title.includes(RLO) &&
    rr.body.campaign.title.includes("MadadnimdA139"),
    `status=${rr.status} title=${JSON.stringify(rr.body.campaign?.title)}`);
  rr = await creator139("/api/campaigns", { method: "POST",
    body: JSON.stringify({ ...campaignBody({
        title: `می${ZWNJ}خواهم مدد ${stamp}` }), action: "draft" }) });
  check("Loop139 interior Urdu ZWNJ preserved in title",
    rr.status === 201 && rr.body.campaign.title.includes(ZWNJ),
    `status=${rr.status} title=${JSON.stringify(rr.body.campaign?.title)}`);
}

// --- Loop 140: supporter notifications + archived contribution link ---
{
  const ZWSP = "\u200b", RLO = "\u202e";
  const { c: creator140 } = await signup("Creator140",
    `loop140c-${stamp}@example.com`);
  const { c: supporter140 } = await signup("Supporter140",
    `loop140s-${stamp}@example.com`);
  const makeLive = async (title, patch = {}) => {
    const cr = await creator140("/api/campaigns", { method: "POST",
      body: JSON.stringify({ ...campaignBody({ title, ...patch }),
        action: "submit" }) });
    const camp = cr.body.campaign;
    await admin(`/api/admin/campaigns/${camp.id}`, { method: "POST",
      body: JSON.stringify({ action: "approve" }) });
    return camp;
  };
  const notifsOf = async (c, type, campaignId) => {
    const nr = await c("/api/notifications?limit=100");
    return (nr.body.items ?? []).filter((n) =>
      n.type === type && (!campaignId || n.campaignId === campaignId));
  };

  const campA = await makeLive(`Loop140 update archive ${stamp}`);
  // Loop 139 contribute-side: invisible supporter name falls back to
  // the profile name; invisible-only message becomes null; bidi in a
  // message is stripped before storage.
  let rr = await supporter140(
    `/api/campaigns/by-slug/${campA.slug}/contribute`,
    { method: "POST", body: JSON.stringify({ amount: 20,
      supporterName: ZWSP.repeat(5), message: ZWSP.repeat(8) }) });
  check("Loop139 ZWSP supporterName/message contribute -> 200",
    rr.status === 200, `status=${rr.status} ${JSON.stringify(rr.body)}`);
  rr = await supporter140(
    `/api/campaigns/by-slug/${campA.slug}/contribute`,
    { method: "POST", body: JSON.stringify({ amount: 5,
      message: `Salam${RLO}test140` }) });
  check("Loop139 bidi message contribute -> 200", rr.status === 200,
    `status=${rr.status}`);
  rr = await supporter140("/api/contributions/mine?pageSize=50");
  const mineA = (rr.body.items ?? []).filter((x) =>
    x.campaignSlug === campA.slug);
  check("Loop139 supporterName fell back to profile name, message null",
    mineA.some((x) => x.supporterName === "Supporter140" &&
      x.message === null), JSON.stringify(mineA));
  check("Loop139 stored message has no bidi override",
    mineA.some((x) => x.message === "Salamtest140"),
    JSON.stringify(mineA.map((x) => x.message)));

  // Update post notifies the supporter once; a second update the
  // same day (different title) does not re-notify; creator excluded.
  await creator140(`/api/campaigns/by-slug/${campA.slug}/contribute`,
    { method: "POST", body: JSON.stringify({ amount: 5 }) });
  rr = await creator140(`/api/campaigns/${campA.id}/updates`,
    { method: "POST", body: JSON.stringify({
      title: ZWSP.repeat(5), body: "y" + ZWSP.repeat(20) }) });
  check("Loop139 invisible-only update title/body -> 400",
    rr.status === 400, `status=${rr.status}`);
  rr = await creator140(`/api/campaigns/${campA.id}/updates`,
    { method: "POST", body: JSON.stringify({ title: "First progress140",
      body: "The first batch of supplies has been delivered." }) });
  check("Loop140 creator posts update -> 201", rr.status === 201,
    `status=${rr.status}`);
  let updNotifs = await notifsOf(supporter140, "campaign_update", campA.id);
  check("Loop140 supporter notified campaign_update (not owner)",
    updNotifs.length === 1 && updNotifs[0].isCampaignOwner === false &&
    updNotifs[0].campaignStatus === "live",
    JSON.stringify(updNotifs));
  rr = await creator140(`/api/campaigns/${campA.id}/updates`,
    { method: "POST", body: JSON.stringify({ title: "Second progress140",
      body: "More supplies arrived today, thank you everyone." }) });
  check("Loop140 second update same day -> 201", rr.status === 201,
    `status=${rr.status}`);
  updNotifs = await notifsOf(supporter140, "campaign_update", campA.id);
  check("Loop140 second update does not re-notify supporter (24h cap)",
    updNotifs.length === 1, `count=${updNotifs.length}`);
  check("Loop140 creator gets no campaign_update for own update",
    (await notifsOf(creator140, "campaign_update", campA.id)).length === 0);

  // Owner archive notifies the supporter; My Contributions item
  // reports archived so the page renders plain text + label.
  rr = await creator140(`/api/campaigns/${campA.id}`, { method: "PATCH",
    body: JSON.stringify({ action: "archive" }) });
  check("Loop140 owner archives live campaign -> 200",
    rr.status === 200, `status=${rr.status}`);
  const archNotifs = await notifsOf(supporter140, "campaign_archived", campA.id);
  check("Loop140 supporter notified campaign_archived on owner archive",
    archNotifs.length === 1 && archNotifs[0].isCampaignOwner === false,
    JSON.stringify(archNotifs));
  rr = await supporter140("/api/contributions/mine?pageSize=50");
  check("Loop140 my-contributions item campaignStatus archived",
    (rr.body.items ?? []).some((x) => x.campaignSlug === campA.slug &&
      x.campaignStatus === "archived"), JSON.stringify(rr.body.items));
  const { readFileSync } = await import("node:fs");
  const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
  check("Loop140 my-contributions links only public statuses + Archived label",
    read("app/my-contributions/page.tsx")
      .includes('["live", "funded", "closed"].includes(c.campaignStatus)') &&
    read("app/my-contributions/page.tsx").includes("Archived"), "");
  check("Loop140 notifications page labels campaign_update",
    read("app/notifications/page.tsx").includes("📣 Campaign update"), "");

  // Admin close notifies supporter and creator.
  const campB = await makeLive(`Loop140 admin close ${stamp}`);
  await supporter140(`/api/campaigns/by-slug/${campB.slug}/contribute`,
    { method: "POST", body: JSON.stringify({ amount: 25 }) });
  rr = await admin(`/api/admin/campaigns/${campB.id}`, { method: "POST",
    body: JSON.stringify({ action: "close" }) });
  check("Loop140 admin closes campaign -> 200", rr.status === 200,
    `status=${rr.status}`);
  const closeNotifs = await notifsOf(supporter140, "campaign_closed", campB.id);
  check("Loop140 supporter notified campaign_closed on admin close",
    closeNotifs.length === 1 && closeNotifs[0].campaignStatus === "closed" &&
    closeNotifs[0].isCampaignOwner === false, JSON.stringify(closeNotifs));
  check("Loop140 creator still notified campaign_closed on admin close",
    (await notifsOf(creator140, "campaign_closed", campB.id))
      .some((n) => n.isCampaignOwner === true));

  // Admin archive notifies supporter and creator (owner flag splits).
  const campC = await makeLive(`Loop140 admin archive ${stamp}`);
  await supporter140(`/api/campaigns/by-slug/${campC.slug}/contribute`,
    { method: "POST", body: JSON.stringify({ amount: 15 }) });
  rr = await admin(`/api/admin/campaigns/${campC.id}`, { method: "POST",
    body: JSON.stringify({ action: "archive" }) });
  check("Loop140 admin archives campaign -> 200", rr.status === 200,
    `status=${rr.status}`);
  check("Loop140 supporter notified campaign_archived on admin archive",
    (await notifsOf(supporter140, "campaign_archived", campC.id))
      .some((n) => n.isCampaignOwner === false));
  check("Loop140 creator notified campaign_archived (owner) on admin archive",
    (await notifsOf(creator140, "campaign_archived", campC.id))
      .some((n) => n.isCampaignOwner === true));

  // Expiry close notifies the supporter too (lazy expiry on read).
  const campD = await makeLive(`Loop140 expiry ${stamp}`, {
    endDate: new Date(Date.now() + 6000).toISOString() });
  rr = await supporter140(`/api/campaigns/by-slug/${campD.slug}/contribute`,
    { method: "POST", body: JSON.stringify({ amount: 10 }) });
  check("Loop140 contribute before expiry -> 200", rr.status === 200,
    `status=${rr.status} ${JSON.stringify(rr.body)}`);
  await sleep(7000);
  await client()(`/campaigns/${campD.slug}`); // lazy expiry on read
  check("Loop140 supporter notified campaign_closed on expiry",
    (await notifsOf(supporter140, "campaign_closed", campD.id)).length === 1);
}


// --- Loop 141: supporters wall count line + anonymous message note +
// archived contributions leave the public view (schema) ---
{
  const { c: creator141 } = await signup("Creator141",
    `creator141-${stamp}@example.com`);
  const { c: supporter141 } = await signup("Supporter141",
    `supporter141-${stamp}@example.com`);
  let rr = await creator141("/api/campaigns", { method: "POST",
    body: JSON.stringify(campaignBody({
      title: `Loop141 wall ${stamp}`, action: "submit" })) });
  const camp141 = rr.body.campaign ?? rr.body;
  rr = await admin(`/api/admin/campaigns/${camp141.id}`, { method: "POST",
    body: JSON.stringify({ action: "approve" }) });
  check("Loop141 campaign approved live", rr.status === 200,
    `status=${rr.status}`);
  for (let i = 1; i <= 6; i++) {
    rr = await supporter141(`/api/campaigns/by-slug/${camp141.slug}/contribute`,
      { method: "POST", body: JSON.stringify({
        amount: 10 + i, supporterName: `Wall141Naam${i}`,
        ...(i === 6 ? { isAnonymous: true, message: "anon paigham141" } : {}) }) });
  }
  check("Loop141 six contributions recorded", rr.status === 200,
    `status=${rr.status} ${JSON.stringify(rr.body)}`);
  rr = await client()(`/campaigns/${camp141.slug}`);
  check("Loop141 wall shows latest 5 of 6 line",
    rr.text.includes("Showing the latest") && rr.text.includes("of") &&
    rr.text.includes("6 contributions"), "");
  check("Loop141 oldest supporter beyond cap, anonymous message shown",
    !rr.text.includes("Wall141Naam1") && rr.text.includes("anon paigham141") &&
    rr.text.includes("Anonymous"), "");
  const { readFileSync } = await import("node:fs");
  const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
  check("Loop141 schema public view filters campaign status",
    read("supabase/schema.sql").includes(
      "and campaigns.status in ('live','funded','closed')"), "");
  check("Loop141 service merges RLS table rows for creator archived totals",
    read("lib/server/service.ts").includes("Loop 141: the public view"), "");
  check("Loop141 anonymous checkbox warns message stays public",
    read("components/ContributePanel.tsx").includes(
      "Your name stays hidden; your message will still be shown publicly."), "");
}


// --- Loop 142: updates pagination + light mutation responses ---
// --- Loop 143: branding name everywhere + contribute wording ---
{
  const { c: creator142 } = await signup("Creator142",
    `creator142-${stamp}@example.com`);
  let rr = await creator142("/api/campaigns", { method: "POST",
    body: JSON.stringify(campaignBody({
      title: `Loop142 updates ${stamp}`, action: "submit" })) });
  const camp142 = rr.body.campaign ?? rr.body;
  rr = await admin(`/api/admin/campaigns/${camp142.id}`, { method: "POST",
    body: JSON.stringify({ action: "approve" }) });
  check("Loop142 campaign approved live", rr.status === 200,
    `status=${rr.status}`);
  for (let i = 1; i <= 7; i++) {
    rr = await creator142(`/api/campaigns/${camp142.id}/updates`,
      { method: "POST", body: JSON.stringify({
        title: `Upd142Number${i}`, body: `Update body ${i} ` + "x".repeat(200) }) });
  }
  check("Loop142 post response carries one page, not the whole list",
    rr.status === 201 && rr.body.updates.length === 5 &&
    rr.body.hasMore === true && rr.body.update.title === "Upd142Number7",
    `status=${rr.status} n=${rr.body.updates?.length}`);
  rr = await client()(`/campaigns/${camp142.slug}`);
  check("Loop142 page shows latest 5 updates + Show older, oldest held back",
    rr.text.includes("Upd142Number7") && rr.text.includes("Upd142Number3") &&
    !rr.text.includes("Upd142Number2") && !rr.text.includes("Upd142Number1") &&
    rr.text.includes("Show older updates"), "");
  rr = await client()(`/api/campaigns/${camp142.id}/updates?offset=5`);
  check("Loop142 offset page returns the older 2, hasMore false",
    rr.status === 200 && rr.body.updates.length === 2 &&
    rr.body.hasMore === false &&
    rr.body.updates[0].title === "Upd142Number2",
    `status=${rr.status} ${JSON.stringify(rr.body).slice(0, 200)}`);
  const { readFileSync } = await import("node:fs");
  const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
  check("Loop142 edited date shown + repository/service cap queries",
    read("components/CampaignUpdates.tsx").includes("edited ${new Date(u.updatedAt)") &&
    read("lib/data/repository.ts").includes("UPDATES_PAGE_SIZE + 1") &&
    read("lib/server/service.ts").includes("firstUpdatesPage"), "");

  rr = await admin("/api/admin/branding", { method: "POST",
    body: JSON.stringify({ siteName: "NaamTest143",
      tagline: "Small help. Big change.", primaryColor: "#009688",
      logoUrl: null }) });
  check("Loop143 rename saves", rr.status === 200, `status=${rr.status}`);
  for (const path of ["/about", "/how-it-works", "/login"]) {
    rr = await client()(path);
    check(`Loop143 ${path} uses the new site name, no old name in body copy`,
      rr.text.includes("NaamTest143") &&
      !rr.text.includes("About Hopevia") &&
      !rr.text.includes("How Hopevia works") &&
      !rr.text.includes("New to Hopevia"), "");
  }
  rr = await client()("/how-it-works");
  check("Loop143 contribute step says free account first",
    rr.text.includes("Create a free account, then contribute") &&
    !rr.text.includes("Anyone can contribute"), "");
  check("Loop143 share text + branding revalidate use siteName/paths",
    read("components/ShareButton.tsx").includes("on ${siteName}") &&
    read("app/api/admin/branding/route.ts").includes('"/how-it-works"'), "");
  rr = await admin("/api/admin/branding", { method: "POST",
    body: JSON.stringify({ siteName: "Hopevia",
      tagline: "Small help. Big change.", primaryColor: "#009688",
      logoUrl: null }) });
  check("Loop143 name restored to Hopevia", rr.status === 200,
    `status=${rr.status}`);

  // --- Loop 144: clearly-impossible email formats rejected at signup ---
  const badEmails144 = [
    `bad144-${stamp}@b..com`, `bad..144-${stamp}@example.com`,
    `.bad144-${stamp}@example.com`, `bad144-${stamp}.@example.com`,
    `bad144-${stamp}@example.com.`, `bad144-${stamp}@-example.com`,
    `bad144-${stamp}@example-.com`, `bad144-${stamp}@exam_ple.com`,
    `${"a".repeat(65)}-${stamp}@example.com`,
  ];
  let bad144Ok = true;
  for (const email of badEmails144) {
    const { r: br } = await signup("Bad Email Tester", email);
    if (br.status !== 400) { bad144Ok = false; console.log(`  ${email} -> ${br.status}`); }
  }
  check("Loop144 impossible email formats -> 400 at signup", bad144Ok, "");
  const { r: good144 } = await signup("Good Email Tester",
    `good144-${stamp}+tag@example.com`);
  check("Loop144 +tag email still signs up", good144.status === 201,
    `status=${good144.status}`);
  const { r: uni144 } = await signup("Unicode Email Tester",
    `ü144-${stamp}@example.com`);
  check("Loop144 unicode email still signs up", uni144.status === 201,
    `status=${uni144.status}`);

  // --- Loop 145: private API responses carry explicit no-store ---
  for (const [label, call] of [
    ["notifications", () => admin("/api/notifications")],
    ["admin users", () => admin("/api/admin/users")],
    ["campaigns mine", () => admin("/api/campaigns/mine")],
    ["guest 401", () => client()("/api/notifications")],
  ]) {
    const hr = await call();
    check(`Loop145 ${label} Cache-Control private, no-store`,
      (hr.headers.get("cache-control") ?? "").includes("no-store"),
      `cc=${hr.headers.get("cache-control")}`);
  }
  const login145 = client();
  let hr145 = await login145("/api/auth/login", { method: "POST",
    body: JSON.stringify({ email: "user@hopevia.demo", password: "demo1234" }) });
  check("Loop145 login response no-store",
    hr145.status === 200 &&
    (hr145.headers.get("cache-control") ?? "").includes("no-store"),
    `status=${hr145.status} cc=${hr145.headers.get("cache-control")}`);
  hr145 = await login145("/api/auth/logout", { method: "POST", body: "{}" });
  check("Loop145 logout response no-store",
    (hr145.headers.get("cache-control") ?? "").includes("no-store"),
    `cc=${hr145.headers.get("cache-control")}`);

  // --- Loop 146: grapheme-cluster character counting ---
  const fam = "\u{1F468}\u200D\u{1F469}\u200D\u{1F467}\u200D\u{1F466}";
  const grin = "\u{1F600}";
  const { c: creator146 } = await signup("Emoji Creator",
    `emoji-creator-${stamp}@example.com`);
  const draft146 = (patch) => creator146("/api/campaigns", { method: "POST",
    body: JSON.stringify({ ...campaignBody(patch), action: "draft" }) });
  let r146 = await draft146({ title: fam });
  check("Loop146 1 family-emoji title -> 400 (min 5)", r146.status === 400,
    `status=${r146.status}`);
  r146 = await draft146({ title: fam.repeat(5) });
  check("Loop146 5 family-emoji title -> 201", r146.status === 201,
    `status=${r146.status} ${JSON.stringify(r146.body).slice(0, 160)}`);
  r146 = await draft146({ title: `Loop146 story ${stamp}`, story: fam.repeat(4) });
  check("Loop146 4 family-emoji story -> 400 (min 40)", r146.status === 400,
    `status=${r146.status}`);
  r146 = await draft146({ title: `Loop146 story2 ${stamp}`, story: grin.repeat(40) });
  check("Loop146 40-emoji story -> 201", r146.status === 201,
    `status=${r146.status}`);
  r146 = await draft146({ title: grin.repeat(61) });
  check("Loop146 61-emoji title -> 201 (max 120)", r146.status === 201,
    `status=${r146.status}`);
  r146 = await draft146({ title: grin.repeat(121) });
  check("Loop146 121-emoji title -> 400", r146.status === 400,
    `status=${r146.status}`);
  r146 = await draft146({ title: `Loop146 long ${stamp}`, story: grin.repeat(5001) });
  check("Loop146 5001-emoji story -> 201 (max 10000)", r146.status === 201,
    `status=${r146.status}`);
  r146 = await draft146({ title: "e\u0301".repeat(4) });
  check("Loop146 4 decomposed-accent title -> 400 (min 5)",
    r146.status === 400, `status=${r146.status}`);
  const { r: name1 } = await signup(grin, `emoji1-${stamp}@example.com`);
  check("Loop146 1-emoji name -> 400 (min 2)", name1.status === 400,
    `status=${name1.status}`);
  const { r: name41 } = await signup(grin.repeat(41),
    `emoji41-${stamp}@example.com`);
  check("Loop146 41-emoji name -> 201 (max 80)", name41.status === 201,
    `status=${name41.status}`);
  const { r: name81 } = await signup(grin.repeat(81),
    `emoji81-${stamp}@example.com`);
  check("Loop146 81-emoji name -> 400", name81.status === 400,
    `status=${name81.status}`);
  // --- Loop 147: category whitelist on Discover/Home + case fold on create ---
  const totalOf = async (path) => {
    const t = await (await fetch(`${BASE}${path}`)).text();
    const m = t.match(/(\d+) campaigns? found/);
    return { t, total: m ? Number(m[1]) : -1 };
  };
  const all147 = await totalOf("/discover");
  const bogus147 = await totalOf("/discover?category=bogus");
  check("Loop147 bogus category falls back to All on Discover",
    bogus147.total === all147.total && all147.total > 0 &&
    !bogus147.t.includes('value="bogus"'),
    `bogus=${bogus147.total} all=${all147.total}`);
  const allSlug147 = await totalOf("/discover?category=all");
  check("Loop147 category=all falls back to All on Discover",
    allSlug147.total === all147.total, `total=${allSlug147.total}`);
  const edu147 = await totalOf("/discover?category=education");
  const eduCaps147 = await totalOf("/discover?category=%20EDUCATION%20");
  check("Loop147 Discover EDUCATION with spaces still filters",
    eduCaps147.total === edu147.total && edu147.total > 0 &&
    edu147.total < all147.total,
    `caps=${eduCaps147.total} edu=${edu147.total} all=${all147.total}`);
  const homeBogus147 = await (await fetch(`${BASE}/?category=bogus`)).text();
  check("Loop147 bogus category falls back to All on Home",
    !homeBogus147.includes("No campaigns yet in this category"), "");
  let r147 = await draft146({ title: `Loop147 caps ${stamp}`,
    categorySlug: "Education" });
  check("Loop147 create categorySlug Education -> 201, slug stored lower",
    r147.status === 201 &&
    JSON.stringify(r147.body).includes('"categorySlug":"education"'),
    `status=${r147.status} ${JSON.stringify(r147.body).slice(0, 160)}`);
  r147 = await draft146({ title: `Loop147 spaces ${stamp}`,
    categorySlug: " EDUCATION " });
  check("Loop147 create categorySlug ' EDUCATION ' -> 201",
    r147.status === 201, `status=${r147.status}`);
  r147 = await draft146({ title: `Loop147 bogus ${stamp}`,
    categorySlug: "bogus" });
  check("Loop147 create bogus category -> 400", r147.status === 400,
    `status=${r147.status}`);
  // --- Loop 148: date picker bounds + past-draft warning ---
  // The create form renders client-side after the auth check, so its
  // markup is not in the SSR HTML — verify the shipped JS bundle
  // carries the warning/hint (min/max are computed at runtime from
  // the same window the server enforces).
  const create148 = await (await fetch(`${BASE}/create`)).text();
  const chunks148 = [...create148.matchAll(/src="([^"]+\.js)"/g)]
    .map((m) => m[1]);
  let bundle148 = "";
  for (const src of chunks148)
    bundle148 += await (await fetch(`${BASE}${src}`)).text();
  check("Loop148 form warns a past date must change before submit",
    bundle148.includes("already passed") &&
    bundle148.includes("before submitting for review"), "warning missing");
  check("Loop148 form states UTC end-of-day + 2-year cap",
    bundle148.includes("11:59 PM UTC") &&
    bundle148.includes("at most 2 years"), "hint missing");
  let r148 = await creator146("/api/campaigns", { method: "POST",
    body: JSON.stringify({ ...campaignBody({ title: `Loop148 past ${stamp}`,
      endDate: future(-1) }), action: "draft" }) });
  check("Loop148 past-date draft still saves (by design, warned in UI)",
    r148.status === 201, `status=${r148.status}`);
  r148 = await creator146("/api/campaigns", { method: "POST",
    body: JSON.stringify({ ...campaignBody({ title: `Loop148 past2 ${stamp}`,
      endDate: future(-1) }), action: "submit" }) });
  check("Loop148 past-date submit -> 400", r148.status === 400,
    `status=${r148.status}`);

  // --- Loop 149: one page, one URL (middleware canonical redirect) ---
  const redir149 = async (path) => {
    const res = await fetch(`${BASE}${path}`, { redirect: "manual" });
    return { status: res.status, loc: res.headers.get("location") ?? "" };
  };
  for (const [path, want] of [
    ["/Campaigns/clean-water-wells", "/campaigns/clean-water-wells"],
    ["/CAMPAIGNS/CLEAN-WATER-WELLS", "/campaigns/clean-water-wells"],
    ["/campaigns/CLEAN-WATER-WELLS", "/campaigns/clean-water-wells"],
    ["/index", "/"],
    ["/DISCOVER/", "/discover"],
    ["/Discover", "/discover"],
  ]) {
    const rr = await redir149(path);
    check(`Loop149 ${path} -> 308 ${want} (one hop)`,
      rr.status === 308 && rr.loc.endsWith(want),
      `status=${rr.status} loc=${rr.loc}`);
  }
  // Double slash: Next collapses // before middleware runs, so this
  // stays a two-hop redirect (Loop 149 Note 2) — verify it lands.
  const dbl149 = await fetch(`${BASE}/discover//`);
  check("Loop149 /discover// eventually lands on Discover 200",
    dbl149.status === 200 && dbl149.url.endsWith("/discover"),
    `status=${dbl149.status} url=${dbl149.url}`);
  const enc149 = await redir149("/%64iscover");
  check("Loop149 encoded path still 404 (untouched)",
    enc149.status === 404, `status=${enc149.status}`);
  const home149 = await (await fetch(`${BASE}/`)).text();
  check("Loop149 home carries canonical link",
    /rel="canonical" href="[^"]*\/?"/.test(home149), "canonical missing");
  const camp149 = await (await fetch(
    `${BASE}/campaigns/clean-water-wells`)).text();
  check("Loop149 campaign carries canonical link",
    camp149.includes("/campaigns/clean-water-wells") &&
    camp149.includes('rel="canonical"'), "canonical missing");
}


// --- Loop 151: form errors tied to fields + focus; contribute alert ---
{
  const { readFileSync } = await import("node:fs");
  const src = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
  const form = src("components/CampaignForm.tsx");
  const panel = src("components/ContributePanel.tsx");
  const settings = src("app/settings/page.tsx");
  const validation = src("lib/validation.ts");
  check("Loop151 campaign validation keys errors per field",
    validation.includes("fieldErrors") &&
    validation.includes('add("title"') && validation.includes('add("story"'), "");
  check("Loop151 campaign form aria-invalid/describedby + focus first field",
    form.includes('"aria-invalid": true') &&
    form.includes('"aria-describedby"') &&
    form.includes("FIELD_IDS[first]") && form.includes("?.focus()") &&
    form.includes('fieldError("title")') && form.includes('fieldError("story")'), "");
  check("Loop151 contribute error role=alert, success role=status, amount aria",
    panel.includes('role={state === "error" ? "alert" : "status"}') &&
    panel.includes("aria-invalid={amountInvalid") &&
    panel.includes('getElementById("custom-amount")?.focus()'), "");
  check("Loop151 settings inputs required (browser focuses empty field)",
    (settings.match(/required/g) ?? []).length >= 4, "");
}

// --- Loop 152: search punctuation/hyphen/comma + did-you-mean ---
{
  const guest = client();
  const found = async (q) => {
    const r = await guest(`/discover?q=${encodeURIComponent(q)}`);
    return r.text;
  };
  check("Loop152 'maya,' finds Maya campaign",
    (await found("maya,")).includes("help-maya-nursing-degree"), "");
  check("Loop152 '(maya)' and \"maya's\" find Maya campaign",
    (await found("(maya)")).includes("help-maya-nursing-degree") &&
    (await found("maya's")).includes("help-maya-nursing-degree"), "");
  check("Loop152 hyphen 'clean-water' = 'clean water'",
    (await found("clean-water")).includes("clean-water-wells"), "");
  check("Loop152 'nursing-degree' finds Maya campaign",
    (await found("nursing-degree")).includes("help-maya-nursing-degree"), "");
  check("Loop152 '1000' finds '1,000 trees' and '1,000' still does",
    (await found("1000")).includes("plant-1000-trees") &&
    (await found("1,000")).includes("plant-1000-trees"), "");
  check("Loop152 pure punctuation '%' / '.*' still matches nothing",
    !(await found("%")).includes("/campaigns/help-maya") &&
    (await found("%")).includes("No campaigns found") &&
    (await found(".*")).includes("No campaigns found"), "");
  const typo = await found("libary");
  check("Loop152 typo 'libary' offers did-you-mean library",
    typo.includes("Did you mean") && typo.includes("library"), "");
  const longQ = `maya ${"x".repeat(120)}`;
  check("Loop152 over-long query drops cut tail word, maya still found",
    (await found(longQ)).includes("help-maya-nursing-degree"), "");
}

// --- Loop 153: chunked body cannot bypass the 64KB cap; bad JSON says so ---
{
  const chunked = (path, text, cookie = "") => fetch(`${BASE}${path}`, {
    method: "POST", redirect: "manual", duplex: "half",
    headers: { "Content-Type": "application/json", cookie },
    body: new ReadableStream({
      start(controller) {
        const bytes = new TextEncoder().encode(text);
        for (let i = 0; i < bytes.length; i += 8192)
          controller.enqueue(bytes.slice(i, i + 8192));
        controller.close();
      },
    }),
  });
  const bigLogin = JSON.stringify(
    { email: "user@hopevia.demo", password: "x".repeat(100_000) });
  const chunkedBig = await chunked("/api/auth/login", bigLogin);
  check("Loop153 chunked 100KB login -> 413 (cap counts real bytes)",
    chunkedBig.status === 413, `got ${chunkedBig.status}`);
  await chunkedBig.text();
  const chunkedSmall = await chunked("/api/auth/login", JSON.stringify(
    { email: "user@hopevia.demo", password: "wrong-password" }));
  check("Loop153 chunked small login still reaches auth (401, not 413)",
    chunkedSmall.status === 401, `got ${chunkedSmall.status}`);
  await chunkedSmall.text();
  for (const [label, raw] of [["truncated", "{"], ["empty", ""],
      ["array", "[]"], ["string", '"hi"'], ["null", "null"]]) {
    const res = await fetch(`${BASE}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" }, body: raw });
    const body = await res.json().catch(() => ({}));
    check(`Loop153 ${label} JSON body -> 400 Invalid JSON body`,
      res.status === 400 && body.error === "Invalid JSON body.",
      `got ${res.status} ${JSON.stringify(body)}`);
  }
  // A legitimate large payload (10,000-char story, ~10KB) still saves,
  // sent chunked to prove the stream path parses real bodies intact.
  const { c: bigStoryUser } = await signup(
    "Big Story Tester", `bigstory-${stamp}@example.com`);
  const loginRes = await bigStoryUser("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ email: `bigstory-${stamp}@example.com`,
      password: "hopevia-test-123" }) });
  const cookie = (loginRes.headers.get("set-cookie") ?? "").split(";")[0];
  const bigStory = await chunked("/api/campaigns", JSON.stringify(
    campaignBody({ story: "A".repeat(10_000) })), cookie);
  check("Loop153 chunked 10,000-char story campaign still saves (201)",
    bigStory.status === 201, `got ${bigStory.status}`);
  await bigStory.text();
}

// --- Loop 154: broken-% session cookie reads as guest, never 500 -------
{
  for (const bad of ["%E0%A4%A", "%zz", "%", "abc%2"]) {
    const res = await fetch(`${BASE}/api/me`,
      { headers: { cookie: `hopevia_session=${bad}` } });
    const body = await res.json().catch(() => ({}));
    check(`Loop154 broken cookie ${bad} -> 200 guest, not 500`,
      res.status === 200 && body.profile === null,
      `got ${res.status} ${JSON.stringify(body)}`);
  }
  const logout = await fetch(`${BASE}/api/auth/logout`, {
    method: "POST", headers: { cookie: "hopevia_session=%E0%A4%A" } });
  check("Loop154 logout with broken cookie -> 200 (can clear it)",
    logout.status === 200, `got ${logout.status}`);
  await logout.text();
  // Duplicate: broken first, real second — the real token still counts.
  const loginRes = await fetch(`${BASE}/api/auth/login`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify(
      { email: "user@hopevia.demo", password: "demo1234" }) });
  const realCookie = (loginRes.headers.get("set-cookie") ?? "").split(";")[0];
  await loginRes.text();
  const dup = await fetch(`${BASE}/api/me`, {
    headers: { cookie: `hopevia_session=%zz; ${realCookie}` } });
  const dupBody = await dup.json().catch(() => ({}));
  check("Loop154 duplicate cookie broken-first + real -> signed in",
    dup.status === 200 && dupBody.profile?.email === "user@hopevia.demo",
    `got ${dup.status} ${JSON.stringify(dupBody.profile)}`);
  // Documented precedence (README): a wrong Bearer wins over the cookie.
  const bearer = await fetch(`${BASE}/api/me`, {
    headers: { cookie: realCookie, authorization: "Bearer wrong-token" } });
  const bearerBody = await bearer.json().catch(() => ({}));
  check("Loop154 wrong Bearer + real cookie -> guest (documented)",
    bearer.status === 200 && bearerBody.profile === null,
    `got ${bearer.status} ${JSON.stringify(bearerBody.profile)}`);
}

{
  // Loop157: postcss override (Next pinned vulnerable 8.4.31) + engines/dependabot/npm ci.
  const { readFileSync, existsSync } = await import("node:fs");
  const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  check("Loop157 postcss override pinned safe", pkg.overrides?.postcss === "^8.5.35");
  check("Loop157 engines node pinned", pkg.engines?.node === ">=20.9.0");
  const lock = readFileSync(new URL("../package-lock.json", import.meta.url), "utf8");
  check("Loop157 lockfile has no resolved postcss 8.4.31",
    !lock.includes("postcss-8.4.31.tgz"));
  check("Loop157 dependabot config present",
    existsSync(new URL("../.github/dependabot.yml", import.meta.url)));
  const readme = readFileSync(new URL("../README.md", import.meta.url), "utf8");
  check("Loop157 README setup uses npm ci", readme.includes("npm ci"));
}

{
  // Loop158: capped fields show their limit before submit (counter/hint),
  // and no silent maxLength truncation remains on text fields.
  // AuthForm sits behind Suspense (useSearchParams), so its counter is
  // client-rendered; verify at source like the other form counters.
  const { readFileSync: readSync158 } = await import("node:fs");
  const authSrc = readSync158(
    new URL("../components/AuthForm.tsx", import.meta.url), "utf8");
  check("Loop158 signup name counter max 80",
    authSrc.includes("<CharCount value={name} max={80} />"));
  check("Loop158 signup password hint says 8-72",
    authSrc.includes("8\u201372 characters"));
  const discover = await (await fetch(`${BASE}/discover`)).text();
  check("Loop158 discover search has no silent maxLength cut",
    !/name="q"[^>]*maxLength|maxLength[^>]*name="q"/.test(discover)
      && !discover.includes('maxLength="100"'));
  const { readFileSync } = await import("node:fs");
  const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
  check("Loop158 campaign form counters title/story/image",
    read("components/CampaignForm.tsx").includes("max={120}")
      && read("components/CampaignForm.tsx").includes("max={10_000}")
      && read("components/CampaignForm.tsx").includes("max={2048}"));
  check("Loop158 update + contribute counters",
    read("components/CampaignUpdates.tsx").includes("max={5000}")
      && read("components/ContributePanel.tsx").includes("max={280}")
      && read("components/ContributePanel.tsx").includes("max={80}"));
  check("Loop158 settings/branding/admin counters + password hint",
    read("app/settings/page.tsx").includes("8\u201372 characters")
      && read("app/admin/branding/page.tsx").includes("max={40}")
      && read("app/admin/page.tsx").includes("max={500}"));
}


{
  // Loop159: home shows all six category chips (was slice(0,4) — two
  // categories unreachable from home, which two depended on ordering),
  // in the locked category order, with the active chip marked.
  const home = await (await fetch(`${BASE}/`)).text();
  const slugs = ["education", "health", "community", "business",
    "emergency", "environment"];
  check("Loop159 home has all 6 category chips",
    slugs.every((slug) => home.includes(`/?category=${slug}`)),
    slugs.filter((slug) => !home.includes(`/?category=${slug}`)).join(","));
  const positions = slugs.map((slug) => home.indexOf(`/?category=${slug}`));
  check("Loop159 home chips in locked order",
    positions.every((pos, i) => i === 0 || pos > positions[i - 1]),
    positions.join(","));
  const filtered = await (await fetch(`${BASE}/?category=environment`)).text();
  check("Loop159 environment chip marked current when filtered",
    /href="\/\?category=environment"[^>]*aria-current="true"|aria-current="true"[^>]*href="\/\?category=environment"/.test(filtered));
}

{
  // Loop160: account recovery exists. Demo mode sends no email and
  // says so; answers are generic (known vs unknown email identical),
  // reset with a bogus token is a clean 400, and email change works
  // with the current password (wrong password / taken email refused).
  const guest = client();
  const known = await guest("/api/auth/forgot", { method: "POST",
    body: JSON.stringify({ email: "user@hopevia.demo" }) });
  const unknown = await guest("/api/auth/forgot", { method: "POST",
    body: JSON.stringify({ email: `nobody-${stamp}@example.com` }) });
  check("Loop160 forgot known email -> 200 generic + demo note",
    known.status === 200 && /If an account exists/.test(known.body.message ?? "")
      && /Demo mode: no email is sent/.test(known.body.message ?? ""),
    `got ${known.status} ${JSON.stringify(known.body)}`);
  check("Loop160 forgot unknown email -> identical generic answer",
    unknown.status === 200 && unknown.body.message === known.body.message,
    `got ${unknown.status} ${JSON.stringify(unknown.body)}`);
  const badEmail = await guest("/api/auth/forgot", { method: "POST",
    body: JSON.stringify({ email: "not-an-email" }) });
  check("Loop160 forgot malformed email -> 400", badEmail.status === 400,
    `got ${badEmail.status}`);
  const resend = await guest("/api/auth/resend", { method: "POST",
    body: JSON.stringify({ email: `nobody-${stamp}@example.com` }) });
  check("Loop160 resend confirmation -> 200 generic",
    resend.status === 200 && /confirmation link/.test(resend.body.message ?? ""),
    `got ${resend.status} ${JSON.stringify(resend.body)}`);
  const reset = await guest("/api/auth/reset", { method: "POST",
    body: JSON.stringify({ accessToken: "bogus-token",
      password: "brand-new-pass-123", confirmPassword: "brand-new-pass-123" }) });
  check("Loop160 reset in demo mode -> clean 400 (no crash, no change)",
    reset.status === 400 && /demo mode/.test(reset.body.error ?? ""),
    `got ${reset.status} ${JSON.stringify(reset.body)}`);
  const weakReset = await guest("/api/auth/reset", { method: "POST",
    body: JSON.stringify({ accessToken: "bogus-token", password: "short" }) });
  check("Loop160 reset short password -> 400 before token check",
    weakReset.status === 400 && /at least 8/.test(weakReset.body.error ?? ""),
    `got ${weakReset.status} ${JSON.stringify(weakReset.body)}`);
  for (const path of ["/forgot-password", "/reset-password"]) {
    const page = await fetch(`${BASE}${path}`);
    check(`Loop160 ${path} page 200`, page.status === 200, `got ${page.status}`);
  }
  const loginSrc = (await import("node:fs")).readFileSync(
    new URL("../components/AuthForm.tsx", import.meta.url), "utf8");
  check("Loop160 login page has Forgot password link",
    loginSrc.includes('href="/forgot-password"')
      && loginSrc.includes("Forgot password?"));

  const { c: mailUser } = await signup("Loop160 User", `loop160-${stamp}@example.com`);
  const wrongPw = await mailUser("/api/settings/email", { method: "POST",
    body: JSON.stringify({ email: `loop160new-${stamp}@example.com`,
      currentPassword: "wrong-password" }) });
  check("Loop160 email change wrong current password -> 400",
    wrongPw.status === 400, `got ${wrongPw.status} ${JSON.stringify(wrongPw.body)}`);
  const taken = await mailUser("/api/settings/email", { method: "POST",
    body: JSON.stringify({ email: "user@hopevia.demo",
      currentPassword: "hopevia-test-123" }) });
  check("Loop160 email change to taken email -> 409",
    taken.status === 409, `got ${taken.status} ${JSON.stringify(taken.body)}`);
  const same = await mailUser("/api/settings/email", { method: "POST",
    body: JSON.stringify({ email: `loop160-${stamp}@example.com`,
      currentPassword: "hopevia-test-123" }) });
  check("Loop160 email change to same email -> 400", same.status === 400,
    `got ${same.status}`);
  const changed = await mailUser("/api/settings/email", { method: "POST",
    body: JSON.stringify({ email: `loop160new-${stamp}@example.com`,
      currentPassword: "hopevia-test-123" }) });
  check("Loop160 email change -> 200 with new email on profile",
    changed.status === 200
      && changed.body.profile?.email === `loop160new-${stamp}@example.com`,
    `got ${changed.status} ${JSON.stringify(changed.body)}`);
  const relogin = client();
  const reloginRes = await relogin("/api/auth/login", { method: "POST",
    body: JSON.stringify({ email: `loop160new-${stamp}@example.com`,
      password: "hopevia-test-123" }) });
  check("Loop160 login with new email -> 200", reloginRes.status === 200,
    `got ${reloginRes.status}`);
  const guestEmail = await client()("/api/settings/email", { method: "POST",
    body: JSON.stringify({ email: `x-${stamp}@example.com`,
      currentPassword: "hopevia-test-123" }) });
  check("Loop160 email change as guest -> 401", guestEmail.status === 401,
    `got ${guestEmail.status}`);
}

// --- Loop 161: privacy/terms, data export, account deletion ---
for (const path of ["/privacy", "/terms"]) {
  const page = await fetch(`${BASE}${path}`);
  check(`Loop161 ${path} page 200`, page.status === 200, `got ${page.status}`);
}
const footerSrc = (await import("node:fs")).readFileSync(
  new URL("../components/Footer.tsx", import.meta.url), "utf8");
check("Loop161 footer links privacy + terms",
  footerSrc.includes('href="/privacy"') && footerSrc.includes('href="/terms"'));
r = await client()("/api/me/export");
check("Loop161 export as guest -> 401", r.status === 401, `got ${r.status}`);
r = await client()("/api/me/delete", { method: "POST",
  body: JSON.stringify({ currentPassword: "x", confirm: "DELETE" }) });
check("Loop161 delete as guest -> 401", r.status === 401, `got ${r.status}`);
const reservedSignup = await signup("Deleted user", `reserved161-${stamp}@example.com`);
check("Loop161 signup as 'Deleted user' -> 400 reserved",
  reservedSignup.r.status === 400, `got ${reservedSignup.r.status}`);

const deleterEmail = `deleter161-${stamp}@example.com`;
const { c: deleter } = await signup("Deleter Person", deleterEmail);
r = await deleter("/api/campaigns", { method: "POST",
  body: JSON.stringify({ ...campaignBody({ title: `Loop161 draft ${stamp}` }),
    action: "draft" }) });
check("Loop161 draft created", r.status === 201, JSON.stringify(r.body));
r = await deleter("/api/campaigns", { method: "POST",
  body: JSON.stringify({ ...campaignBody({ title: `Loop161 live ${stamp}` }),
    action: "submit" }) });
const deleterCamp = r.body.campaign;
r = await admin(`/api/admin/campaigns/${deleterCamp.id}`, { method: "POST",
  body: JSON.stringify({ action: "approve" }) });
check("Loop161 campaign live", r.status === 200 && r.body.campaign.status === "live");
const { c: giver161 } = await signup("Giver161", `giver161-${stamp}@example.com`);
r = await giver161(`/api/campaigns/by-slug/${deleterCamp.slug}/contribute`,
  { method: "POST", body: JSON.stringify({ amount: 30 }) });
check("Loop161 supporter contributes $30 to deleter campaign",
  r.status === 200 && r.body.raised === 30, JSON.stringify(r.body));
r = await giver161("/api/campaigns", { method: "POST",
  body: JSON.stringify({ ...campaignBody({ title: `Loop161 other ${stamp}` }),
    action: "submit" }) });
const otherCamp161 = r.body.campaign;
await admin(`/api/admin/campaigns/${otherCamp161.id}`, { method: "POST",
  body: JSON.stringify({ action: "approve" }) });
r = await deleter(`/api/campaigns/by-slug/${otherCamp161.slug}/contribute`,
  { method: "POST", body: JSON.stringify({ amount: 12,
    supporterName: "Deleter Custom161", message: "secret message 161" }) });
check("Loop161 deleter contributes elsewhere with custom name",
  r.status === 200, JSON.stringify(r.body));

r = await deleter("/api/me/export");
check("Loop161 export -> 200 JSON attachment with own data, no password",
  r.status === 200
    && /attachment/.test(r.headers.get("content-disposition") ?? "")
    && r.body.profile?.email === deleterEmail
    && r.body.campaigns?.length === 2
    && r.body.contributions?.length === 1
    && Array.isArray(r.body.notifications)
    && !JSON.stringify(r.body).includes("passwordHash"),
  `got ${r.status} ${JSON.stringify(r.body).slice(0, 200)}`);
r = await deleter("/api/me/delete", { method: "POST",
  body: JSON.stringify({ currentPassword: "wrong-password", confirm: "DELETE" }) });
check("Loop161 delete wrong password -> 400", r.status === 400, `got ${r.status}`);
r = await deleter("/api/me/delete", { method: "POST",
  body: JSON.stringify({ currentPassword: "hopevia-test-123", confirm: "yes" }) });
check("Loop161 delete without typed DELETE -> 400", r.status === 400, `got ${r.status}`);
r = await deleter("/api/me/delete", { method: "POST",
  body: JSON.stringify({ currentPassword: "hopevia-test-123", confirm: "DELETE" }) });
check("Loop161 delete -> 200", r.status === 200, JSON.stringify(r.body));
r = await deleter("/api/me");
check("Loop161 session gone after delete", r.body.profile === null,
  JSON.stringify(r.body));
const relogin161 = await client()("/api/auth/login", { method: "POST",
  body: JSON.stringify({ email: deleterEmail, password: "hopevia-test-123" }) });
check("Loop161 login after delete -> 401", relogin161.status === 401,
  `got ${relogin161.status}`);
const archivedPage = await fetch(`${BASE}/campaigns/${deleterCamp.slug}`);
check("Loop161 deleted creator campaign leaves public site (404)",
  archivedPage.status === 404, `got ${archivedPage.status}`);
r = await giver161("/api/contributions/mine");
const kept = (r.body.items ?? []).find((i) => i.campaignSlug === deleterCamp.slug);
check("Loop161 supporter $30 record kept, campaign archived",
  kept?.amount === 30 && kept?.campaignStatus === "archived",
  JSON.stringify(r.body).slice(0, 300));
const livePage161 = await (await fetch(`${BASE}/campaigns/${otherCamp161.slug}`)).text();
check("Loop161 custom name + message scrubbed, 'Deleted user' shown",
  livePage161.includes("Deleted user")
    && !livePage161.includes("Deleter Custom161")
    && !livePage161.includes("secret message 161"));
// Loop 187: list is paginated now — search for the deleted rows.
r = await admin("/api/admin/users?search=Deleted%20user&status=inactive&pageSize=50");
const deletedRow = r.body.items.find((u) => u.name === "Deleted user" && !u.isActive
  && u.campaigns === 1);
check("Loop161 admin list: anonymised row, draft gone (1 campaign left)",
  Boolean(deletedRow), JSON.stringify(r.body.items?.filter((u) => !u.isActive)));
r = await admin(`/api/admin/users/${deletedRow.id}`, { method: "POST",
  body: JSON.stringify({ action: "reactivate" }) });
check("Loop161 reactivate deleted account -> 400", r.status === 400, `got ${r.status}`);
r = await admin(`/api/admin/users/${deletedRow.id}`, { method: "POST",
  body: JSON.stringify({ action: "delete" }) });
check("Loop161 delete already-deleted -> 400", r.status === 400, `got ${r.status}`);

const victimEmail = `victim161-${stamp}@example.com`;
await signup("Victim161", victimEmail);
r = await admin(`/api/admin/users?search=${victimEmail}`);
const victimRow = r.body.items.find((u) => u.email === victimEmail);
r = await admin(`/api/admin/users/${victimRow.id}`, { method: "POST",
  body: JSON.stringify({ action: "delete" }) });
check("Loop161 admin deletes user -> 200", r.status === 200, JSON.stringify(r.body));
const victimLogin = await client()("/api/auth/login", { method: "POST",
  body: JSON.stringify({ email: victimEmail, password: "hopevia-test-123" }) });
check("Loop161 admin-deleted user cannot sign in", victimLogin.status === 401,
  `got ${victimLogin.status}`);

// --- Loop 162: campaign report/flag + contact/support route ---
r = await client()("/api/campaigns/by-slug/girls-coding-club/report",
  { method: "POST", body: JSON.stringify({ reason: "spam" }) });
check("Loop162 guest report -> 401", r.status === 401, `got ${r.status}`);
const { c: reporter162 } = await signup("Reporter162", `reporter162-${stamp}@example.com`);
r = await reporter162("/api/campaigns/by-slug/clean-water-wells/report",
  { method: "POST", body: JSON.stringify(
    { reason: "spam", detail: "Looks like spam to me 162" }) });
check("Loop162 report -> 201", r.status === 201, `got ${r.status} ${JSON.stringify(r.body)}`);
r = await reporter162("/api/campaigns/by-slug/clean-water-wells/report",
  { method: "POST", body: JSON.stringify({ reason: "fraud" }) });
check("Loop162 duplicate report -> 409 (not 500)", r.status === 409, `got ${r.status}`);
r = await reporter162("/api/campaigns/by-slug/heart-surgery-noah/report",
  { method: "POST", body: JSON.stringify({ reason: "nonsense" }) });
check("Loop162 bad reason -> 400", r.status === 400, `got ${r.status}`);
r = await reporter162("/api/campaigns/by-slug/heart-surgery-noah/report",
  { method: "POST", body: JSON.stringify(
    { reason: "other", detail: "x".repeat(501) }) });
check("Loop162 detail over 500 chars -> 400", r.status === 400, `got ${r.status}`);
const { c: creator162 } = await signup("Creator162", `creator162-${stamp}@example.com`);
r = await creator162("/api/campaigns", { method: "POST",
  body: JSON.stringify({ ...campaignBody({ title: `Loop162 own ${stamp}` }),
    action: "submit" }) });
const ownCamp162 = r.body.campaign;
await admin(`/api/admin/campaigns/${ownCamp162.id}`, { method: "POST",
  body: JSON.stringify({ action: "approve" }) });
r = await creator162(`/api/campaigns/by-slug/${ownCamp162.slug}/report`,
  { method: "POST", body: JSON.stringify({ reason: "spam" }) });
check("Loop162 report own campaign -> 400", r.status === 400, `got ${r.status}`);
r = await creator162("/api/campaigns", { method: "POST",
  body: JSON.stringify({ ...campaignBody({ title: `Loop162 draft ${stamp}` }),
    action: "draft" }) });
const draftCamp162 = r.body.campaign;
r = await reporter162(`/api/campaigns/by-slug/${draftCamp162.slug}/report`,
  { method: "POST", body: JSON.stringify({ reason: "spam" }) });
check("Loop162 report draft (not public) -> 400", r.status === 400, `got ${r.status}`);
r = await reporter162("/api/admin/campaign-reports");
check("Loop162 non-admin admin-list -> 403", r.status === 403, `got ${r.status}`);
r = await client()("/api/admin/campaign-reports");
check("Loop162 guest admin-list -> 401", r.status === 401, `got ${r.status}`);
r = await admin("/api/admin/campaign-reports");
const report162 = (r.body.reports ?? []).find(
  (x) => x.campaignSlug === "clean-water-wells" && x.reporterName === "Reporter162");
check("Loop162 admin sees report (name, reason, open; no email)",
  r.status === 200 && Boolean(report162) && report162.reason === "spam"
    && report162.status === "open"
    && !JSON.stringify(report162).includes("@example.com"),
  JSON.stringify(r.body).slice(0, 300));
r = await admin("/api/notifications");
check("Loop162 admin notified (campaign_reported)",
  (r.body.items ?? []).some((n) => n.type === "campaign_reported"),
  JSON.stringify(r.body).slice(0, 200));
r = await reporter162(`/api/admin/campaign-reports/${report162.id}`,
  { method: "POST", body: JSON.stringify({ action: "dismiss" }) });
check("Loop162 non-admin dismiss -> 403", r.status === 403, `got ${r.status}`);
r = await admin(`/api/admin/campaign-reports/${report162.id}`,
  { method: "POST", body: JSON.stringify({ action: "dismiss" }) });
check("Loop162 admin dismiss -> 200", r.status === 200, `got ${r.status}`);
r = await admin(`/api/admin/campaign-reports/${report162.id}`,
  { method: "POST", body: JSON.stringify({ action: "dismiss" }) });
check("Loop162 dismiss again -> 409 (Loop203 closed report is final)",
  r.status === 409, `got ${r.status}`);
r = await admin("/api/admin/campaign-reports");
check("Loop162 report now dismissed in admin list",
  (r.body.reports ?? []).find((x) => x.id === report162.id)?.status === "dismissed");
const { c: reporter162b } = await signup("Reporter162b", `reporter162b-${stamp}@example.com`);
r = await reporter162b("/api/campaigns/by-slug/girls-coding-club/report",
  { method: "POST", body: JSON.stringify({ reason: "fraud" }) });
check("Loop162 second reporter report -> 201", r.status === 201, `got ${r.status}`);
r = await admin("/api/admin/campaign-reports");
const report162b = (r.body.reports ?? []).find(
  (x) => x.campaignSlug === "girls-coding-club" && x.status === "open");
r = await admin(`/api/admin/campaign-reports/${report162b.id}`,
  { method: "POST", body: JSON.stringify({ action: "archive" }) });
check("Loop162 admin archive-from-report -> 200", r.status === 200, `got ${r.status}`);
const archived162 = await fetch(`${BASE}/campaigns/girls-coding-club`);
check("Loop162 archived campaign leaves public site (404)",
  archived162.status === 404, `got ${archived162.status}`);
r = await admin("/api/admin/campaign-reports");
check("Loop162 archive resolves the report",
  (r.body.reports ?? []).find((x) => x.id === report162b.id)?.status === "resolved");

const contactPage = await fetch(`${BASE}/contact`);
const contactHtml = await contactPage.text();
check("Loop162 /contact page 200 with form + deactivated help",
  contactPage.status === 200 && contactHtml.includes("Contact")
    && contactHtml.includes("deactivated"),
  `got ${contactPage.status}`);
check("Loop162 footer links contact + privacy + terms",
  footerSrc.includes('href="/contact"')
    && footerSrc.includes('href="/privacy"')
    && footerSrc.includes('href="/terms"'));
const sitemap162 = await (await fetch(`${BASE}/sitemap.xml`)).text();
check("Loop162 sitemap includes /contact", sitemap162.includes("/contact"));
r = await client()("/api/contact", { method: "POST",
  body: JSON.stringify({ name: "Guest162", email: `guest162-${stamp}@example.com`,
    message: "My account was deactivated, please help 162." }) });
check("Loop162 guest contact (deactivated path) -> 200",
  r.status === 200, `got ${r.status} ${JSON.stringify(r.body)}`);
r = await admin("/api/notifications");
check("Loop162 admin got contact_message with reply email",
  (r.body.items ?? []).some((n) => n.type === "contact_message"
    && n.body.includes(`guest162-${stamp}@example.com`)),
  JSON.stringify(r.body).slice(0, 200));
r = await client()("/api/contact", { method: "POST",
  body: JSON.stringify({ name: "Guest162", email: "not-an-email",
    message: "Hello admin, this is a long enough message." }) });
check("Loop162 contact bad email -> 400", r.status === 400, `got ${r.status}`);
r = await client()("/api/contact", { method: "POST",
  body: JSON.stringify({ name: "Guest162",
    email: `guest162-${stamp}@example.com`, message: "hi" }) });
check("Loop162 contact short message -> 400", r.status === 400, `got ${r.status}`);
r = await reporter162("/api/contact", { method: "POST",
  body: JSON.stringify({ message: "Signed-in hello from Reporter162." }) });
check("Loop162 signed-in contact -> 200", r.status === 200, `got ${r.status}`);
r = await admin("/api/notifications");
check("Loop162 signed-in contact identified from profile",
  (r.body.items ?? []).some((n) => n.type === "contact_message"
    && n.body.includes(`reporter162-${stamp}@example.com`)));
r = await client()("/api/auth/login", { method: "POST",
  body: JSON.stringify({ email: "deactivated@hopevia.demo", password: "demo1234" }) });
check("Loop162 deactivated login message points to /contact",
  r.status === 403 && String(r.body.error ?? "").includes("/contact"),
  `got ${r.status} ${JSON.stringify(r.body)}`);

// --- Loop 163: contribution refund (owner + admin) ---
const { c: creator163 } = await signup("Creator163", `creator163-${stamp}@example.com`);
r = await creator163("/api/campaigns", { method: "POST",
  body: JSON.stringify({ ...campaignBody(
    { title: `Loop163 refund ${stamp}`, goalAmount: 100 }), action: "submit" }) });
const camp163 = r.body.campaign;
await admin(`/api/admin/campaigns/${camp163.id}`, { method: "POST",
  body: JSON.stringify({ action: "approve" }) });
const { c: giver163 } = await signup("Giver163", `giver163-${stamp}@example.com`);
r = await giver163(`/api/campaigns/by-slug/${camp163.slug}/contribute`,
  { method: "POST", body: JSON.stringify(
    { amount: 40, supporterName: "Giver163", message: "wall message 163" }) });
const gift163 = r.body.contribution;
check("Loop163 contribute $40 -> raised 40",
  r.status === 200 && r.body.raised === 40, JSON.stringify(r.body));
r = await client()(`/api/contributions/${gift163.id}/refund`,
  { method: "POST", body: JSON.stringify({}) });
check("Loop163 guest refund -> 401", r.status === 401, `got ${r.status}`);
r = await reporter162(`/api/contributions/${gift163.id}/refund`,
  { method: "POST", body: JSON.stringify({}) });
check("Loop163 non-owner refund -> 403", r.status === 403, `got ${r.status}`);
r = await creator163(`/api/contributions/${gift163.id}/refund`,
  { method: "POST", body: JSON.stringify({}) });
check("Loop163 campaign creator (not supporter/admin) refund -> 403",
  r.status === 403, `got ${r.status}`);
r = await giver163(`/api/contributions/${gift163.id}/refund`,
  { method: "POST", body: JSON.stringify({}) });
check("Loop163 owner refund -> 200, raised drops to 0, demo label",
  r.status === 200 && r.body.contribution?.status === "refunded"
    && r.body.raised === 0 && /no real money/.test(r.body.message ?? ""),
  `got ${r.status} ${JSON.stringify(r.body)}`);
const page163 = await (await fetch(`${BASE}/campaigns/${camp163.slug}`)).text();
check("Loop163 supporter wall removes refunded name/message",
  !page163.includes("wall message 163") && !page163.includes("Giver163"));
r = await giver163("/api/contributions/mine?status=refunded&pageSize=50");
check("Loop163 refunded filter shows the row + totals",
  (r.body.items ?? []).some((i) => i.id === gift163.id)
    && r.body.totals.refundedTotal >= 40 && r.body.totals.totalGiven === 0,
  JSON.stringify(r.body).slice(0, 300));
r = await giver163(`/api/contributions/${gift163.id}/refund`,
  { method: "POST", body: JSON.stringify({}) });
check("Loop163 double refund -> 409 (not 500)", r.status === 409, `got ${r.status}`);
r = await giver163("/api/notifications");
check("Loop163 supporter notified (contribution_refunded)",
  (r.body.items ?? []).some((n) => n.type === "contribution_refunded"));
r = await creator163("/api/notifications");
check("Loop163 creator notified (contribution_refunded)",
  (r.body.items ?? []).some((n) => n.type === "contribution_refunded"));
r = await giver163(`/api/campaigns/by-slug/${camp163.slug}/contribute`,
  { method: "POST", body: JSON.stringify({ amount: 25, message: "spammy 163" }) });
const gift163b = r.body.contribution;
r = await admin("/api/admin/campaign-reports");
check("Loop163 admin recent contributions lists it for refund",
  (r.body.recentContributions ?? []).some((c) => c.id === gift163b.id),
  JSON.stringify(r.body).slice(0, 200));
r = await admin(`/api/contributions/${gift163b.id}/refund`,
  { method: "POST", body: JSON.stringify({}) });
check("Loop163 admin refund -> 200, raised back to 0",
  r.status === 200 && r.body.raised === 0, `got ${r.status} ${JSON.stringify(r.body)}`);
r = await giver163(`/api/campaigns/by-slug/${camp163.slug}/contribute`,
  { method: "POST", body: JSON.stringify({ amount: 100 }) });
const gift163c = r.body.contribution;
check("Loop163 $100 reaches goal -> funded",
  r.status === 200 && r.body.status === "funded", JSON.stringify(r.body));
r = await giver163(`/api/contributions/${gift163c.id}/refund`,
  { method: "POST", body: JSON.stringify({}) });
check("Loop163 refund below goal -> funded returns to live",
  r.status === 200 && r.body.revertedToLive === true
    && r.body.campaignStatus === "live" && r.body.raised === 0,
  `got ${r.status} ${JSON.stringify(r.body)}`);
r = await creator163("/api/campaigns/mine?pageSize=50");
check("Loop163 stored status is live again (My Campaigns)",
  (r.body.items ?? []).find((c) => c.slug === camp163.slug)?.status === "live",
  JSON.stringify(r.body).slice(0, 300));
r = await giver163(`/api/campaigns/by-slug/${camp163.slug}/contribute`,
  { method: "POST", body: JSON.stringify({ amount: 15 }) });
const gift163d = r.body.contribution;
check("Loop163 live-again campaign accepts contributions",
  r.status === 200 && r.body.raised === 15, JSON.stringify(r.body));
r = await creator163(`/api/campaigns/${camp163.id}`, { method: "PATCH",
  body: JSON.stringify({ action: "archive" }) });
check("Loop163 creator archives campaign", r.status === 200, `got ${r.status}`);
r = await giver163(`/api/contributions/${gift163d.id}/refund`,
  { method: "POST", body: JSON.stringify({}) });
check("Loop163 refund on archived campaign allowed, status stays archived",
  r.status === 200 && r.body.campaignStatus === "archived"
    && r.body.revertedToLive === false,
  `got ${r.status} ${JSON.stringify(r.body)}`);
r = await admin(`/api/contributions/00000000-0000-0000-0000-000000000000/refund`,
  { method: "POST", body: JSON.stringify({}) });
check("Loop163 admin refund missing id -> 404", r.status === 404, `got ${r.status}`);
r = await giver163(`/api/contributions/00000000-0000-0000-0000-000000000000/refund`,
  { method: "POST", body: JSON.stringify({}) });
check("Loop163 non-owner refund missing id -> 403", r.status === 403, `got ${r.status}`);

// --- Loop 164: live title/story edit notifies supporters + admins ---
const { c: creator164 } = await signup("Creator164", `creator164-${stamp}@example.com`);
const oldTitle164 = `Loop164 school books ${stamp}`;
const newTitle164 = `Loop164 luxury party ${stamp}`;
r = await creator164("/api/campaigns", { method: "POST",
  body: JSON.stringify({ ...campaignBody({ title: oldTitle164 }),
    action: "submit" }) });
const camp164 = r.body.campaign;
check("Loop164 new campaign has no edited marker",
  r.status === 201 && !camp164.contentEditedAt, JSON.stringify(r.body));
await admin(`/api/admin/campaigns/${camp164.id}`, { method: "POST",
  body: JSON.stringify({ action: "approve" }) });
const { c: supporter164 } = await signup("Supporter164", `supporter164-${stamp}@example.com`);
r = await supporter164(`/api/campaigns/by-slug/${camp164.slug}/contribute`,
  { method: "POST", body: JSON.stringify({ amount: 100 }) });
check("Loop164 supporter contributes $100", r.status === 200, JSON.stringify(r.body));
r = await creator164(`/api/campaigns/${camp164.id}`, { method: "PATCH",
  body: JSON.stringify({ ...campaignBody({
    title: newTitle164,
    story: `${story} Completely new plan after launch.` }),
    action: "save" }) });
check("Loop164 live title/story edit -> 200, marker set, goal/status unchanged",
  r.status === 200 && Boolean(r.body.campaign.contentEditedAt)
    && r.body.campaign.status === "live"
    && r.body.campaign.goalAmount === 500,
  JSON.stringify(r.body));
r = await supporter164("/api/notifications");
const editedNotices164 = (r.body.items ?? [])
  .filter((n) => n.type === "campaign_edited");
check("Loop164 supporter notified with old + new title",
  editedNotices164.length === 1
    && editedNotices164[0].body.includes(oldTitle164)
    && editedNotices164[0].body.includes(newTitle164),
  JSON.stringify(editedNotices164));
r = await admin("/api/notifications");
check("Loop164 admin notified with old + new title",
  (r.body.items ?? []).some((n) => n.type === "campaign_edited"
    && n.body.includes(oldTitle164) && n.body.includes(newTitle164)),
  JSON.stringify((r.body.items ?? []).slice(0, 3)));
r = await creator164("/api/notifications");
check("Loop164 creator not notified about own edit",
  !(r.body.items ?? []).some((n) => n.type === "campaign_edited"));
const page164 = await (await fetch(`${BASE}/campaigns/${camp164.slug}`)).text();
check("Loop164 detail page shows Edited after launch marker",
  page164.includes("Edited after launch") && page164.includes(newTitle164));
r = await creator164(`/api/campaigns/${camp164.id}`, { method: "PATCH",
  body: JSON.stringify({ ...campaignBody({
    title: newTitle164, goalAmount: 999,
    story: `${story} Completely new plan after launch.` }),
    action: "save" }) });
check("Loop164 goal still locked after edit -> 400",
  r.status === 400 && /locked/.test(r.body.error ?? ""), JSON.stringify(r.body));
r = await creator164(`/api/campaigns/${camp164.id}`, { method: "PATCH",
  body: JSON.stringify({ ...campaignBody({
    title: `Loop164 renamed again ${stamp}`,
    story: `${story} Completely new plan after launch.` }),
    action: "save" }) });
check("Loop164 second edit same day -> 200", r.status === 200, JSON.stringify(r.body));
r = await supporter164("/api/notifications");
check("Loop164 24h cap: second edit sends no second notice",
  (r.body.items ?? []).filter((n) => n.type === "campaign_edited").length === 1,
  JSON.stringify(r.body.items?.filter((n) => n.type === "campaign_edited")));
r = await creator164("/api/campaigns", { method: "POST",
  body: JSON.stringify({ ...campaignBody({ title: `Loop164 draft ${stamp}` }),
    action: "draft" }) });
const draft164 = r.body.campaign;
r = await creator164(`/api/campaigns/${draft164.id}`, { method: "PATCH",
  body: JSON.stringify({ ...campaignBody({
    title: `Loop164 draft renamed ${stamp}` }), action: "save" }) });
check("Loop164 draft edit sets no marker",
  r.status === 200 && !r.body.campaign.contentEditedAt, JSON.stringify(r.body));

// --- Loop 165: wrong-type notification id must not mark all read ---
const { c: user165 } = await signup("User165", `user165-${stamp}@example.com`);
r = await user165(`/api/campaigns/by-slug/${camp164.slug}/contribute`,
  { method: "POST", body: JSON.stringify({ amount: 10 }) });
check("Loop165 setup contribution -> 200", r.status === 200, JSON.stringify(r.body));
r = await user165("/api/notifications");
const unread165 = r.body.unread;
check("Loop165 setup has unread notifications", unread165 >= 1, `unread=${unread165}`);
for (const [label, badId] of [
  ["number", 12345], ["null", null], ["array", ["x"]],
  ["empty string", ""], ["object", { id: "x" }], ["boolean", true],
]) {
  r = await user165("/api/notifications", { method: "POST",
    body: JSON.stringify({ id: badId }) });
  check(`Loop165 id ${label} -> 400 Invalid notification id.`,
    r.status === 400 && r.body.error === "Invalid notification id.",
    `got ${r.status} ${JSON.stringify(r.body)}`);
}
r = await user165("/api/notifications");
check("Loop165 unread unchanged after bad ids", r.body.unread === unread165,
  `unread=${r.body.unread} was ${unread165}`);
r = await user165("/api/notifications", { method: "POST",
  body: JSON.stringify({}) });
check("Loop165 mark-all {} still works",
  r.status === 200 && r.body.unread === 0, JSON.stringify(r.body).slice(0, 200));

// --- Loop 166: admin audit log + deactivate notice + history labels ---
const targetEmail166 = `target166-${stamp}@example.com`;
await signup("Target166", targetEmail166);
r = await admin(`/api/admin/users?search=${targetEmail166}`);
const targetRow166 = r.body.items.find((u) => u.email === targetEmail166);
for (const action of ["verify", "promote", "demote", "unverify",
                      "deactivate", "reactivate"]) {
  r = await admin(`/api/admin/users/${targetRow166.id}`, { method: "POST",
    body: JSON.stringify(action === "verify"
      ? { action, reason: "Audit test verification" } : { action }) });
  check(`Loop166 admin ${action} -> 200`, r.status === 200, JSON.stringify(r.body));
}
// Deactivate killed the session; sign in again after reactivation.
const target166 = client();
r = await target166("/api/auth/login", { method: "POST",
  body: JSON.stringify({ email: targetEmail166, password: "hopevia-test-123" }) });
check("Loop166 target signs in again after reactivation", r.status === 200,
  `got ${r.status}`);
r = await target166("/api/notifications");
check("Loop166 deactivate notice readable after reactivation",
  (r.body.items ?? []).some((n) => n.type === "account_deactivated")
    && (r.body.items ?? []).some((n) => n.type === "account_reactivated"),
  JSON.stringify((r.body.items ?? []).map((n) => n.type)));
r = await admin("/api/admin/branding", { method: "POST",
  body: JSON.stringify({ siteName: "AuditTest166",
    tagline: "Small help. Big change.", primaryColor: "#009688",
    logoUrl: null }) });
check("Loop166 branding rename saves", r.status === 200, `got ${r.status}`);
r = await admin("/api/admin/branding", { method: "POST",
  body: JSON.stringify({ siteName: "Hopevia",
    tagline: "Small help. Big change.", primaryColor: "#009688",
    logoUrl: null }) });
check("Loop166 branding restored", r.status === 200, `got ${r.status}`);
r = await admin("/api/admin/activity");
const audit166 = r.body.items ?? [];
const targetAudit166 = audit166.filter((e) => e.targetId === targetRow166.id);
check("Loop166 audit lists all 6 user actions with actor + time + target",
  r.status === 200
    && ["verify", "promote", "demote", "unverify", "deactivate", "reactivate"]
      .every((a) => targetAudit166.some((e) => e.action === a
        && e.actorLabel && e.targetLabel.includes("Target166")
        && !Number.isNaN(Date.parse(e.createdAt)))),
  JSON.stringify(targetAudit166));
check("Loop166 audit promote detail shows user -> admin",
  targetAudit166.some((e) => e.action === "promote"
    && /user -> admin/.test(e.detail)), JSON.stringify(targetAudit166));
check("Loop166 audit lists branding change old -> new",
  audit166.some((e) => e.action === "branding_update"
    && e.detail.includes("AuditTest166") && e.actorLabel),
  JSON.stringify(audit166.filter((e) => e.action === "branding_update").slice(0, 2)));
r = await target166("/api/admin/activity");
check("Loop166 non-admin activity -> 403", r.status === 403, `got ${r.status}`);
r = await client()("/api/admin/activity");
check("Loop166 guest activity -> 401", r.status === 401, `got ${r.status}`);
const activityPage166 = await admin("/admin/activity");
check("Loop166 activity page route renders (client shell)",
  activityPage166.status === 200
    && activityPage166.text.includes("Loading admin activity"),
  `got ${activityPage166.status}`);
// History labels: creator164's campaign was approved by admin.
r = await creator164("/api/campaigns/mine?pageSize=50");
const mine164 = (r.body.items ?? []).find((c) => c.id === camp164.id);
const history164 = mine164?.history ?? [];
check("Loop166 history labels: You + Hopevia team, no raw ids",
  history164.some((h) => h.changedByLabel === "You")
    && history164.some((h) => h.newStatus === "live"
      && h.changedByLabel === "Hopevia team")
    && history164.every((h) => !("changedBy" in h))
    && !JSON.stringify(history164).includes("demo-admin"),
  JSON.stringify(history164));


// --- Loop 167: admin review queue context, search, pagination, FIFO ---
const { c: creator167 } = await signup("Creator167", `creator167-${stamp}@example.com`);
const titleA167 = `Loop167 Alpha resubmit ${stamp}`;
const longStory167 = `${story} `.repeat(12); // > 600 chars: preview truncation
r = await creator167("/api/campaigns", { method: "POST",
  body: JSON.stringify({ ...campaignBody({
    title: titleA167, story: longStory167,
    imageUrl: "https://example.com/loop167-image.jpg" }),
    action: "submit" }) });
const campA167 = r.body.campaign;
check("Loop167 campaign A submitted", r.status === 201, JSON.stringify(r.body));
r = await admin(`/api/admin/campaigns/${campA167.id}`, { method: "POST",
  body: JSON.stringify({ action: "reject",
    reason: "Loop167 budget tafseel nahi hai" }) });
check("Loop167 admin rejects A with reason", r.status === 200, JSON.stringify(r.body));
const titleB167 = `Loop167 Beta waiting ${stamp}`;
r = await creator167("/api/campaigns", { method: "POST",
  body: JSON.stringify({ ...campaignBody({ title: titleB167 }),
    action: "submit" }) });
const campB167 = r.body.campaign;
await sleep(10);
r = await creator167(`/api/campaigns/${campA167.id}`, { method: "PATCH",
  body: JSON.stringify({ ...campaignBody({
    title: titleA167, story: `${longStory167} Budget tafseel add kar di.`,
    imageUrl: "https://example.com/loop167-image.jpg" }),
    action: "submit" }) });
check("Loop167 A resubmitted -> pending",
  r.status === 200 && r.body.campaign.status === "pending", JSON.stringify(r.body));
r = await admin(`/api/admin/overview?q=${encodeURIComponent(titleA167)}`);
const queueA167 = (r.body.pending ?? [])[0];
check("Loop167 search by title finds exactly A",
  r.status === 200 && r.body.pending.length === 1
    && r.body.pendingPage.total === 1 && queueA167.id === campA167.id,
  JSON.stringify(r.body.pendingPage));
check("Loop167 resubmitted badge data: attempts 2 + previous rejection reason",
  queueA167.review.resubmitted === true && queueA167.review.attempts === 2
    && queueA167.review.previousRejection.reason.includes("budget tafseel")
    && Boolean(queueA167.review.previousRejection.at)
    && Boolean(queueA167.review.submittedAt),
  JSON.stringify(queueA167.review));
check("Loop167 creator track record + image in queue payload",
  queueA167.review.creatorCampaigns >= 2
    && queueA167.imageUrl === "https://example.com/loop167-image.jpg",
  JSON.stringify(queueA167.review));
check("Loop167 story ships as 600-char preview only",
  queueA167.storyTruncated === true && queueA167.story.length === 600,
  `len=${queueA167.story.length}`);
r = await admin(`/api/campaigns/${campA167.id}`);
check("Loop167 admin can load the full story on demand",
  r.status === 200 && r.body.campaign.story.length > 600,
  `len=${r.body.campaign?.story?.length}`);
r = await admin(`/api/admin/overview?q=Loop167&pageSize=10`);
const order167 = (r.body.pending ?? []).map((c) => c.id);
check("Loop167 FIFO by latest submission: B (waiting) before A (resubmitted)",
  order167.indexOf(campB167.id) >= 0
    && order167.indexOf(campB167.id) < order167.indexOf(campA167.id),
  order167.join(","));
r = await admin("/api/admin/overview?q=Creator167&pageSize=10");
check("Loop167 search by creator name finds both",
  r.body.pendingPage.total === 2, JSON.stringify(r.body.pendingPage));
r = await admin("/api/admin/overview?q=zzznomatch167");
check("Loop167 no-match search -> empty queue, total 0",
  r.status === 200 && r.body.pending.length === 0
    && r.body.pendingPage.total === 0, JSON.stringify(r.body.pendingPage));
r = await admin("/api/admin/overview?page=1&pageSize=1");
const page1First167 = r.body.pending[0]?.id;
check("Loop167 pagination page 1 has 1 item + totals",
  r.body.pending.length === 1 && r.body.pendingPage.pageSize === 1
    && r.body.pendingPage.total >= 2 && r.body.pendingPage.totalPages >= 2,
  JSON.stringify(r.body.pendingPage));
r = await admin("/api/admin/overview?page=2&pageSize=1");
check("Loop167 pagination page 2 is a different campaign",
  r.body.pending.length === 1 && r.body.pending[0].id !== page1First167,
  JSON.stringify(r.body.pendingPage));
r = await admin("/api/notifications");
check("Loop167 resubmission notification has its own title",
  (r.body.items ?? []).some((n) => n.title === "Campaign resubmitted for review"
    && n.body.includes(titleA167)),
  JSON.stringify((r.body.items ?? []).slice(0, 3)));

// --- Loop 168: dashboard supporters/archived/weekly + mine status filter ---
const { c: creator168 } = await signup("Creator168", `creator168-${stamp}@example.com`);
const { c: supporter168 } = await signup("Supporter168", `supporter168-${stamp}@example.com`);
const camps168 = [];
for (const label of ["Alpha", "Beta"]) {
  r = await creator168("/api/campaigns", { method: "POST",
    body: JSON.stringify({ ...campaignBody({
      title: `Loop168 ${label} ${stamp}`, goalAmount: 1000 }),
      action: "submit" }) });
  camps168.push(r.body.campaign);
  await admin(`/api/admin/campaigns/${r.body.campaign.id}`, { method: "POST",
    body: JSON.stringify({ action: "approve" }) });
}
await supporter168(`/api/campaigns/by-slug/${camps168[0].slug}/contribute`,
  { method: "POST", body: JSON.stringify({ amount: 100 }) });
await supporter168(`/api/campaigns/by-slug/${camps168[0].slug}/contribute`,
  { method: "POST", body: JSON.stringify({ amount: 50, isAnonymous: true }) });
await creator168(`/api/campaigns/by-slug/${camps168[0].slug}/contribute`,
  { method: "POST", body: JSON.stringify({ amount: 25 }) });
await supporter168(`/api/campaigns/by-slug/${camps168[1].slug}/contribute`,
  { method: "POST", body: JSON.stringify({ amount: 200 }) });
r = await creator168("/api/dashboard");
const dash168 = r.body;
check("Loop168 dashboard raised 375, supporters 1 (organizer excluded), 4 contributions",
  dash168.totals.raised === 375 && dash168.totals.supporters === 1
    && dash168.totals.contributions === 4,
  JSON.stringify(dash168.totals));
check("Loop168 campaign supporters count excludes organizer too",
  dash168.campaigns.find((c) => c.id === camps168[0].id)?.supporters === 1,
  JSON.stringify(dash168.campaigns.map((c) => [c.title, c.supporters])));
check("Loop168 weekly current bucket labelled This week with range",
  dash168.weekly[7].label === "This week"
    && dash168.weekly[7].rangeLabel.includes("–")
    && dash168.weekly[7].amount === 375,
  JSON.stringify(dash168.weekly[7]));
r = await creator168(`/api/campaigns/${camps168[1].id}`, { method: "PATCH",
  body: JSON.stringify({ action: "archive" }) });
check("Loop168 archive Beta -> 200", r.status === 200, JSON.stringify(r.body));
r = await creator168("/api/dashboard");
check("Loop168 archivedRaised reports the archived $200 inside the total",
  r.body.totals.raised === 375 && r.body.totals.archivedRaised === 200,
  JSON.stringify(r.body.totals));
r = await supporter168("/api/contributions/mine?status=bogus");
check("Loop168 bogus contribution status filter -> 400",
  r.status === 400 && /Unknown contribution status/.test(r.body.error ?? ""),
  `got ${r.status} ${JSON.stringify(r.body)}`);
r = await supporter168("/api/contributions/mine?status=completed");
check("Loop168 valid status filter still works (3 completed)",
  r.status === 200 && r.body.total === 3, JSON.stringify(r.body).slice(0, 200));


// --- Loop 169: self-review label + withdraw notify ---
const { readFileSync: readFileSync169 } = await import("node:fs");
const read = (f) => readFileSync169(new URL(`../${f}`, import.meta.url), "utf8");
const { c: creator169 } = await signup("Creator169", `creator169-${stamp}@example.com`);
r = await creator169("/api/campaigns", { method: "POST",
  body: JSON.stringify({ ...campaignBody({
    title: `Loop169 withdraw ${stamp}` }), action: "submit" }) });
const camp169 = r.body.campaign;
r = await creator169(`/api/campaigns/${camp169.id}`, { method: "PATCH",
  body: JSON.stringify({ action: "archive" }) });
check("Loop169 pending withdraw -> 200 archived",
  r.status === 200 && r.body.campaign.status === "archived", JSON.stringify(r.body));
r = await admin("/api/notifications?limit=100");
check("Loop169 admin notified campaign withdrawn from review",
  (r.body.items ?? []).some((n) => n.campaignId === camp169.id
    && n.title === "Campaign withdrawn from review"),
  JSON.stringify((r.body.items ?? []).slice(0, 3)));
r = await admin("/api/campaigns", { method: "POST",
  body: JSON.stringify({ ...campaignBody({
    title: `Loop169 admin own ${stamp}` }), action: "submit" }) });
const own169 = r.body.campaign;
r = await admin("/api/notifications?limit=100");
check("Loop169 admin gets no waiting-for-review notice for own campaign",
  !(r.body.items ?? []).some((n) => n.campaignId === own169.id
    && n.type === "campaign_submitted"), "");
r = await admin(`/api/admin/overview?q=${encodeURIComponent("Loop169 admin own")}`);
check("Loop169 queue flags isOwnCampaign for admin's own campaign",
  (r.body.pending ?? []).some((c) => c.id === own169.id
    && c.review.isOwnCampaign === true), JSON.stringify(r.body.pending));
r = await admin(`/api/admin/campaigns/${own169.id}`, { method: "POST",
  body: JSON.stringify({ action: "approve" }) });
check("Loop169 self-approve still allowed (single-admin) -> live",
  r.status === 200 && r.body.campaign.status === "live", JSON.stringify(r.body));
r = await admin("/api/campaigns/mine?pageSize=50");
const ownRow169 = (r.body.items ?? []).find((c) => c.id === own169.id);
check("Loop169 history labels the self-approval",
  (ownRow169?.history ?? []).some((h) =>
    /Self-approved/.test(h.reason ?? "")), JSON.stringify(ownRow169?.history));
check("Loop169 my-campaigns Withdraw label + permanent confirm (source)",
  read("app/my-campaigns/page.tsx").includes("Withdraw")
    && read("app/my-campaigns/page.tsx").includes("archived permanently"), "");
check("Loop169 admin page Your campaign badge (source)",
  read("app/admin/page.tsx").includes("Your campaign"), "");

// --- Loop 170: self-verify guard + reason + badge places ---
r = await admin("/api/me");
const adminId170 = r.body.profile.id;
r = await admin(`/api/admin/users/${adminId170}`, { method: "POST",
  body: JSON.stringify({ action: "unverify" }) });
check("Loop170 admin self-unverify -> 400", r.status === 400, `got ${r.status}`);
const { c: user170 } = await signup("User170", `user170-${stamp}@example.com`);
r = await admin("/api/admin/users?search=User170");
const row170 = r.body.items.find((u) => u.email === `user170-${stamp}@example.com`);
r = await admin(`/api/admin/users/${row170.id}`, { method: "POST",
  body: JSON.stringify({ action: "verify" }) });
check("Loop170 verify without reason -> 400", r.status === 400, `got ${r.status}`);
r = await admin(`/api/admin/users/${row170.id}`, { method: "POST",
  body: JSON.stringify({ action: "verify",
    reason: "Identity checked in person Loop170" }) });
check("Loop170 verify with reason -> 200 + verifiedAt",
  r.status === 200 && r.body.user.isVerified === true && !!r.body.user.verifiedAt,
  JSON.stringify(r.body));
r = await admin("/api/admin/activity?limit=200");
check("Loop170 audit log records verify reason + actor",
  (r.body.items ?? []).some((e) => e.action === "verify"
    && e.targetId === row170.id
    && e.detail.includes("Identity checked in person Loop170")
    && e.actorLabel), JSON.stringify((r.body.items ?? []).slice(0, 3)));
check("Loop170 card + detail header show verified badge (source)",
  read("components/CampaignCard.tsx").includes("✓ Verified")
    && read("app/campaigns/[slug]/page.tsx").includes("✓ Verified creator"), "");
check("Loop170 schema self-verify guard present",
  read("supabase/schema.sql").includes(
    "You cannot change your own verified label"), "");

// --- Loop 171: write-flood rate limits + login email cap ---
{
  // Signup flood from one IP: 10 accounts, the 11th is 429.
  let last171 = null;
  for (let i = 1; i <= 11; i++) {
    last171 = await client()("/api/auth/signup", { method: "POST",
      headers: { "x-forwarded-for": "10.171.250.1" },
      body: JSON.stringify({ name: `Flood171 ${i}`,
        email: `flood171-${i}-${stamp}@example.com`,
        password: "hopevia-test-123" }) });
    if (i <= 10 && last171.status !== 201) break;
  }
  check("Loop171 signup flood: 11th account from one IP -> 429",
    last171.status === 429, `got ${last171.status}`);

  // Campaign submit flood: 5 into the review queue, 6th is 429,
  // but a draft still saves (separate, higher cap).
  const { c: creator171 } = await signup("Creator171",
    `creator171-${stamp}@example.com`);
  let first171 = null;
  for (let i = 1; i <= 5; i++) {
    r = await creator171("/api/campaigns", { method: "POST",
      body: JSON.stringify(campaignBody({
        title: `Loop171 submit ${i} ${stamp}`, action: "submit" })) });
    if (i === 1) first171 = r.body.campaign ?? r.body;
    if (r.status !== 201) break;
  }
  check("Loop171 five submits within the hour -> 201", r.status === 201,
    `got ${r.status}`);
  r = await creator171("/api/campaigns", { method: "POST",
    body: JSON.stringify(campaignBody({
      title: `Loop171 submit 6 ${stamp}`, action: "submit" })) });
  check("Loop171 6th submit within the hour -> 429", r.status === 429,
    `got ${r.status} ${JSON.stringify(r.body)}`);
  r = await creator171("/api/campaigns", { method: "POST",
    body: JSON.stringify(campaignBody({
      title: `Loop171 draft ${stamp}`, action: "draft" })) });
  check("Loop171 draft still saves after submit cap", r.status === 201,
    `got ${r.status}`);

  // Updates flood on the approved first campaign: 10 post, 11th 429.
  r = await admin(`/api/admin/campaigns/${first171.id}`, { method: "POST",
    body: JSON.stringify({ action: "approve" }) });
  check("Loop171 first campaign approved live", r.status === 200,
    `got ${r.status}`);
  for (let i = 1; i <= 10; i++) {
    r = await creator171(`/api/campaigns/${first171.id}/updates`,
      { method: "POST", body: JSON.stringify({
        title: `Loop171 update ${i}`,
        body: `Update body ${i} with enough text for validation.` }) });
    if (r.status !== 201) break;
  }
  check("Loop171 ten updates within the hour -> 201", r.status === 201,
    `got ${r.status}`);
  r = await creator171(`/api/campaigns/${first171.id}/updates`,
    { method: "POST", body: JSON.stringify({
      title: "Loop171 update 11",
      body: "Update body 11 with enough text for validation." }) });
  check("Loop171 11th update within the hour -> 429", r.status === 429,
    `got ${r.status}`);

  // Settings rename flood: 30 renames, the 31st is 429.
  for (let i = 1; i <= 30; i++) {
    r = await creator171("/api/settings", { method: "PATCH",
      body: JSON.stringify({ name: `Creator171 ${i}` }) });
    if (r.status !== 200) break;
  }
  check("Loop171 thirty renames within the hour -> 200", r.status === 200,
    `got ${r.status}`);
  r = await creator171("/api/settings", { method: "PATCH",
    body: JSON.stringify({ name: "Creator171 31" }) });
  check("Loop171 31st rename within the hour -> 429", r.status === 429,
    `got ${r.status}`);

  // Login guessing spread across IPs: 30 failures (each a new IP)
  // are 401, then the email-alone cap makes the next try 429 even
  // from a fresh IP with the correct password.
  const victim171 = `victim171-${stamp}@example.com`;
  await signup("Victim171", victim171);
  let all401 = true;
  for (let i = 1; i <= 30; i++) {
    r = await client()("/api/auth/login", { method: "POST",
      headers: { "x-forwarded-for": `10.171.251.${i}` },
      body: JSON.stringify({ email: victim171, password: "wrong-pass-171" }) });
    if (r.status !== 401) { all401 = false; break; }
  }
  check("Loop171 30 distributed wrong logins -> 401 each", all401,
    `last got ${r.status}`);
  r = await client()("/api/auth/login", { method: "POST",
    headers: { "x-forwarded-for": "10.171.251.99" },
    body: JSON.stringify({ email: victim171, password: "hopevia-test-123" }) });
  check("Loop171 email-alone cap -> 429 even from a fresh IP",
    r.status === 429, `got ${r.status}`);
}


// --- Loop 172: admin decision race (conditional status transition) ---
{
  const { c: creator172 } = await signup("Creator172",
    `creator172-${stamp}@example.com`);
  const submit172 = async (label) => {
    const rr = await creator172("/api/campaigns", { method: "POST",
      body: JSON.stringify({ ...campaignBody({
        title: `Loop172 ${label} ${stamp}` }), action: "submit" }) });
    return rr.body.campaign;
  };
  const adminAct172 = (id, action, extra = {}) =>
    admin(`/api/admin/campaigns/${id}`, { method: "POST",
      body: JSON.stringify({ action, ...extra }) });
  const decisionNotices172 = async (id) => {
    const rr = await creator172("/api/notifications?limit=100");
    return (rr.body.items ?? []).filter((n) => n.campaignId === id
      && ["campaign_approved", "campaign_rejected"].includes(n.type));
  };

  // Parallel approve + reject: exactly one wins, one 400, one notice.
  const race172 = await submit172("race");
  const [ap172, rj172] = await Promise.all([
    adminAct172(race172.id, "approve"),
    adminAct172(race172.id, "reject",
      { reason: "Loop172 parallel rejection reason" }),
  ]);
  check("Loop172 parallel approve+reject: one 200, one 400",
    [ap172.status, rj172.status].sort().join(",") === "200,400",
    `approve=${ap172.status} reject=${rj172.status}`);
  check("Loop172 creator gets exactly one decision notification",
    (await decisionNotices172(race172.id)).length === 1, "");

  // Ten parallel approves: one 200, nine 400, one notice.
  const ten172 = await submit172("ten");
  const tenResults172 = await Promise.all(
    Array.from({ length: 10 }, () => adminAct172(ten172.id, "approve")));
  check("Loop172 ten parallel approves: 1x 200, 9x 400",
    tenResults172.filter((x) => x.status === 200).length === 1
      && tenResults172.filter((x) => x.status === 400).length === 9,
    tenResults172.map((x) => x.status).join(","));
  check("Loop172 ten approves: exactly one approved notification",
    (await decisionNotices172(ten172.id)).length === 1, "");

  // Parallel approve + archive (Note): approve lands; archive either
  // lands after it (live -> archived, sequential) or is refused with
  // the already-decided 400 — never a silent double decision, and a
  // refused archive sends no archived notice.
  const arch172 = await submit172("archive-race");
  const [apA172, arA172] = await Promise.all([
    adminAct172(arch172.id, "approve"),
    adminAct172(arch172.id, "archive"),
  ]);
  const archNotices172 = (await creator172("/api/notifications?limit=100"))
    .body.items.filter((n) => n.campaignId === arch172.id
      && n.type === "campaign_archived");
  check("Loop172 approve+archive: approve 200, archive 200-or-400 consistent",
    apA172.status === 200 && [200, 400].includes(arA172.status)
      && (arA172.status === 200) === (archNotices172.length === 1),
    `approve=${apA172.status} archive=${arA172.status} notices=${archNotices172.length}`);

  // The live (Supabase) half cannot run in demo: assert the
  // conditional PATCH + already-decided mapping in source.
  const svc172 = read("lib/server/service.ts");
  check("Loop172 Supabase PATCH is conditional on expected status (source)",
    svc172.includes("&status=eq.${expectedStatus}")
      && svc172.includes("alreadyDecidedMessage(current.status)")
      && svc172.includes('null, undefined, "pending"'), "");
}

// --- Loop 173: admin direct-API delete + status-specific messages ---
{
  const schema173 = read("supabase/schema.sql");
  check("Loop173 schema: no admin for-all, admin delete is draft-only",
    !schema173.includes('create policy "campaigns admin all"')
      && schema173.includes('drop policy if exists "campaigns admin all"')
      && schema173.includes(
        'create policy "campaigns admin update" on public.campaigns for update')
      && schema173.includes(
        'create policy "campaigns admin delete draft" on public.campaigns for delete')
      && schema173.includes("public.is_admin() and status = 'draft'"), "");

  const { c: creator173 } = await signup("Creator173",
    `creator173-${stamp}@example.com`);
  const del173 = (c, id) => c(`/api/campaigns/${id}`, { method: "DELETE" });

  // One campaign walks pending -> rejected -> archived.
  r = await creator173("/api/campaigns", { method: "POST",
    body: JSON.stringify({ ...campaignBody({
      title: `Loop173 walk ${stamp}` }), action: "submit" }) });
  const walk173 = r.body.campaign;
  r = await del173(creator173, walk173.id);
  check("Loop173 pending delete message names review, not live",
    r.status === 400 && /waiting for review cannot be deleted/.test(r.body.error ?? ""),
    `got ${r.status} ${JSON.stringify(r.body)}`);
  await admin(`/api/admin/campaigns/${walk173.id}`, { method: "POST",
    body: JSON.stringify({ action: "reject",
      reason: "Loop173 rejection reason text" }) });
  r = await del173(creator173, walk173.id);
  check("Loop173 rejected delete message offers edit/resubmit or archive",
    r.status === 400 && /rejected campaign cannot be deleted/.test(r.body.error ?? ""),
    `got ${r.status} ${JSON.stringify(r.body)}`);
  await creator173(`/api/campaigns/${walk173.id}`, { method: "PATCH",
    body: JSON.stringify({ action: "archive" }) });
  r = await del173(creator173, walk173.id);
  check("Loop173 archived delete message is exact",
    r.status === 400
      && r.body.error === "An archived campaign cannot be deleted.",
    `got ${r.status} ${JSON.stringify(r.body)}`);

  // Second campaign walks live -> funded -> closed.
  r = await creator173("/api/campaigns", { method: "POST",
    body: JSON.stringify({ ...campaignBody({
      title: `Loop173 funded ${stamp}`, goalAmount: 500 }),
      action: "submit" }) });
  const fund173 = r.body.campaign;
  await admin(`/api/admin/campaigns/${fund173.id}`, { method: "POST",
    body: JSON.stringify({ action: "approve" }) });
  r = await del173(creator173, fund173.id);
  check("Loop173 live delete message says archive instead",
    r.status === 400 && /live campaign can be archived/.test(r.body.error ?? ""),
    `got ${r.status} ${JSON.stringify(r.body)}`);
  const { c: giver173 } = await signup("Giver173",
    `giver173-${stamp}@example.com`);
  await giver173(`/api/campaigns/by-slug/${fund173.slug}/contribute`,
    { method: "POST", body: JSON.stringify({ amount: 500 }) });
  r = await del173(creator173, fund173.id);
  check("Loop173 funded delete message says funded, archive instead",
    r.status === 400 && /funded campaign can be archived/.test(r.body.error ?? ""),
    `got ${r.status} ${JSON.stringify(r.body)}`);
  await admin(`/api/admin/campaigns/${fund173.id}`, { method: "POST",
    body: JSON.stringify({ action: "close" }) });
  r = await del173(creator173, fund173.id);
  check("Loop173 closed delete message keeps supporter record",
    r.status === 400 && /closed campaign cannot be deleted/.test(r.body.error ?? ""),
    `got ${r.status} ${JSON.stringify(r.body)}`);

  // Draft delete still works for the owner; admin non-owner still 403.
  r = await creator173("/api/campaigns", { method: "POST",
    body: JSON.stringify({ ...campaignBody({
      title: `Loop173 draft ${stamp}` }), action: "draft" }) });
  const draft173 = r.body.campaign;
  r = await del173(admin, draft173.id);
  check("Loop173 admin (non-owner) draft delete in app -> 403",
    r.status === 403, `got ${r.status}`);
  r = await del173(creator173, draft173.id);
  check("Loop173 owner draft delete still -> 200",
    r.status === 200, `got ${r.status} ${JSON.stringify(r.body)}`);
}


// --- Loop 174: closed campaign page (admin notice, labels, archive) ---
{
  const { c: creator174 } = await signup("Creator174",
    `creator174-${stamp}@example.com`);
  r = await creator174("/api/campaigns", { method: "POST",
    body: JSON.stringify({ ...campaignBody({
      title: `Loop174 closed ${stamp}` }), action: "submit" }) });
  const camp174 = r.body.campaign;
  await admin(`/api/admin/campaigns/${camp174.id}`, { method: "POST",
    body: JSON.stringify({ action: "approve" }) });
  await admin(`/api/admin/campaigns/${camp174.id}`, { method: "POST",
    body: JSON.stringify({ action: "close" }) });
  const adminUpdateNotifs174 = async () => {
    const nr = await admin("/api/notifications?limit=100");
    return (nr.body.items ?? []).filter((n) =>
      n.campaignId === camp174.id && n.type === "campaign_update");
  };
  // Owner may post a final update on the closed page, but the admin
  // who closed it hears about it (exactly once per 24h cap).
  r = await creator174(`/api/campaigns/${camp174.id}/updates`,
    { method: "POST", body: JSON.stringify({
      title: "Final update after close",
      body: "Loop174 final update body text for supporters." }) });
  check("Loop174 owner update on closed campaign -> 201",
    r.status === 201, `got ${r.status} ${JSON.stringify(r.body)}`);
  const upd174 = r.body.update;
  check("Loop174 admin notified of closed-campaign update",
    (await adminUpdateNotifs174()).length === 1, "");
  r = await creator174(
    `/api/campaigns/${camp174.id}/updates/${upd174.id}`,
    { method: "PATCH", body: JSON.stringify({
      title: "Final update edited",
      body: "Loop174 edited final update body text." }) });
  check("Loop174 owner edits closed-campaign update -> 200",
    r.status === 200, `got ${r.status} ${JSON.stringify(r.body)}`);
  check("Loop174 admin update notice capped at one per 24h",
    (await adminUpdateNotifs174()).length === 1, "");
  // Title edit on closed already notifies admins (Loop 164).
  const mine174 = await creator174("/api/campaigns/mine");
  const row174 = (mine174.body.items ?? [])
    .find((x) => x.id === camp174.id);
  r = await creator174(`/api/campaigns/${camp174.id}`, { method: "PATCH",
    body: JSON.stringify({ action: "save",
      ...campaignBody({ title: `Loop174 closed renamed ${stamp}` }),
      expectedUpdatedAt: row174.updatedAt }) });
  check("Loop174 owner title edit on closed -> 200",
    r.status === 200, `got ${r.status} ${JSON.stringify(r.body)}`);
  const editedNotifs174 = (await admin("/api/notifications?limit=100"))
    .body.items.filter((n) => n.campaignId === camp174.id
      && n.type === "campaign_edited");
  check("Loop174 admin notified of closed title edit (Loop164)",
    editedNotifs174.length === 1, `got ${editedNotifs174.length}`);
  // Owner cannot archive the closed record away; page stays visible.
  r = await creator174(`/api/campaigns/${camp174.id}`, { method: "PATCH",
    body: JSON.stringify({ action: "archive" }) });
  check("Loop174 owner archive closed -> 400 record stays",
    r.status === 400 && /closed campaign cannot be archived/
      .test(r.body.error ?? ""), `got ${r.status} ${JSON.stringify(r.body)}`);
  const page174 = await fetch(`${BASE}/campaigns/${camp174.slug}`);
  const html174 = await page174.text();
  // UIR8: similar-campaign cards below legitimately show their own
  // days-left, so scope this check to the campaign's own section.
  const own174 = html174.split("Similar")[0];
  check("Loop174 closed detail page 200, no days-left / be-the-first",
    page174.status === 200 && !own174.includes("days left")
      && !own174.includes("be the first to help")
      && own174.includes("No supporters."),
    `status=${page174.status}`);
  // Admin can still archive it if it must be hidden.
  r = await admin(`/api/admin/campaigns/${camp174.id}`, { method: "POST",
    body: JSON.stringify({ action: "archive" }) });
  check("Loop174 admin archive closed still -> 200",
    r.status === 200, `got ${r.status} ${JSON.stringify(r.body)}`);
  // Schema halves (demo cannot run them): guard + RPC branch.
  const schema174 = read("supabase/schema.sql");
  check("Loop174 schema guard + RPC admin-on-closed branch",
    schema174.includes(
      "A closed campaign cannot be archived by its creator.")
      && schema174.includes("camp.status = 'closed'\n                   and exists (select 1 from public.profiles"),
    "");
}

// --- Loop 175: most-funded exact ratio + fixed tiebreakers ---
{
  const { c: creator175 } = await signup("Creator175",
    `creator175-${stamp}@example.com`);
  const { c: giver175 } = await signup("Giver175",
    `giver175-${stamp}@example.com`);
  const mk175 = async (label, goal, give) => {
    const cr = await creator175("/api/campaigns", { method: "POST",
      body: JSON.stringify({ ...campaignBody({
        title: `Loop175 ${label} ${stamp}`, goalAmount: goal }),
        action: "submit" }) });
    const camp = cr.body.campaign;
    await admin(`/api/admin/campaigns/${camp.id}`, { method: "POST",
      body: JSON.stringify({ action: "approve" }) });
    await giver175(`/api/campaigns/by-slug/${camp.slug}/contribute`,
      { method: "POST", body: JSON.stringify({ amount: give }) });
    return camp;
  };
  // Alpha 99.6% (rounds to 100), Bravo truly 100%, Charlie 99.4%.
  await mk175("Alpha", 10000, 9960);
  await mk175("Bravo", 100, 100);
  await mk175("Charlie", 1000, 994);
  const disc175 = await fetch(
    `${BASE}/discover?q=${encodeURIComponent(`Loop175 ${stamp}`)}`
    + "&sort=most-funded");
  const html175 = await disc175.text();
  const pos175 = ["Bravo", "Alpha", "Charlie"]
    .map((x) => html175.indexOf(`Loop175 ${x} ${stamp}`));
  check("Loop175 most-funded order Bravo(100%) > Alpha(99.6%) > Charlie(99.4%)",
    pos175.every((x) => x >= 0)
      && pos175[0] < pos175[1] && pos175[1] < pos175[2],
    `positions=${pos175.join(",")}`);
  const repo175 = read("lib/data/repository.ts");
  check("Loop175 ratio sort + tiebreaker + live order (source)",
    repo175.includes("ratio(b) - ratio(a)")
      && repo175.includes("a.slug.localeCompare(b.slug)")
      && repo175.includes("&order=created_at.desc,slug.asc"), "");
}

// --- Loop 176: idempotency key bound to campaign/amount/message ---
{
  const { c: creator176 } = await signup("Creator176",
    `creator176-${stamp}@example.com`);
  const { c: giver176 } = await signup("Giver176",
    `giver176-${stamp}@example.com`);
  const mk176 = async (label) => {
    const cr = await creator176("/api/campaigns", { method: "POST",
      body: JSON.stringify({ ...campaignBody({
        title: `Loop176 ${label} ${stamp}` }), action: "submit" }) });
    const camp = cr.body.campaign;
    await admin(`/api/admin/campaigns/${camp.id}`, { method: "POST",
      body: JSON.stringify({ action: "approve" }) });
    return camp;
  };
  const alpha176 = await mk176("Alpha");
  const beta176 = await mk176("Beta");
  const key176 = `loop176-key-${stamp}`;
  const give176 = (camp, body) => giver176(
    `/api/campaigns/by-slug/${camp.slug}/contribute`,
    { method: "POST", body: JSON.stringify(body) });
  r = await give176(alpha176, { amount: 25, idempotencyKey: key176 });
  check("Loop176 first contribution -> 200 raised 25",
    r.status === 200 && r.body.raised === 25 && r.body.duplicate === false,
    JSON.stringify(r.body));
  r = await give176(alpha176, { amount: 25, idempotencyKey: key176 });
  check("Loop176 exact retry -> duplicate, plain earlier-amount message",
    r.status === 200 && r.body.duplicate === true && r.body.raised === 25
      && /earlier demo contribution of \$25 was already recorded/
        .test(r.body.message ?? ""), JSON.stringify(r.body));
  r = await give176(beta176, { amount: 50, idempotencyKey: key176 });
  check("Loop176 same key other campaign -> 409, nothing recorded",
    r.status === 409 && /already recorded with different details/
      .test(r.body.error ?? ""), `got ${r.status} ${JSON.stringify(r.body)}`);
  r = await give176(alpha176, { amount: 50, idempotencyKey: key176 });
  check("Loop176 same key changed amount -> 409",
    r.status === 409, `got ${r.status} ${JSON.stringify(r.body)}`);
  r = await give176(alpha176,
    { amount: 25, message: "changed", idempotencyKey: key176 });
  check("Loop176 same key changed message -> 409",
    r.status === 409, `got ${r.status} ${JSON.stringify(r.body)}`);
  r = await give176(beta176, { amount: 50, idempotencyKey: `${key176}-b` });
  check("Loop176 fresh key on Beta -> 200 raised 50 (409s recorded nothing)",
    r.status === 200 && r.body.raised === 50, JSON.stringify(r.body));
  const long176 = "x".repeat(128);
  r = await give176(alpha176, { amount: 10, idempotencyKey: `${long176}AAAA` });
  check("Loop176 key over 128 chars -> 400, never truncated",
    r.status === 400 && /max 128/.test(r.body.error ?? ""),
    `got ${r.status} ${JSON.stringify(r.body)}`);
  r = await give176(beta176, { amount: 20, idempotencyKey: `${long176}BBBB` });
  check("Loop176 second over-long key -> 400 too (no silent collision)",
    r.status === 400, `got ${r.status} ${JSON.stringify(r.body)}`);
  check("Loop176 panel duplicate message + provider key (source)",
    read("components/ContributePanel.tsx").includes("result.duplicate")
      && read("lib/payments/provider.ts").includes("idempotencyKey: string | null")
      && read("supabase/schema.sql")
        .includes("contributions_idempotency_key_len"), "");
}


// --- Loop 177+178: derived funded stats + print polish ---
{
  const { readFileSync } = await import("node:fs");
  const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
  // Demo getStats returns labelled sample stats, so the Supabase path
  // is source-asserted (same approach as earlier live-only loops).
  const repo177 = read("lib/data/repository.ts");
  check("Loop177 getStats counts only visible campaigns' completed money",
    repo177.includes("visible.has(c.campaignId)")
      && repo177.includes('c.status === "completed" && visible.has'), "");
  check("Loop177 campaignsFunded derived raised>=goal, not stored status",
    repo177.includes("(raisedByCampaign.get(c.id) ?? 0) >= c.goalAmount")
      && !repo177.includes('campaigns.filter((c) => c.status === "funded")'), "");
  const css178 = read("app/globals.css");
  check("Loop178 print progressbar border + colour-adjust",
    css178.includes('[role="progressbar"] {')
      && css178.includes("print-color-adjust: exact")
      && css178.includes("border: 1px solid var(--color-muted)"), "");
  check("Loop178 artwork/panel/share/report hidden or shrunk in print",
    read("components/CampaignArt.tsx").includes("print:hidden")
      && read("components/CampaignImage.tsx").includes("print:h-40")
      && read("components/ContributePanel.tsx").includes("print:hidden")
      && read("components/ShareButton.tsx").includes('className="print:hidden"')
      && read("components/ReportCampaign.tsx").includes("print:hidden"), "");
  const detail178 = read("app/campaigns/[slug]/page.tsx");
  check("Loop178 detail print summary + URL via siteBaseUrl (source)",
    detail178.includes("hidden rounded-2xl border border-line p-4 print:block")
      && detail178.includes("{siteBaseUrl()}/campaigns/{campaign.slug}")
      && detail178.includes("print:hidden\">← Back to Discover"), "");
  // Rendered detail HTML carries the print-only summary + campaign
  // path (full URL when SITE_URL/Vercel env is set) and demo label.
  const guest178 = client();
  const disc178 = await guest178("/discover");
  const slug178 = disc178.text.match(/href="\/campaigns\/([a-z0-9-]+)"/)?.[1];
  const page178 = slug178 ? await guest178(`/campaigns/${slug178}`) : null;
  check("Loop178 detail HTML print summary, URL line, demo label",
    !!page178 && page178.status === 200
      && page178.text.includes("print:block")
      && page178.text.includes("Support this campaign:")
      && page178.text.includes(`/campaigns/${slug178}`)
      && page178.text.includes("raised of")
      && page178.text.includes("Demo contribution — no real money"),
    `slug=${slug178} status=${page178?.status}`);
  // Loop 179: mobile tap targets — standalone links/buttons >=44px tall.
  const footer179 = read("components/Footer.tsx");
  check("Loop179 footer links min-h-11",
    (footer179.match(/inline-flex min-h-11 items-center hover:text-heading/g) ?? []).length === 7, "");
  check("Loop179 back link + theme toggle + logo 44px",
    read("app/campaigns/[slug]/page.tsx").includes("inline-flex min-h-11 items-center text-sm font-semibold text-teal-dark print:hidden")
      && read("components/ThemeToggle.tsx").includes("flex h-11 min-w-11")
      && read("components/Header.tsx").includes("flex min-h-11 min-w-0 items-center"), "");
  const disc179 = read("app/discover/page.tsx");
  check("Loop179 discover chips py-3, no py-2 text-sm chips left anywhere",
    disc179.includes("px-4 py-3 text-sm") && !disc179.includes("px-4 py-2 text-sm"), "");
  const guest179 = client();
  const home179 = await guest179("/");
  check("Loop179 rendered home footer carries min-h-11 links",
    home179.status === 200 && home179.text.includes("min-h-11"), `status=${home179.status}`);
  // Loop 180: light placeholder contrast explicit (was browser-default
  // ~3.03:1); dark rule after it so dark still wins.
  const css180 = read("app/globals.css");
  check("Loop180 placeholder explicit both themes, dark after light",
    css180.includes("input::placeholder, textarea::placeholder { color: #5b6b78; opacity: 1; }")
      && css180.includes("html.dark input::placeholder, html.dark textarea::placeholder { color: #8299ad; opacity: 1; }")
      && css180.indexOf("#5b6b78; opacity") < css180.indexOf("#8299ad; opacity"), "");
  // Loop 181: viewport-fit cover + safe-area nav padding together,
  // and a CSS 16px floor for text fields (iOS zoom guard).
  check("Loop181 viewportFit cover + MobileNav safe-area padding",
    read("app/layout.tsx").includes('viewportFit: "cover"')
      && read("components/MobileNav.tsx").includes("pb-[env(safe-area-inset-bottom)]")
      && read("components/MobileNav.tsx").includes("pl-[env(safe-area-inset-left)]"), "");
  check("Loop181 input 16px floor in CSS + text-base in every inputCls",
    css180.includes("font-size: max(1rem, 1em)")
      && ["app/admin/branding/page.tsx", "app/settings/page.tsx",
          "components/CampaignForm.tsx", "components/AuthForm.tsx",
          "components/PasswordRecovery.tsx"]
        .every((f) => read(f).includes("px-4 py-3 text-base")), "");
  const guest181 = client();
  const home181 = await guest181("/");
  check("Loop181 rendered viewport meta carries viewport-fit=cover, no zoom-lock",
    home181.status === 200
      && home181.text.includes("viewport-fit=cover")
      && !home181.text.includes("maximum-scale")
      && !home181.text.includes("user-scalable"), `status=${home181.status}`);
  // Loop 182: tablet dead zone — top nav is lg:flex, so the bottom nav
  // must stay until lg too (was md:hidden: 768-1023px had no primary
  // navigation). Main/footer bottom padding extends to lg with it.
  check("Loop182 bottom nav until lg, top nav from lg, no gap",
    read("components/MobileNav.tsx").includes("lg:hidden")
      && !read("components/MobileNav.tsx").includes("md:hidden")
      && read("components/Header.tsx").includes("lg:flex"), "");
  check("Loop182 main/footer bottom padding until lg",
    read("app/layout.tsx").includes("pb-20 lg:pb-0")
      && read("components/Footer.tsx").includes("pb-24 lg:pb-0"), "");
  const guest182 = client();
  const home182 = await guest182("/");
  check("Loop182 rendered home carries lg:hidden bottom nav",
    home182.status === 200 && home182.text.includes("lg:hidden"),
    `status=${home182.status}`);
  // Loop 183: fractional page/pageSize floor to whole pages (was a
  // mid-list slice, "Showing 4-9", no page button selected).
  const guest183 = client();
  const frac183 = await guest183("/discover?page=1.5");
  check("Loop183 discover page=1.5 floors to page 1",
    frac183.status === 200 && /Showing[^]*?,1,/.test(frac183.text)
      && !/Showing[^]*?,4,/.test(frac183.text),
    `status=${frac183.status}`);
  const frac183b = await guest183("/discover?page=2.9");
  check("Loop183 discover page=2.9 floors to page 2",
    frac183b.status === 200 && /Showing[^]*?,7,/.test(frac183b.text),
    `status=${frac183b.status}`);
  const giver183 = client();
  await giver183("/api/auth/login", { method: "POST",
    body: JSON.stringify({ email: "user@hopevia.demo", password: "demo1234" }) });
  const mine183 = await giver183("/api/contributions/mine?page=1.5&pageSize=2.5");
  check("Loop183 contributions page/pageSize floored in reply",
    mine183.status === 200 && mine183.body.page === 1
      && mine183.body.items.length <= 2,
    `status=${mine183.status} page=${mine183.body?.page} items=${mine183.body?.items?.length}`);
  // Loop 184: duplicate ?category= on home must not 500 (array param).
  const dup184 = await guest183("/?category=health&category=education");
  check("Loop184 home duplicate category param 200, first value wins",
    dup184.status === 200, `status=${dup184.status}`);
  const dup184b = await guest183("/?category=health&category=health");
  check("Loop184 home same category twice 200",
    dup184b.status === 200, `status=${dup184b.status}`);
  // Loop 185: Discover pagination is windowed (first/last/current ±2
  // with ellipsis), never one numbered link per page at scale.
  const disc185 = read("app/discover/page.tsx");
  check("Loop185 discover uses pageWindow, no all-pages Array.from left",
    disc185.includes("pageWindow(result.page, result.totalPages)")
      && !disc185.includes("Array.from({ length: result.totalPages }"), "");
  const pag185 = read("lib/pagination.ts");
  check("Loop185 pageWindow caps at 9 items with ellipsis gaps",
    pag185.includes("totalPages <= 9") && pag185.includes('"ellipsis"')
      && pag185.includes("current - 2") && pag185.includes("current + 2"), "");
  const disc185Page = await guest183("/discover");
  check("Loop185 rendered discover pagination still links page 2",
    disc185Page.status === 200 && disc185Page.text.includes("page=2")
      && disc185Page.text.includes('aria-current="page"'),
    `status=${disc185Page.status}`);
}


// --- Loop 186: broken logo fallback + data-URL signature; logo URL
// credentials rejected (already fixed, regression-locked here) ---
{
  const cur186 = await admin("/api/branding");
  const base186 = cur186.body.branding;
  const save186 = (logoUrl) => admin("/api/admin/branding", {
    method: "POST",
    body: JSON.stringify({ siteName: base186.siteName,
      tagline: base186.tagline, primaryColor: base186.primaryColor,
      logoUrl }) });
  const fakePng186 = "data:image/png;base64," +
    Buffer.from("this is not a png at all").toString("base64");
  r = await save186(fakePng186);
  check("Loop186 fake PNG data logo -> 400 not a real image",
    r.status === 400 && /not a real PNG image/.test(r.body.error ?? ""),
    `got ${r.status} ${JSON.stringify(r.body)}`);
  const fakeSvg186 = "data:image/svg+xml;base64," +
    Buffer.from("<html>not svg</html>").toString("base64");
  r = await save186(fakeSvg186);
  check("Loop186 fake SVG data logo (no <svg) -> 400",
    r.status === 400 && /not a real SVG image/.test(r.body.error ?? ""),
    `got ${r.status} ${JSON.stringify(r.body)}`);
  const realPng186 = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=";
  r = await save186(realPng186);
  check("Loop186 real minimal PNG data logo -> 200",
    r.status === 200 && r.body.branding.logoUrl === realPng186,
    `got ${r.status} ${JSON.stringify(r.body).slice(0, 200)}`);
  r = await save186("https://logoUser:secretPass@example.com/logo.png");
  check("Loop186 logo URL with username/password -> 400",
    r.status === 400 && /username or password/.test(r.body.error ?? ""),
    `got ${r.status} ${JSON.stringify(r.body)}`);
  r = await save186(base186.logoUrl);
  check("Loop186 branding restored after logo tests", r.status === 200,
    `got ${r.status}`);
  check("Loop186 header + preview onError fallback to initial (source)",
    read("components/Header.tsx").includes("onError={() => setFailedLogoSrc(branding.logoUrl)}")
      && read("components/Header.tsx").includes("failedLogoSrc !== branding.logoUrl")
      && read("app/admin/branding/page.tsx").includes("onError={() => setFailedPreviewSrc(previewLogo)}")
      && read("app/admin/branding/page.tsx").includes("Logo could not be loaded"), "");
  check("Loop186 signature check in validate + sanitize (source)",
    (read("lib/server/branding.ts").match(/dataLogoSignatureOk\(/g) ?? []).length >= 3, "");
}

// --- Loop 187: admin users pagination, role whitelist, totals ---
{
  r = await admin("/api/admin/users?role=bogus");
  check("Loop187 role=bogus -> 400", r.status === 400
    && /Role filter must be/.test(r.body.error ?? ""),
    `got ${r.status} ${JSON.stringify(r.body)}`);
  r = await admin("/api/admin/users?role=ADMIN");
  check("Loop187 role=ADMIN (case) -> 400", r.status === 400,
    `got ${r.status} ${JSON.stringify(r.body)}`);
  const p1 = await admin("/api/admin/users?page=1&pageSize=2");
  const p2 = await admin("/api/admin/users?page=2&pageSize=2");
  const ids1 = new Set((p1.body.items ?? []).map((u) => u.id));
  check("Loop187 pagination page1/page2 pageSize=2 disjoint",
    p1.status === 200 && p2.status === 200
      && p1.body.items.length === 2 && p2.body.items.length === 2
      && p1.body.page === 1 && p2.body.page === 2
      && p1.body.pageSize === 2
      && p2.body.items.every((u) => !ids1.has(u.id)),
    JSON.stringify({ p1: p1.body.page, p2: p2.body.page,
      n1: p1.body.items?.length, n2: p2.body.items?.length }));
  check("Loop187 unfiltered total == totalAll, totalPages consistent",
    p1.body.total === p1.body.totalAll && p1.body.totalAll > 4
      && p1.body.totalPages === Math.ceil(p1.body.total / 2),
    JSON.stringify({ total: p1.body.total, totalAll: p1.body.totalAll,
      totalPages: p1.body.totalPages }));
  const usersOnly = await admin("/api/admin/users?role=user&pageSize=50");
  const adminsOnly = await admin(
    "/api/admin/users?role=admin&status=active&pageSize=50");
  check("Loop187 total is filtered, totalAll unfiltered",
    usersOnly.body.total < usersOnly.body.totalAll
      && usersOnly.body.items.every((u) => u.role === "user")
      && usersOnly.body.totalAll === p1.body.totalAll,
    JSON.stringify({ total: usersOnly.body.total,
      totalAll: usersOnly.body.totalAll }));
  check("Loop187 activeAdmins is global (present on user-only view)",
    usersOnly.body.activeAdmins === adminsOnly.body.total
      && usersOnly.body.activeAdmins >= 1
      && usersOnly.body.items.every((u) => u.role !== "admin"),
    JSON.stringify({ activeAdmins: usersOnly.body.activeAdmins,
      admins: adminsOnly.body.total }));
  const beyond = await admin("/api/admin/users?page=9999&pageSize=2");
  check("Loop187 page beyond last clamps to last page",
    beyond.body.page === beyond.body.totalPages
      && beyond.body.items.length >= 1,
    JSON.stringify({ page: beyond.body.page,
      totalPages: beyond.body.totalPages }));
  const frac = await admin("/api/admin/users?page=1.9&pageSize=2.9");
  check("Loop187 fractional page/pageSize floored",
    frac.body.page === 1 && frac.body.pageSize === 2
      && frac.body.items.length === 2,
    JSON.stringify({ page: frac.body.page, pageSize: frac.body.pageSize }));
  check("Loop187 users UI pagination + global activeAdmins (source)",
    read("app/admin/users/page.tsx").includes("Page {data.page} of {data.totalPages}")
      && read("app/admin/users/page.tsx").includes("const activeAdmins = data.activeAdmins")
      && read("app/admin/users/page.tsx").includes("min-h-11 rounded-full border border-line bg-card px-4"), "");
}


// --- Loop 188: live session refresh token (access-token expiry) ---
{
  const service188 = read("lib/server/service.ts");
  const http188 = read("lib/server/http.ts");
  const refresh188 = read("lib/server/session-refresh.ts");
  const middleware188 = read("middleware.ts");
  check("Loop188 login+signup keep the Supabase refresh token (source)",
    (service188.match(/refreshToken: str\(b\.refresh_token\)/g) ?? []).length === 2
      && service188.includes("refreshToken: string | null"), "");
  check("Loop188 refresh token gets its own httpOnly cookie, cleared on logout (source)",
    http188.includes("res.cookies.set(REFRESH_COOKIE, refreshToken")
      && http188.includes("for (const name of [SESSION_COOKIE, REFRESH_COOKIE])")
      && refresh188.includes('REFRESH_COOKIE = "hopevia_refresh"'), "");
  check("Loop188 middleware exchanges refresh token before access expiry (source)",
    middleware188.includes("refreshSession(refreshToken)")
      && middleware188.includes("refreshDue(sessionToken)")
      && refresh188.includes("grant_type=refresh_token")
      && refresh188.includes("REFRESH_REUSE_MS"), "");
  // Demo behaviour: no refresh cookie is minted (server-side session),
  // and logout clears BOTH cookies so a live refresh token never lingers.
  const { c: c188, r: r188 } = await signup(
    `Loop188 User ${stamp}`, `loop188-${stamp}@example.com`);
  const signupCookies = (r188.headers.getSetCookie?.() ?? []).join(" | ");
  check("Loop188 demo signup sets session cookie only, no refresh cookie",
    r188.status === 201 && signupCookies.includes("hopevia_session=")
      && !signupCookies.includes("hopevia_refresh="), signupCookies);
  const out188 = await c188("/api/auth/logout", { method: "POST", body: "{}" });
  const logoutCookies = (out188.headers.getSetCookie?.() ?? []).join(" | ");
  check("Loop188 logout clears session AND refresh cookies",
    out188.status === 200
      && /hopevia_session=;[^|]*Max-Age=0/.test(logoutCookies)
      && /hopevia_refresh=;[^|]*Max-Age=0/.test(logoutCookies),
    logoutCookies);
  // An expired-JWT session + refresh cookie in demo mode (no Supabase
  // configured) must pass through untouched: guest answer, no 500,
  // and cookies NOT cleared (a transient refresh failure must never
  // sign the user out).
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const expiredJwt = `${b64({ alg: "none" })}.${b64({ exp: 1_000_000_000 })}.sig`;
  const me188 = await fetch(`${BASE}/api/me`, { headers: {
    cookie: `hopevia_session=${expiredJwt}; hopevia_refresh=fake-refresh` } });
  const me188Body = await me188.json().catch(() => ({}));
  const me188Cookies = (me188.headers.getSetCookie?.() ?? []).join(" | ");
  check("Loop188 expired JWT + refresh cookie, no Supabase: guest, cookies kept",
    me188.status === 200 && me188Body.profile === null
      && !me188Cookies.includes("Max-Age=0"),
    `got ${me188.status} cookies=${me188Cookies}`);
  const bearer188 = await fetch(`${BASE}/api/me`, { headers: {
    authorization: `Bearer ${expiredJwt}`,
    cookie: "hopevia_refresh=fake-refresh" } });
  const bearer188Cookies = (bearer188.headers.getSetCookie?.() ?? []).join(" | ");
  check("Loop188 Bearer requests are left alone by refresh middleware",
    bearer188.status === 200 && !bearer188Cookies.includes("hopevia_"),
    `got ${bearer188.status} cookies=${bearer188Cookies}`);
}


// --- Loop 189: composed/decomposed unicode (search + email) ---
{
  const composed = "Caf\u00e9";            // é = U+00E9
  const decomposed = "Cafe\u0301";       // e + U+0301
  const { c: c189, r: r189 } = await signup(
    `Loop189 ${composed} User`, `caf\u00e9189-${stamp}@example.com`);
  check("Loop189 composed-accent email signup 201", r189.status === 201,
    `got ${r189.status} ${JSON.stringify(r189.body)}`);
  const dup189 = await signup(
    `Loop189 ${decomposed} User`, `cafe\u0301189-${stamp}@example.com`);
  check("Loop189 same email decomposed -> 409, no second account",
    dup189.r.status === 409, `got ${dup189.r.status} ${JSON.stringify(dup189.r.body)}`);
  const login189 = client();
  const lr189 = await login189("/api/auth/login", { method: "POST",
    body: JSON.stringify({ email: `cafe\u0301189-${stamp}@example.com`,
      password: "hopevia-test-123" }) });
  check("Loop189 login with decomposed email finds the account",
    lr189.status === 200, `got ${lr189.status}`);
  r = await c189("/api/campaigns", { method: "POST",
    body: JSON.stringify({ ...campaignBody({
      title: `${composed} Hope ${stamp}` }), action: "submit" }) });
  const camp189 = r.body.campaign;
  r = await admin(`/api/admin/campaigns/${camp189.id}`, { method: "POST",
    body: JSON.stringify({ action: "approve" }) });
  check("Loop189 composed-title campaign approved live",
    r.status === 200 && r.body.campaign.status === "live");
  const guest189 = client();
  for (const [label, q] of [["composed", composed],
      ["decomposed", decomposed], ["plain", "Cafe"]]) {
    const sr = await guest189(
      `/discover?q=${encodeURIComponent(`${q} Hope ${stamp}`)}`);
    check(`Loop189 discover search (${label}) finds composed title`,
      sr.status === 200 && sr.text.includes(camp189.slug),
      `status ${sr.status}`);
  }
  r = await admin(
    `/api/admin/users?search=${encodeURIComponent(`cafe\u0301189-${stamp}`)}`);
  check("Loop189 admin users search (decomposed) finds the user",
    r.status === 200 && JSON.stringify(r.body).includes(`189-${stamp}`),
    JSON.stringify(r.body).slice(0, 200));
}

// --- Loop 190: public-data cache tag cleared by every write ---
{
  const repo190 = read("lib/data/repository.ts");
  const http190 = read("lib/server/http.ts");
  const tags190 = read("lib/cache-tags.ts");
  check("Loop190 public Supabase fetch carries the cache tag (source)",
    repo190.includes("tags: [PUBLIC_DATA_CACHE_TAG]")
      && tags190.includes('"hopevia-public"'), "");
  check("Loop190 successful writes clear the tag, reads do not (source)",
    http190.includes("revalidateTag(PUBLIC_DATA_CACHE_TAG)")
      && http190.includes('req.method !== "GET"')
      && http190.includes("/api/cron/expire"), "");
  const { readdirSync } = await import("node:fs");
  const routeFiles = readdirSync("app/api", { recursive: true })
    .filter((f) => String(f).endsWith("route.ts"));
  let writeHandlers = 0, writeWithReq = 0;
  for (const f of routeFiles) {
    let method = null;
    for (const line of read(`app/api/${f}`).split("\n")) {
      const m = line.match(/export async function (GET|POST|PATCH|DELETE|PUT)\b/);
      if (m) method = m[1];
      if (method && method !== "GET" && line.includes("handle(")) {
        writeHandlers++;
        if (line.includes("handle(req,")) writeWithReq++;
        method = null;
      }
    }
  }
  check("Loop190 every write route passes req to handle (source)",
    writeHandlers >= 25 && writeWithReq === writeHandlers,
    `${writeWithReq}/${writeHandlers}`);
  for (const f of ["app/(home)/page.tsx", "app/discover/page.tsx",
      "app/campaigns/[slug]/page.tsx"])
    check(`Loop190 ${f} comment matches reality (no ready-copy claim)`,
      !read(f).includes("serve a ready copy"), "");
}

// --- Loop 191: supporter-message moderation + owner preview ---
{
  const { c: creator191 } = await signup("Creator191", `creator191-${stamp}@example.com`);
  const { c: giver191 } = await signup("Giver191", `giver191-${stamp}@example.com`);
  const { c: other191 } = await signup("Other191", `other191-${stamp}@example.com`);
  let rr = await creator191("/api/campaigns", { method: "POST",
    body: JSON.stringify({ ...campaignBody({ title: `Loop191 campaign ${stamp}` }),
      action: "draft" }) });
  const draft191 = rr.body.campaign;
  // Owner preview: creator sees the real page, guest/other still 404.
  rr = await creator191(`/campaigns/${draft191.slug}`);
  check("Loop191 owner draft preview -> 200 with banner",
    rr.status === 200 && rr.text.includes("Preview — only you can see this")
      && rr.text.includes(draft191.title), `status=${rr.status}`);
  rr = await client()(`/campaigns/${draft191.slug}`);
  check("Loop191 guest draft slug -> 404, no title leak",
    rr.status === 404 && !rr.text.includes(draft191.title), `status=${rr.status}`);
  rr = await other191(`/campaigns/${draft191.slug}`);
  check("Loop191 other user draft slug -> 404, no title leak",
    rr.status === 404 && !rr.text.includes(draft191.title), `status=${rr.status}`);
  rr = await creator191(`/api/campaigns/${draft191.id}`, { method: "PATCH",
    body: JSON.stringify({ action: "submit" }) });
  check("Loop191 draft submitted", rr.status === 200, `status=${rr.status}`);
  rr = await creator191(`/campaigns/${draft191.slug}`);
  check("Loop191 owner pending preview -> 200 waiting banner",
    rr.status === 200 && rr.text.includes("waiting for review"), `status=${rr.status}`);
  rr = await admin(`/api/admin/campaigns/${draft191.id}`, { method: "POST",
    body: JSON.stringify({ action: "approve" }) });
  check("Loop191 campaign approved live", rr.status === 200);
  const badMsg = `BADMSG191-${stamp} spam link here`;
  rr = await giver191(`/api/campaigns/by-slug/${draft191.slug}/contribute`,
    { method: "POST", body: JSON.stringify({ amount: 25, message: badMsg }) });
  check("Loop191 contribute with message -> 200", rr.status === 200,
    `status=${rr.status} ${JSON.stringify(rr.body)}`);
  const gift191 = rr.body.contribution.id;
  const raisedBefore = rr.body.raised;
  rr = await client()(`/campaigns/${draft191.slug}`);
  check("Loop191 message on public wall before moderation",
    rr.status === 200 && rr.text.includes(badMsg), "");
  // Creator cannot hide criticism on own campaign; guest 401.
  rr = await creator191(`/api/contributions/${gift191}/hide-message`,
    { method: "POST", body: JSON.stringify({}) });
  check("Loop191 creator hide -> 403", rr.status === 403, `status=${rr.status}`);
  rr = await other191(`/api/contributions/${gift191}/hide-message`,
    { method: "POST", body: JSON.stringify({}) });
  check("Loop191 other user hide -> 403", rr.status === 403, `status=${rr.status}`);
  rr = await client()(`/api/contributions/${gift191}/hide-message`,
    { method: "POST", body: JSON.stringify({}) });
  check("Loop191 guest hide -> 401", rr.status === 401, `status=${rr.status}`);
  // Admin hides: message gone, money/totals untouched, audit+notice.
  rr = await admin(`/api/contributions/${gift191}/hide-message`,
    { method: "POST", body: JSON.stringify({}) });
  check("Loop191 admin hide -> 200", rr.status === 200,
    `status=${rr.status} ${JSON.stringify(rr.body)}`);
  rr = await client()(`/campaigns/${draft191.slug}`);
  check("Loop191 message off public wall, amount still shown",
    rr.status === 200 && !rr.text.includes(badMsg) && rr.text.includes("$25"), "");
  rr = await giver191("/api/contributions/mine");
  const row191 = (rr.body.items ?? []).find((x) => x.id === gift191);
  check("Loop191 totals unchanged, own row message cleared",
    row191 && row191.amount === 25 && row191.status === "completed"
      && !row191.message && rr.body.totals.totalGiven >= 25,
    JSON.stringify(row191));
  rr = await giver191("/api/notifications?limit=10");
  check("Loop191 supporter notified of admin removal",
    JSON.stringify(rr.body).includes("support_message_hidden"), "");
  rr = await admin("/api/admin/activity");
  check("Loop191 admin hide audit-logged",
    JSON.stringify(rr.body).includes("hide_message"), "");
  rr = await admin(`/api/contributions/${gift191}/hide-message`,
    { method: "POST", body: JSON.stringify({}) });
  check("Loop191 second hide -> 409", rr.status === 409, `status=${rr.status}`);
  // Supporter removes their own (anonymous) message.
  const ownMsg = `OWNMSG191-${stamp}`;
  rr = await giver191(`/api/campaigns/by-slug/${draft191.slug}/contribute`,
    { method: "POST", body: JSON.stringify({ amount: 10, message: ownMsg,
      isAnonymous: true }) });
  const gift191b = rr.body.contribution.id;
  check("Loop191 anonymous contribute with message -> 200", rr.status === 200);
  rr = await giver191(`/api/contributions/${gift191b}/hide-message`,
    { method: "POST", body: JSON.stringify({}) });
  check("Loop191 supporter removes own message -> 200", rr.status === 200,
    `status=${rr.status}`);
  rr = await client()(`/campaigns/${draft191.slug}`);
  check("Loop191 own message off wall, raised kept",
    !rr.text.includes(ownMsg) && rr.text.includes("$35"), "");
  void raisedBefore;
}


// --- Loop 192: control characters stripped from every text field ---
{
  const CTRL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/;
  const { c: ctrl192, r: signup192 } = await signup(
    `Loop192\u0000Creator\nSecond\u001b[31mRED`, `ctrl192-${stamp}@example.com`);
  check("Loop192 signup control-char name cleaned single-line",
    signup192.status === 201 && !CTRL.test(JSON.stringify(signup192.body))
      && !JSON.stringify(signup192.body).includes("Creator\\n"),
    `status=${signup192.status} ${JSON.stringify(signup192.body)}`);
  let rr = await ctrl192("/api/campaigns", { method: "POST",
    body: JSON.stringify({ ...campaignBody({
      title: `Ctrl\u0000Title\nLine2\u001b[31m ${stamp}`,
      story: story + "\u0000\u0007 Second paragraph.\n\nThird line stays." }),
      action: "submit" }) });
  const camp192 = rr.body.campaign;
  check("Loop192 campaign title/story control chars stripped",
    rr.status === 201 && camp192 && !CTRL.test(camp192.title + camp192.story)
      && !camp192.title.includes("\n") && camp192.story.includes("\n\n"),
    `status=${rr.status} ${JSON.stringify(rr.body)}`);
  rr = await admin(`/api/admin/campaigns/${camp192.id}`, { method: "POST",
    body: JSON.stringify({ action: "approve" }) });
  check("Loop192 campaign approved", rr.status === 200, `status=${rr.status}`);
  rr = await ctrl192(`/api/campaigns/by-slug/${camp192.slug}/contribute`,
    { method: "POST", body: JSON.stringify({ amount: 15,
      supporterName: `Sup\u0000Porter\nName\u001b[31m`,
      message: "Keep going\u0000\u001b[31m team" }) });
  check("Loop192 contribute supporter name/message cleaned",
    rr.status === 200, `status=${rr.status} ${JSON.stringify(rr.body)}`);
  rr = await client()(`/campaigns/${camp192.slug}`);
  check("Loop192 public page has no NUL/ESC bytes",
    rr.status === 200 && !rr.text.includes("\u0000")
      && !rr.text.includes("\u001b"), `status=${rr.status}`);
  rr = await ctrl192(`/api/campaigns/${camp192.id}/updates`,
    { method: "POST", body: JSON.stringify({
      title: `Upd\u0000Title\nLine2`, body: "Update body text\u0000\u0007 here ok." }) });
  check("Loop192 update title/body control chars stripped",
    rr.status === 201 && !CTRL.test(JSON.stringify(rr.body))
      && !JSON.stringify(rr.body).includes("Title\\n"),
    `status=${rr.status} ${JSON.stringify(rr.body)}`);
}

// --- Loop 194: campaign-by-id endpoints give no existence oracle ---
{
  const { c: owner194 } = await signup("Loop194 Owner", `owner194-${stamp}@example.com`);
  const { c: other194 } = await signup("Loop194 Other", `other194-${stamp}@example.com`);
  let rr = await owner194("/api/campaigns", { method: "POST",
    body: JSON.stringify({ ...campaignBody({ title: `Loop194 draft ${stamp}` }),
      action: "draft" }) });
  const camp194 = rr.body.campaign;
  check("Loop194 draft created", rr.status === 201 && !!camp194?.id,
    `status=${rr.status}`);
  const real = await other194(`/api/campaigns/${camp194.id}`);
  const fake = await other194("/api/campaigns/nonexistent-id-194");
  check("Loop194 other GET real id -> 404 same as fake id",
    real.status === 404 && fake.status === 404 &&
    real.body.error === fake.body.error &&
    !JSON.stringify(real.body).includes("Loop194 draft"),
    `real=${real.status} fake=${fake.status}`);
  rr = await other194(`/api/campaigns/${camp194.id}`, { method: "PATCH",
    body: JSON.stringify({ ...campaignBody(), action: "save" }) });
  check("Loop194 other PATCH -> 404", rr.status === 404, `status=${rr.status}`);
  rr = await other194(`/api/campaigns/${camp194.id}`, { method: "DELETE" });
  check("Loop194 other DELETE -> 404", rr.status === 404, `status=${rr.status}`);
  rr = await owner194(`/api/campaigns/${camp194.id}`);
  check("Loop194 owner GET -> 200", rr.status === 200, `status=${rr.status}`);
  rr = await admin(`/api/campaigns/${camp194.id}`);
  check("Loop194 admin GET -> 200", rr.status === 200, `status=${rr.status}`);
}


// --- Loop 195: wrong-type JSON fields fail loudly, no silent downgrade ---
{
  const { c: owner195 } = await signup("Loop195 Owner", `owner195-${stamp}@example.com`);
  let rr = await owner195("/api/campaigns", { method: "POST",
    body: JSON.stringify({ ...campaignBody({ title: `Loop195 type campaign ${stamp}` }),
      action: "submit" }) });
  const camp195 = rr.body.campaign;
  rr = await admin(`/api/admin/campaigns/${camp195.id}`, { method: "POST",
    body: JSON.stringify({ action: "approve" }) });
  check("Loop195 campaign live", rr.status === 200, `status=${rr.status}`);
  const { c: donor195 } = await signup("Loop195 Donor", `donor195-${stamp}@example.com`);
  const secret195 = `SecretDonor195-${stamp}`;
  for (const [label, patch] of [
    ['isAnonymous "true"', { isAnonymous: "true" }],
    ["isAnonymous 1", { isAnonymous: 1 }],
    ["message 123", { message: 123 }],
    ["supporterName 123", { supporterName: 123 }],
    ["idempotencyKey 12345", { idempotencyKey: 12345 }],
  ]) {
    rr = await donor195(`/api/campaigns/by-slug/${camp195.slug}/contribute`,
      { method: "POST", body: JSON.stringify(
        { amount: 7, supporterName: secret195, ...patch }) });
    check(`Loop195 contribute ${label} -> 400`, rr.status === 400,
      `status=${rr.status} ${JSON.stringify(rr.body)}`);
  }
  rr = await client()(`/campaigns/${camp195.slug}`);
  check("Loop195 secret name never reached public wall",
    rr.status === 200 && !rr.text.includes(secret195), "");
  rr = await donor195(`/api/campaigns/by-slug/${camp195.slug}/contribute`,
    { method: "POST", body: JSON.stringify(
      { amount: 9, supporterName: secret195, isAnonymous: true }) });
  check("Loop195 isAnonymous true still anonymous -> 200", rr.status === 200,
    `status=${rr.status} ${JSON.stringify(rr.body)}`);
  rr = await client()(`/campaigns/${camp195.slug}`);
  check("Loop195 public wall shows Anonymous, not the name",
    rr.text.includes("Anonymous") && !rr.text.includes(secret195), "");
  rr = await donor195(`/api/campaigns/by-slug/${camp195.slug}/contribute`,
    { method: "POST", body: JSON.stringify(
      { amount: 5, message: null, idempotencyKey: null }) });
  check("Loop195 null optional fields = absent -> 200", rr.status === 200,
    `status=${rr.status} ${JSON.stringify(rr.body)}`);
  rr = await owner195("/api/campaigns", { method: "POST",
    body: JSON.stringify({ ...campaignBody(
      { title: `Loop195 image type ${stamp}`, imageUrl: 123 }),
      action: "draft" }) });
  check("Loop195 imageUrl 123 create -> 400", rr.status === 400,
    `status=${rr.status} ${JSON.stringify(rr.body)}`);
  rr = await owner195(`/api/campaigns/${camp195.id}`, { method: "PATCH",
    body: JSON.stringify({ ...campaignBody(
      { title: `Loop195 sneaky save ${stamp}` }), action: 123 }) });
  check("Loop195 wrong-type action -> 400, no silent save", rr.status === 400,
    `status=${rr.status} ${JSON.stringify(rr.body)}`);
  rr = await owner195(`/api/campaigns/${camp195.id}`);
  check("Loop195 title unchanged after wrong-type action",
    rr.body.campaign.title === camp195.title, JSON.stringify(rr.body.campaign?.title));
  rr = await admin(`/api/admin/campaigns/${camp195.id}`, { method: "POST",
    body: JSON.stringify({ action: "approve", reason: 123 }) });
  check("Loop195 admin wrong-type reason -> 400", rr.status === 400,
    `status=${rr.status} ${JSON.stringify(rr.body)}`);
}

// --- Loop 196: locked end date keeps exact stored instant; grammar ---
{
  const { c: owner196 } = await signup("Loop196 Owner", `owner196-${stamp}@example.com`);
  const date196 = future(40);
  let rr = await owner196("/api/campaigns", { method: "POST",
    body: JSON.stringify({ ...campaignBody({
      title: `Loop196 locked end ${stamp}`, endDate: `${date196}T01:00:00Z` }),
      action: "submit" }) });
  const camp196 = rr.body.campaign;
  check("Loop196 datetime end stored exact",
    rr.status === 201 && camp196.endDate === `${date196}T01:00:00.000Z`,
    `status=${rr.status} end=${camp196?.endDate}`);
  rr = await admin(`/api/admin/campaigns/${camp196.id}`, { method: "POST",
    body: JSON.stringify({ action: "approve" }) });
  check("Loop196 campaign approved live", rr.status === 200, `status=${rr.status}`);
  rr = await owner196(`/api/campaigns/${camp196.id}`, { method: "PATCH",
    body: JSON.stringify({ ...campaignBody({
      title: `Loop196 locked end edited ${stamp}`, endDate: date196 }),
      action: "save" }) });
  check("Loop196 same-date date-only save -> 200, instant unchanged",
    rr.status === 200 && rr.body.campaign.endDate === `${date196}T01:00:00.000Z`,
    `status=${rr.status} end=${rr.body.campaign?.endDate}`);
  rr = await owner196(`/api/campaigns/${camp196.id}`, { method: "PATCH",
    body: JSON.stringify({ ...campaignBody({
      title: `Loop196 locked end edited ${stamp}`,
      endDate: `${date196}T23:00:00Z` }), action: "save" }) });
  check("Loop196 same-date later-time save keeps stored instant",
    rr.status === 200 && rr.body.campaign.endDate === `${date196}T01:00:00.000Z`,
    `status=${rr.status} end=${rr.body.campaign?.endDate}`);
  rr = await owner196(`/api/campaigns/${camp196.id}`, { method: "PATCH",
    body: JSON.stringify({ ...campaignBody({
      title: `Loop196 locked end edited ${stamp}`, endDate: future(41) }),
      action: "save" }) });
  check("Loop196 different-date save -> 400 locked", rr.status === 400,
    `status=${rr.status} ${JSON.stringify(rr.body)}`);
  rr = await owner196("/api/campaigns", { method: "POST",
    body: JSON.stringify({ ...campaignBody(
      { title: `Loop196 archive grammar ${stamp}` }), action: "submit" }) });
  const arch196 = rr.body.campaign;
  rr = await owner196(`/api/campaigns/${arch196.id}`, { method: "PATCH",
    body: JSON.stringify({ action: "archive" }) });
  check("Loop196 campaign archived", rr.status === 200, `status=${rr.status}`);
  rr = await owner196(`/api/campaigns/${arch196.id}`, { method: "PATCH",
    body: JSON.stringify({ action: "submit" }) });
  check("Loop196 archived submit grammar 'An archived'",
    rr.status === 400 &&
    rr.body.error === "An archived campaign cannot be submitted for review.",
    `status=${rr.status} ${JSON.stringify(rr.body)}`);
}

// --- Loop 197: Infinity amounts get one clear message, not two ---
{
  const { c: owner197 } = await signup("Loop197 Owner", `owner197-${stamp}@example.com`);
  // Raw JSON 1e999 parses to Infinity; JSON.stringify cannot produce it,
  // so splice it into the serialised body.
  const rawGoal = (raw) => JSON.stringify(
    { ...campaignBody({ title: `Loop197 goal ${stamp}` }), action: "draft" })
    .replace('"goalAmount":500', `"goalAmount":${raw}`);
  let rr = await owner197("/api/campaigns", { method: "POST", body: rawGoal("1e999") });
  check("Loop197 goal 1e999 -> 400 single valid-number message",
    rr.status === 400 &&
    rr.body.error === "Goal amount is not a valid number.",
    `status=${rr.status} ${JSON.stringify(rr.body)}`);
  rr = await owner197("/api/campaigns", { method: "POST", body: rawGoal("-1e999") });
  check("Loop197 goal -1e999 -> 400 valid-number message",
    rr.status === 400 &&
    rr.body.error === "Goal amount is not a valid number.",
    `status=${rr.status} ${JSON.stringify(rr.body)}`);
  rr = await owner197("/api/campaigns", { method: "POST",
    body: JSON.stringify({ ...campaignBody(
      { title: `Loop197 decimal goal ${stamp}`, goalAmount: 10.004 }),
      action: "draft" }) });
  check("Loop197 decimal goal $10.004 -> 400 whole dollars (Loop121 rule)",
    rr.status === 400 &&
    rr.body.error === "Goal amount must be whole dollars.",
    `status=${rr.status} ${JSON.stringify(rr.body)}`);
  rr = await owner197("/api/campaigns", { method: "POST",
    body: JSON.stringify({ ...campaignBody(
      { title: `Loop197 live ${stamp}` }), action: "submit" }) });
  const camp197 = rr.body.campaign;
  rr = await admin(`/api/admin/campaigns/${camp197.id}`, { method: "POST",
    body: JSON.stringify({ action: "approve" }) });
  check("Loop197 campaign live", rr.status === 200, `status=${rr.status}`);
  const { c: donor197 } = await signup("Loop197 Donor", `donor197-${stamp}@example.com`);
  rr = await donor197(`/api/campaigns/by-slug/${camp197.slug}/contribute`,
    { method: "POST", body: '{"amount":1e999}' });
  check("Loop197 contribute 1e999 -> 400 valid-number message",
    rr.status === 400 && rr.body.error === "Amount is not a valid number.",
    `status=${rr.status} ${JSON.stringify(rr.body)}`);
  rr = await donor197(`/api/campaigns/by-slug/${camp197.slug}/contribute`,
    { method: "POST", body: JSON.stringify({ amount: 1.5 }) });
  check("Loop197 contribute $1.50 -> 400 whole-dollar message kept",
    rr.status === 400 &&
    rr.body.error ===
      "Please enter a whole-dollar amount (whole dollars only — no cents).",
    `status=${rr.status} ${JSON.stringify(rr.body)}`);
}

// --- Loop 198: schema.sql is safe to re-run on an existing project ---
{
  const { readFileSync } = await import("node:fs");
  const schema = readFileSync(
    new URL("../supabase/schema.sql", import.meta.url), "utf8");
  // Every create policy needs a drop-if-exists for the same name/table
  // since the previous create of it (Postgres has no CREATE POLICY
  // IF NOT EXISTS, so an unguarded policy breaks a schema re-run).
  const events = [...schema.matchAll(
    /(drop policy if exists|create policy)\s+"([^"]+)"\s+on\s+([\w.]+)/gi)];
  const dropped = new Set(); const unguarded = [];
  for (const [, kind, name, table] of events) {
    const key = `${name}@${table}`;
    if (kind.toLowerCase().startsWith("drop")) dropped.add(key);
    else { if (!dropped.has(key)) unguarded.push(key); dropped.delete(key); }
  }
  check("Loop198 every create policy has a drop-if-exists guard",
    unguarded.length === 0, unguarded.join(", "));
  check("Loop198 schema header says re-running is safe",
    schema.includes("Safe to re-run on an existing project"));
  for (const idx of ["campaigns_creator_idx", "campaigns_status_end_idx",
                     "history_campaign_idx"]) {
    check(`Loop198 index ${idx} present (if not exists)`,
      schema.includes(`create index if not exists ${idx}`));
  }
  check("Loop198 no unguarded create table/index/trigger",
    !/^create (table|index|unique index) (?!if not exists)/im.test(schema) &&
    [...schema.matchAll(/^create trigger (\w+)/gim)].every((m) =>
      schema.includes(`drop trigger if exists ${m[1]}`)));
}

// --- Loop 199: cron expiry robustness ---
{
  const { readFileSync } = await import("node:fs");
  const route = readFileSync(
    new URL("../app/api/cron/expire/route.ts", import.meta.url), "utf8");
  const service = readFileSync(
    new URL("../lib/server/service.ts", import.meta.url), "utf8");
  const readme = readFileSync(new URL("../README.md", import.meta.url), "utf8");
  check("Loop199 configured CRON_SECRET is trimmed before compare",
    route.includes('(process.env.CRON_SECRET ?? "").trim()'));
  check("Loop199 expiry job pages past the PostgREST 1000-row cap",
    service.includes("const svcAll") &&
    service.includes("&order=id.asc&limit=1000&offset=${offset}") &&
    (service.match(/await svcAll\(/g) ?? []).length === 3);
  check("Loop199 per-campaign failure counted, job continues",
    service.includes("} catch { failures++; }") &&
    service.includes("will be retried on the "));
  check("Loop199 cron PATCH is status-conditional with row check",
    service.includes("&status=eq.${str(row.status)}") &&
    service.includes('Prefer: "return=representation"') &&
    service.includes("patched.length === 0"));
  check("Loop199 history failure rolls status back for retry",
    service.includes("historyError") &&
    service.includes("&status=eq.${newStatus}"));
  check("Loop199 README says CRON_SECRET at least 32 chars, no spaces",
    readme.includes("at least 32") && readme.includes("no spaces around it"));
  // Throttle: 25 wrong secrets from one IP -> 429; the real secret
  // from that IP still works (cron never locked out), other IPs fine.
  const cronGuest = client();
  let firstStatus = 0, lastStatus = 0;
  for (let i = 0; i < 25; i++) {
    const rr = await cronGuest("/api/cron/expire", { headers: {
      Authorization: "Bearer wrong-199", "x-forwarded-for": "10.199.0.1" } });
    if (i === 0) firstStatus = rr.status;
    lastStatus = rr.status;
  }
  check("Loop199 wrong cron secret starts 401, floods into 429",
    firstStatus === 401 && lastStatus === 429,
    `first=${firstStatus} last=${lastStatus}`);
  let rr = await cronGuest("/api/cron/expire", { headers: {
    Authorization: `Bearer ${CRON_SECRET}`, "x-forwarded-for": "10.199.0.1" } });
  check("Loop199 correct secret still 200 after flood from same IP",
    rr.status === 200, `status=${rr.status}`);
  rr = await cronGuest("/api/cron/expire", { headers: {
    Authorization: "Bearer wrong-199", "x-forwarded-for": "10.199.0.2" } });
  check("Loop199 other IP wrong secret is plain 401, not throttled",
    rr.status === 401, `status=${rr.status}`);
}

// --- Loop 200: env/config edges (spaces, placeholders, half config) ---
// The env combinations themselves need separate server processes, so
// they are exercised manually per run; these checks pin the guards.
{
  const { readFileSync } = await import("node:fs");
  const read = (f) => readFileSync(new URL(f, import.meta.url), "utf8");
  const config = read("../lib/config.ts");
  const siteUrl = read("../lib/site-url.ts");
  const refresh = read("../lib/server/session-refresh.ts");
  check("Loop200 HOPEVIA_COOKIE_SECURE is trimmed before compare",
    refresh.includes('(process.env.HOPEVIA_COOKIE_SECURE ?? "").trim()'));
  check("Loop200 SITE_URL parsed, credentials/query/hash stripped",
    siteUrl.includes("new URL(withScheme)") &&
    siteUrl.includes("parsed.protocol}//${parsed.host}") &&
    !siteUrl.includes("parsed.username") &&
    siteUrl.includes('parsed.protocol !== "http:"'));
  check("Loop200 scheme-less SITE_URL gets https://",
    siteUrl.includes("`https://${value}`"));
  check("Loop200 placeholder anon key counts as unconfigured",
    config.includes("isPlaceholder(anonKey)") &&
    config.includes("/your[-_]/i"));
  check("Loop200 half Supabase config never falls through to demo",
    config.includes("if (url || anonKey) return \"unconfigured\";"));
  // Every Supabase env reader goes through the trimmed helper.
  for (const f of ["../lib/data/repository.ts", "../lib/server/service.ts",
                   "../lib/server/branding.ts",
                   "../lib/server/session-refresh.ts"]) {
    check(`Loop200 ${f.split("/").pop()} reads env via supabaseEnv()`,
      read(f).includes("supabaseEnv()") &&
      !read(f).includes("process.env.NEXT_PUBLIC_SUPABASE"));
  }
  check("Loop200 service-role key trimmed in one place",
    config.includes("export function serviceRoleKey()") &&
    !read("../lib/server/service.ts")
      .includes("process.env.SUPABASE_SERVICE_ROLE_KEY"));
}

// --- Loop 202: supporter wall name cannot impersonate ---
// Reserved/invisible names were fixed in Loop 138/139 (reviewer copy
// predated them); the residual gap was borrowing the organizer's
// exact name. All of the report's examples are pinned here.
{
  const { c: giver202 } = await signup("Ordinary Person202",
    `loop202-${stamp}@example.com`);
  // A live campaign (earlier loops archive some seed campaigns) and
  // its organizer's public name, read off the detail page.
  const disc202 = await client()("/discover?status=live");
  const slug202 = disc202.text.match(/\/campaigns\/([a-z0-9-]+)/)[1];
  const detail202 = await client()(`/campaigns/${slug202}`);
  const creator202 = detail202.text.match(
    /Organizer: (?:<!-- -->)?([^<]+)</)[1].trim();
  const give = (body) => giver202(
    `/api/campaigns/by-slug/${slug202}/contribute`,
    { method: "POST", body: JSON.stringify(body) });
  let rr = await give({ amount: 1, supporterName: "Hopevia Admin" });
  check("Loop202 supporterName 'Hopevia Admin' -> 400 reserved",
    rr.status === 400, `status=${rr.status}`);
  rr = await give({ amount: 1, supporterName: "Anonymous",
    isAnonymous: false });
  check("Loop202 named 'Anonymous' -> 400 reserved",
    rr.status === 400, `status=${rr.status}`);
  rr = await give({ amount: 1, supporterName: creator202 });
  check("Loop202 organizer's exact name -> 400",
    rr.status === 400 && /organizer/.test(rr.body?.error ?? ""),
    `status=${rr.status} creator=${creator202} ${JSON.stringify(rr.body)}`);
  rr = await give({ amount: 1,
    supporterName: creator202.toLowerCase().replace(/ /g, "-") });
  check("Loop202 organizer name punctuation variant -> 400",
    rr.status === 400, `status=${rr.status}`);
  rr = await give({ amount: 1, supporterName: `${creator202} Jr` });
  check("Loop202 distinct name still allowed -> 200",
    rr.status === 200, `status=${rr.status}`);
  rr = await give({ amount: 1,
    supporterName: "Ordinary\u202e Person202" });
  check("Loop202 bidi character stripped from supporter name",
    rr.status === 200, `status=${rr.status}`);
  rr = await give({ amount: 1, supporterName: "\u200b\u200b" });
  check("Loop202 zero-width-only name falls back to profile -> 200",
    rr.status === 200, `status=${rr.status}`);
  const mine202 = await giver202("/api/contributions/mine");
  const names202 = (mine202.body.contributions ?? mine202.body.items ?? [])
    .map((x) => x.supporterName);
  check("Loop202 wall names clean (no bidi, no blank, no organizer)",
    names202.includes("Ordinary Person202") &&
    !names202.some((n) => !n.trim() || n.includes("\u202e") ||
      n === creator202 || n === "Hopevia Admin"),
    JSON.stringify(names202));
  const { readFileSync } = await import("node:fs");
  const schema202 = readFileSync(
    new URL("../supabase/schema.sql", import.meta.url), "utf8");
  check("Loop202 schema trigger blocks organizer-name borrowing",
    schema202.includes("Loop 202: no borrowing the organizer"));
}


// --- Loop 203: report re-open after close, refund/report audit,
// contact reserved guest name, closed report is final ---
{
  const { c: creator203 } = await signup("Creator203", `creator203-${stamp}@example.com`);
  let rr = await creator203("/api/campaigns", { method: "POST",
    body: JSON.stringify({ ...campaignBody(
      { title: `Loop203 reports ${stamp}`, goalAmount: 500 }), action: "submit" }) });
  const camp203 = rr.body.campaign;
  await admin(`/api/admin/campaigns/${camp203.id}`, { method: "POST",
    body: JSON.stringify({ action: "approve" }) });
  const { c: reporter203 } = await signup("Reporter203", `reporter203-${stamp}@example.com`);
  const report203 = (detail) => reporter203(
    `/api/campaigns/by-slug/${camp203.slug}/report`,
    { method: "POST", body: JSON.stringify({ reason: "fraud", detail }) });
  // The report route returns only a message; ids come from the
  // admin queue (the one open report for this campaign).
  const openRep203 = async () => {
    const list = await admin("/api/admin/campaign-reports");
    return (list.body.reports ?? []).find(
      (x) => x.campaignSlug === camp203.slug && x.status === "open");
  };
  rr = await report203("first report 203");
  check("Loop203 report -> 201", rr.status === 201, `got ${rr.status}`);
  const rep203a = await openRep203();
  rr = await report203("duplicate while open 203");
  check("Loop203 duplicate OPEN report -> 409, message says open",
    rr.status === 409 && /open report/.test(rr.body?.error ?? ""),
    `got ${rr.status} ${JSON.stringify(rr.body)}`);
  const act203 = (id, action) => admin(`/api/admin/campaign-reports/${id}`,
    { method: "POST", body: JSON.stringify({ action }) });
  rr = await act203(rep203a.id, "dismiss");
  check("Loop203 admin dismiss -> 200", rr.status === 200, `got ${rr.status}`);
  rr = await act203(rep203a.id, "resolve");
  check("Loop203 dismissed -> resolve flip -> 409",
    rr.status === 409 && /already dismissed/.test(rr.body?.error ?? ""),
    `got ${rr.status} ${JSON.stringify(rr.body)}`);
  rr = await act203(rep203a.id, "archive");
  check("Loop203 archive via closed report -> 409 (campaign untouched)",
    rr.status === 409, `got ${rr.status}`);
  rr = await report203("new abuse after dismiss 203");
  check("Loop203 re-report after dismiss -> 201",
    rr.status === 201, `got ${rr.status} ${JSON.stringify(rr.body)}`);
  const rep203b = await openRep203();
  rr = await act203(rep203b.id, "resolve");
  check("Loop203 admin resolve -> 200", rr.status === 200, `got ${rr.status}`);
  rr = await act203(rep203b.id, "dismiss");
  check("Loop203 resolved -> dismiss flip -> 409", rr.status === 409,
    `got ${rr.status}`);
  rr = await report203("new abuse after resolve 203");
  check("Loop203 re-report after resolve -> 201", rr.status === 201,
    `got ${rr.status} ${JSON.stringify(rr.body)}`);
  const rep203c = await openRep203();
  rr = await act203(rep203c.id, "archive");
  check("Loop203 archive via open report -> 200", rr.status === 200,
    `got ${rr.status} ${JSON.stringify(rr.body)}`);

  // Refund audit: admin refund + owner refund, separate labels.
  const { c: creator203b } = await signup("Creator203b", `creator203b-${stamp}@example.com`);
  rr = await creator203b("/api/campaigns", { method: "POST",
    body: JSON.stringify({ ...campaignBody(
      { title: `Loop203 refund audit ${stamp}`, goalAmount: 500 }), action: "submit" }) });
  const camp203b = rr.body.campaign;
  await admin(`/api/admin/campaigns/${camp203b.id}`, { method: "POST",
    body: JSON.stringify({ action: "approve" }) });
  const { c: giver203 } = await signup("Giver203", `giver203-${stamp}@example.com`);
  rr = await giver203(`/api/campaigns/by-slug/${camp203b.slug}/contribute`,
    { method: "POST", body: JSON.stringify({ amount: 17 }) });
  const gift203a = rr.body.contribution;
  rr = await admin(`/api/contributions/${gift203a.id}/refund`,
    { method: "POST", body: JSON.stringify({}) });
  check("Loop203 admin refund -> 200", rr.status === 200, `got ${rr.status}`);
  rr = await giver203(`/api/campaigns/by-slug/${camp203b.slug}/contribute`,
    { method: "POST", body: JSON.stringify({ amount: 9 }) });
  const gift203b = rr.body.contribution;
  rr = await giver203(`/api/contributions/${gift203b.id}/refund`,
    { method: "POST", body: JSON.stringify({}) });
  check("Loop203 owner refund -> 200", rr.status === 200, `got ${rr.status}`);

  rr = await admin("/api/admin/activity?limit=200");
  const acts203 = rr.body.items ?? [];
  const has203 = (action, targetId) =>
    acts203.some((e) => e.action === action && e.targetId === targetId);
  check("Loop203 audit: report_dismiss entry",
    has203("report_dismiss", rep203a.id), JSON.stringify(acts203.slice(0, 3)));
  check("Loop203 audit: report_resolve entry",
    has203("report_resolve", rep203b.id));
  check("Loop203 audit: report_archive entry",
    has203("report_archive", rep203c.id));
  const adminRefund203 = acts203.find(
    (e) => e.action === "admin_refund" && e.targetId === gift203a.id);
  check("Loop203 audit: admin_refund entry with $17 + campaign",
    Boolean(adminRefund203) && adminRefund203.detail.includes("$17")
      && adminRefund203.targetLabel.includes("Loop203 refund audit"),
    JSON.stringify(adminRefund203));
  const ownerRefund203 = acts203.find(
    (e) => e.action === "owner_refund" && e.targetId === gift203b.id);
  check("Loop203 audit: owner_refund entry (separate label) with $9",
    Boolean(ownerRefund203) && ownerRefund203.detail.includes("$9"),
    JSON.stringify(ownerRefund203));

  // Contact: guest reserved names blocked, normal guest labelled.
  const guest203 = (name, email) => client()("/api/contact",
    { method: "POST", headers: { "x-forwarded-for": "10.203.0.1" },
      body: JSON.stringify({ name, email,
        message: "Hello, I need help with my account 203." }) });
  for (const badName of ["Hopevia Admin", "Anonymous", "Admin", "hopevia-admin"]) {
    rr = await guest203(badName, `guest203-${stamp}@example.com`);
    check(`Loop203 guest contact name '${badName}' -> 400 reserved`,
      rr.status === 400 && /reserved/.test(rr.body?.error ?? ""),
      `got ${rr.status} ${JSON.stringify(rr.body)}`);
  }
  rr = await guest203("Ordinary Guest203", `guest203-${stamp}@example.com`);
  check("Loop203 guest contact normal name -> 200", rr.status === 200,
    `got ${rr.status} ${JSON.stringify(rr.body)}`);
  rr = await admin("/api/notifications");
  check("Loop203 admin notice labels guest unverified",
    (rr.body.items ?? []).some((n) => n.type === "contact_message"
      && n.body.includes("Ordinary Guest203 (guest, unverified)")),
    JSON.stringify((rr.body.items ?? []).slice(0, 2)));
  rr = await reporter203("/api/contact", { method: "POST",
    body: JSON.stringify({ name: "Hopevia Admin",
      message: "Signed-in hello from Reporter203." }) });
  check("Loop203 signed-in contact keeps profile name -> 200",
    rr.status === 200, `got ${rr.status} ${JSON.stringify(rr.body)}`);

  const { readFileSync } = await import("node:fs");
  const schema203 = readFileSync(
    new URL("../supabase/schema.sql", import.meta.url), "utf8");
  check("Loop203 schema partial unique index where status='open'",
    schema203.includes("campaign_reports_open_unique")
      && schema203.includes("where status = 'open'")
      && schema203.includes(
        "drop constraint if exists campaign_reports_reporter_id_campaign_id_key"));
  check("Loop203 schema audit actions + campaign_report target widened",
    schema203.includes("'admin_refund','owner_refund'")
      && schema203.includes("'report_dismiss','report_resolve','report_archive'")
      && schema203.includes("'campaign_report'"));
  check("Loop203 schema closed-report guard + contact reserved guard",
    schema203.includes("Loop 203 Note: a closed report is final")
      && schema203.includes("Loop 203 Minor 3: a guest may not sign"));
}


// --- Loop 204: export completeness + delete scrubs campaign text ---
{
  const { c: creator204 } = await signup("Creator204",
    `creator204-${stamp}@example.com`);
  let rr = await creator204("/api/campaigns", { method: "POST",
    body: JSON.stringify({ ...campaignBody({
      title: `Loop204 personal ${stamp}`,
      story: `Call me on 0300-2042042 for details. ${story}` }),
      action: "submit" }) });
  const camp204 = rr.body.campaign;
  await admin(`/api/admin/campaigns/${camp204.id}`, { method: "POST",
    body: JSON.stringify({ action: "approve" }) });
  rr = await creator204(`/api/campaigns/${camp204.id}/updates`,
    { method: "POST", body: JSON.stringify({
      title: "Progress 204",
      body: "Phone update 0300-2042042 please call." }) });
  check("Loop204 owner posts update with personal text",
    rr.status === 201, `got ${rr.status}`);
  const { c: giver204 } = await signup("Giver204",
    `giver204-${stamp}@example.com`);
  rr = await giver204(`/api/campaigns/by-slug/${camp204.slug}/contribute`,
    { method: "POST", body: JSON.stringify({ amount: 25 }) });
  check("Loop204 supporter contributes $25", rr.status === 200,
    JSON.stringify(rr.body));
  // Creator files a report on someone else's campaign.
  rr = await creator204(
    "/api/campaigns/by-slug/clean-water-wells/report",
    { method: "POST", body: JSON.stringify({
      reason: "spam", detail: "my filed report 204" }) });
  check("Loop204 creator files report -> 201", rr.status === 201,
    `got ${rr.status} ${JSON.stringify(rr.body)}`);
  rr = await creator204("/api/me/export");
  check("Loop204 export includes campaign updates",
    rr.status === 200
      && (rr.body.campaignUpdates ?? []).some(
        (u) => u.body.includes("0300-2042042")
          && u.campaignId === camp204.id),
    JSON.stringify(Object.keys(rr.body ?? {})));
  check("Loop204 export includes filed reports + truncated flag",
    (rr.body.filedReports ?? []).some(
      (x) => x.detail === "my filed report 204")
      && rr.body.notificationsTruncated === false
      && /campaign updates/.test(rr.body.note ?? ""),
    JSON.stringify(rr.body.filedReports ?? null));
  rr = await creator204("/api/me/delete", { method: "POST",
    body: JSON.stringify({ currentPassword: "hopevia-test-123",
      confirm: "DELETE" }) });
  check("Loop204 delete -> 200, message says stories/updates removed",
    rr.status === 200 && /stories and updates were removed/
      .test(rr.body.message ?? ""), JSON.stringify(rr.body));
  rr = await admin(`/api/campaigns/${camp204.id}`);
  const campAfter204 = rr.body.campaign ?? rr.body;
  check("Loop204 admin view: title/story scrubbed, archived, goal kept",
    campAfter204.title === "Deleted campaign"
      && !JSON.stringify(campAfter204).includes("0300-2042042")
      && campAfter204.status === "archived"
      && Number(campAfter204.goalAmount) === 500,
    JSON.stringify(campAfter204).slice(0, 300));
  rr = await admin(`/api/campaigns/${camp204.id}/updates`);
  check("Loop204 admin view: updates deleted, phone gone",
    rr.status === 200 && (rr.body.updates ?? []).length === 0
      && !JSON.stringify(rr.body).includes("0300-2042042"),
    `got ${rr.status} ${JSON.stringify(rr.body).slice(0, 200)}`);
  rr = await giver204("/api/contributions/mine");
  const kept204 = (rr.body.items ?? []).find((i) => i.amount === 25);
  check("Loop204 supporter $25 record kept after creator delete",
    Boolean(kept204) && kept204.campaignStatus === "archived",
    JSON.stringify(rr.body).slice(0, 300));
  rr = await giver204("/api/notifications");
  check("Loop204 supporter archive notice has no old campaign title",
    (rr.body.items ?? []).some((n) => n.type === "campaign_archived"
      && !n.body.includes(`Loop204 personal ${stamp}`)),
    JSON.stringify((rr.body.items ?? []).slice(0, 2)));
  const { readFileSync } = await import("node:fs");
  const schema204 = readFileSync(
    new URL("../supabase/schema.sql", import.meta.url), "utf8");
  check("Loop204 schema scrub-archive guard exception present",
    schema204.includes("Loop 204: account-deletion scrub")
      && schema204.includes("new.title = 'Deleted campaign'"));
}

{
  // --- Loop 205: password recovery hardening ---
  // Note 1: confirm password is required server-side. These run
  // before the demo-mode refusal, so they are fully testable here.
  const guest205 = client();
  let rr = await guest205("/api/auth/reset", { method: "POST",
    body: JSON.stringify({ accessToken: "bogus-token",
      password: "brand-new-pass-205" }) });
  check("Loop205 reset without confirm password -> 400 confirm required",
    rr.status === 400 && /confirm/i.test(rr.body.error ?? ""),
    `got ${rr.status} ${JSON.stringify(rr.body)}`);
  rr = await guest205("/api/auth/reset", { method: "POST",
    body: JSON.stringify({ accessToken: "bogus-token",
      password: "brand-new-pass-205", confirmPassword: "" }) });
  check("Loop205 reset with empty confirm password -> 400 confirm required",
    rr.status === 400 && /confirm/i.test(rr.body.error ?? ""),
    `got ${rr.status} ${JSON.stringify(rr.body)}`);
  rr = await guest205("/api/auth/reset", { method: "POST",
    body: JSON.stringify({ accessToken: "bogus-token",
      password: "brand-new-pass-205", confirmPassword: "different-pass-205" }) });
  check("Loop205 reset with mismatched confirm -> 400 mismatch",
    rr.status === 400 && /do not match/.test(rr.body.error ?? ""),
    `got ${rr.status} ${JSON.stringify(rr.body)}`);
  rr = await guest205("/api/auth/reset", { method: "POST",
    body: JSON.stringify({ accessToken: "bogus-token",
      password: "brand-new-pass-205", confirmPassword: "brand-new-pass-205" }) });
  check("Loop205 reset with matching confirm passes confirm gate (demo 400)",
    rr.status === 400 && /demo mode/.test(rr.body.error ?? ""),
    `got ${rr.status} ${JSON.stringify(rr.body)}`);

  const { readFileSync } = await import("node:fs");
  const service205 = readFileSync(
    new URL("../lib/server/service.ts", import.meta.url), "utf8");
  // Minor 1: demo mode has no real Supabase recovery tokens, so the
  // amr gate itself cannot run end-to-end here — assert the gate's
  // shape in source (live proof needs a real reset email post-deploy).
  check("Loop205 reset requires recovery amr (otp/recovery, no password)",
    service205.includes("function isRecoveryToken")
      && service205.includes('methods.includes("otp")')
      && service205.includes('methods.includes("recovery")')
      && service205.includes('!methods.includes("password")'));
  check("Loop205 amr gate handles object and string entries, fails closed",
    service205.includes('typeof entry === "string"')
      && service205.includes("catch {\n    return false;"));
  check("Loop205 amr checked only after Supabase validates the token",
    service205.includes("if (!who.ok || !isRecoveryToken(accessToken))"));

  const recovery205 = readFileSync(
    new URL("../components/PasswordRecovery.tsx", import.meta.url), "utf8");
  // Minor 2: the hash error text is never rendered verbatim; only
  // known Supabase error codes map to our own wording.
  check("Loop205 reset page never reads error_description from hash",
    !recovery205.includes('hash.get("error_description")'));
  check("Loop205 reset page whitelists known Supabase error codes",
    recovery205.includes("otp_expired") && recovery205.includes("access_denied")
      && recovery205.includes("knownErrors[errorCode]"));
  check("Loop205 reset page checks hash type=recovery when present",
    recovery205.includes('type === "recovery"'));

  // --- Loop 206: confirms on irreversible admin actions ---
  // UI confirms cannot be clicked in this API suite; source-assert
  // their presence and wording, following the existing style.
  const reports206 = readFileSync(
    new URL("../app/admin/campaign-reports/page.tsx", import.meta.url), "utf8");
  check("Loop206 reports page archive asks confirm (name + cannot be brought back)",
    reports206.includes("cannot be brought back")
      && reports206.includes("Archive “${r.campaignTitle}”?"));
  check("Loop206 reports page dismiss asks confirm (reporter cannot re-report)",
    reports206.includes("will not be able to report this campaign again")
      && reports206.includes("Dismiss the report about “${r.campaignTitle}”?"));
  check("Loop206 reports page archive/dismiss no longer one-click",
    !reports206.includes('onClick={() => void reportAction(r.id, "archive")}')
      && !reports206.includes('onClick={() => void reportAction(r.id, "dismiss")}')
      && (reports206.match(/window\.confirm/g) ?? []).length >= 2);
  const admin206 = readFileSync(
    new URL("../app/admin/page.tsx", import.meta.url), "utf8");
  check("Loop206 admin Approve asks light confirm with campaign name",
    admin206.includes('action === "approve"')
      && admin206.includes("Approve “${c.title}”? It will go live"));

  // --- Loop 207: contribute success refreshes the supporters wall ---
  // The wall is server-rendered; without router.refresh() the new
  // supporter never sees their own name/message until a reload.
  // Source-assert, following the Loop205/206 UI style.
  const panel207 = readFileSync(
    new URL("../components/ContributePanel.tsx", import.meta.url), "utf8");
  check("Loop207 ContributePanel imports useRouter",
    panel207.includes('import { useRouter } from "next/navigation"')
      && panel207.includes("const router = useRouter()"));
  check("Loop207 success path calls router.refresh() for the wall",
    panel207.includes("router.refresh()")
      && panel207.indexOf("router.refresh()") > panel207.indexOf("setState(\"done\")"));
  check("Loop207 success clears message and custom amount fields",
    panel207.includes('setSupportMessage("")')
      && panel207.includes('setCustom("")'));


  // --- UI-Deploy-Verify + Loop 208: hero overflow, honest verified
  // wording, featured is live + not duplicated in Trending, Funded+
  // Ending-soon explanation, tab deep-links ---
  const home208 = readFileSync(new URL("../app/(home)/page.tsx", import.meta.url), "utf8");
  check("UI-Verify hero grid cannot overflow a 360px phone",
    home208.includes("grid-cols-[minmax(0,1fr)]")
      && (home208.match(/min-w-0/g) ?? []).length >= 3);
  check("UI-Verify verified badge wording is admin-approved, not identity",
    home208.includes("an admin approved the creator")
      && !home208.includes("confirmed their identity"));
  const footer208 = readFileSync(
    new URL("../components/Footer.tsx", import.meta.url), "utf8");
  check("UI-Verify footer verified wording matches (no identity claim)",
    footer208.includes("an admin approved the creator")
      && !footer208.includes("confirmed their identity"));
  check("Loop208 featured picks first live campaign, trending excludes it",
    home208.includes('page.items.find((c) => c.status === "live")')
      && home208.includes("page.items.filter((c) => c.id !== featured?.id)"));
  const homeHtml208 = await (await fetch(`${BASE}/`)).text();
  const slugCounts208 = {};
  for (const m of homeHtml208.matchAll(/href="\/campaigns\/([a-z0-9-]+)"/g)) {
    slugCounts208[m[1]] = (slugCounts208[m[1]] ?? 0) + 1;
  }
  check("Loop208 no campaign linked twice on home (featured + trending)",
    Object.values(slugCounts208).every((n) => n === 1)
      && Object.keys(slugCounts208).length >= 2,
    JSON.stringify(slugCounts208));
  const fundedEnding208 = await (await fetch(
    `${BASE}/discover?status=funded&ending=1`)).text();
  check("Loop208 Funded + Ending soon explains why it is empty",
    fundedEnding208.includes("Funded campaigns have already met their goal"));
  const tabs208 = readFileSync(
    new URL("../components/CampaignTabs.tsx", import.meta.url), "utf8");
  check("Loop208 tabs deep-link via URL hash (read, write, hashchange)",
    tabs208.includes("window.location.hash")
      && tabs208.includes("replaceState")
      && tabs208.includes('"hashchange"'));

  // --- UI round 3: post-contribution share prompt, launch checklist,
  // story-length hint (LaunchGood/Kiva/Patreon/Ko-fi patterns) ---
  check("UI3 success shows share prompt with demo label in shared text",
    panel207.includes("One share helps this campaign reach more people")
      && panel207.includes("I just supported this campaign. Demo contribution — no real money.")
      && panel207.includes("https://wa.me/?text="));
  const dash3 = readFileSync(
    new URL("../app/dashboard/page.tsx", import.meta.url), "utf8");
  check("UI3 dashboard launch checklist derived from real data",
    dash3.includes("Launch checklist")
      && dash3.includes("Share it with 5–10 close people first")
      && dash3.includes("!(t.live + t.funded > 0 && t.contributions > 0)"));
  const form3 = readFileSync(
    new URL("../components/CampaignForm.tsx", import.meta.url), "utf8");
  check("UI3 story-length hint with live word count",
    form3.includes("Aim for 100+ words: who this is for")
      && form3.includes("good length. Supporters can picture the need clearly."));
}

// --- Loop 209: self-contained offline page + cache version + manifest ---
{
  const { readFileSync } = await import("node:fs");
  r = await modOther("/offline.html");
  check("Loop209 /offline.html served self-contained (no app bundles)",
    r.status === 200 && r.text.includes("You are offline")
      && !r.text.includes("/_next/static/")
      && !r.text.includes('href="/discover"')
      && r.text.includes("<style>"), `status=${r.status}`);
  check("Loop209 offline Try again reloads, auto-reloads on reconnect",
    r.text.includes("location.reload()") && r.text.includes('"online"'));
  const sw209 = readFileSync(new URL("../public/sw.js", import.meta.url), "utf8");
  check("Loop209 sw caches offline.html under bumped version",
    sw209.includes('"hopevia-offline-v2"') && sw209.includes('"/offline.html"')
      && !sw209.includes('cache.add("/offline")'));
  check("Loop209 sw activate refreshes cached offline page",
    sw209.includes('fetch(OFFLINE_URL, { cache: "no-cache" })')
      && sw209.includes("cache.put(OFFLINE_URL"));
  r = await modOther("/sw.js");
  check("Loop209 /sw.js served with v2 cache", r.status === 200
    && r.text.includes("hopevia-offline-v2"), `status=${r.status}`);
  r = await modOther("/manifest.webmanifest");
  const manifest209 = JSON.parse(r.text);
  check("Loop209 manifest maskable icon + capped short_name",
    manifest209.icons.some((i) => i.purpose === "maskable")
      && manifest209.short_name.length <= 12,
    `short_name=${manifest209.short_name}`);
  const offlinePage209 = readFileSync(
    new URL("../app/offline/page.tsx", import.meta.url), "utf8");
  check("Loop209 /offline page Try again reloads (no home link)",
    offlinePage209.includes("TryAgainButton") && !offlinePage209.includes('href="/"'));
}

// UI Round 5: notifications empty state + discover category suggestions.
{
  const { readFileSync } = await import("node:fs");
  const notifSrc = readFileSync(new URL("../app/notifications/page.tsx", import.meta.url), "utf8");
  check("UIR5 notifications empty state has next steps",
    notifSrc.includes("Discover campaigns") && notifSrc.includes("Start a campaign")
      && notifSrc.includes("border-dashed"));
  const discoverSrc = readFileSync(new URL("../app/discover/page.tsx", import.meta.url), "utf8");
  check("UIR5 discover no-results offers category browse",
    discoverSrc.includes("Or browse a category") && discoverSrc.includes("category: cat.slug"));
}


// --- Loop 210-211: loading skeletons + tabs without JS ---
{
  const { readFileSync, existsSync } = await import("node:fs");
  const skel = readFileSync(new URL("../components/Skeleton.tsx", import.meta.url), "utf8");
  check("Loop210 card skeleton image h-40 matches real card",
    skel.includes('className="h-40 bg-line/60"') && !skel.includes("h-44"));
  check("Loop210 discover skeleton mirrors chrome (search/chips/status)",
    skel.includes("ChipRow") && skel.includes("mt-8 grid gap-6"));
  // UI round 6: home skeleton moved into the (home) route group;
  // a root/detail loading.tsx streamed a 200 shell and turned
  // missing/archived/draft campaign 404s into soft-404s.
  check("Loop210 home skeleton scoped to (home), no detail loading",
    existsSync(new URL("../app/(home)/loading.tsx", import.meta.url))
      && !existsSync(new URL("../app/loading.tsx", import.meta.url))
      && !existsSync(new URL("../app/campaigns/[slug]/loading.tsx", import.meta.url))
      && skel.includes("HomeSkeleton"));
  const dash210 = readFileSync(new URL("../app/dashboard/page.tsx", import.meta.url), "utf8");
  const notif210 = readFileSync(new URL("../app/notifications/page.tsx", import.meta.url), "utf8");
  check("Loop210 client Loading text has role=status",
    dash210.includes('<p role="status"') && notif210.includes('<p role="status"'));
  const tabs211 = readFileSync(new URL("../components/CampaignTabs.tsx", import.meta.url), "utf8");
  check("Loop211 pre-JS tabs are anchors, panels focusable",
    tabs211.includes('href={`#campaign-panel-${tab.id}`}')
      && tabs211.includes("tabIndex={0}"));
  r = await modOther("/discover");
  const slug211 = r.text.match(/\/campaigns\/([a-z0-9-]+)/)?.[1];
  r = await modOther(`/campaigns/${slug211}`);
  check("Loop211 SSR detail: anchor tabs, no aria-selected lie, panel tabindex",
    r.status === 200 && r.text.includes('href="#campaign-panel-updates"')
      && !r.text.includes('aria-selected="true"')
      && r.text.includes('id="campaign-panel-story"')
      && /campaign-panel-story[^>]*tabindex="0"/i.test(r.text),
    `status=${r.status} slug=${slug211}`);
}

// UI Round 6: save-for-later (device-local) + Saved page.
{
  const { readFileSync } = await import("node:fs");
  const saveBtn = readFileSync(
    new URL("../components/SaveCampaignButton.tsx", import.meta.url), "utf8");
  check("UIR6 save button honest device-local copy, aria-pressed",
    saveBtn.includes("Save for later")
      && saveBtn.includes("Saved on this device")
      && saveBtn.includes("aria-pressed")
      && !saveBtn.includes("reminder email"));
  const savedPage = readFileSync(
    new URL("../app/saved/page.tsx", import.meta.url), "utf8");
  check("UIR6 saved page empty state + no-sync honesty",
    savedPage.includes("Nothing saved yet")
      && savedPage.includes("not synced")
      && savedPage.includes("no reminder is sent"));
  r = await modOther("/saved");
  check("UIR6 /saved serves 200 with heading",
    r.status === 200 && r.text.includes("Saved campaigns"),
    `status=${r.status}`);
  r = await modOther("/discover");
  const slugR6 = r.text.match(/\/campaigns\/([a-z0-9-]+)/)?.[1];
  r = await modOther(`/campaigns/${slugR6}`);
  check("UIR6 detail page offers Save for later",
    r.status === 200 && r.text.includes("Save for later"),
    `status=${r.status} slug=${slugR6}`);
}

// UI Round 7: theme quick-search chips + 404 way back in.
{
  r = await modOther("/");
  check("UIR7 home hero offers Try quick-search chips",
    r.status === 200 && r.text.includes("Try:")
      && r.text.includes('href="/discover?q=water"')
      && r.text.includes('href="/discover?q=school"')
      && !r.text.includes("Popular searches"),
    `status=${r.status}`);
  r = await modOther("/discover?q=water");
  check("UIR7 quick-search term reaches matching campaigns",
    r.status === 200 && /campaigns? found/.test(r.text)
      && !r.text.includes("No campaigns found"),
    `status=${r.status}`);
  r = await modOther("/no-such-page-uir7");
  check("UIR7 404 offers search + category way back",
    r.status === 404 && r.text.includes("Page not found")
      && r.text.includes('action="/discover"')
      && r.text.includes('href="/discover?category=education"')
      && r.text.includes("Browse campaigns"),
    `status=${r.status}`);
}

// UI Round 8: similar campaigns on detail (same category, not self).
{
  r = await modOther("/discover");
  const slugR8 = r.text.match(/\/campaigns\/([a-z0-9-]+)/)?.[1];
  r = await modOther(`/campaigns/${slugR8}`);
  const similarAt = r.text.indexOf("Similar");
  check("UIR8 detail shows similar campaigns section",
    r.status === 200 && similarAt > 0
      && r.text.includes("See all in this category"),
    `status=${r.status} slug=${slugR8}`);
  const afterSimilar = similarAt > 0
    ? r.text.slice(similarAt, r.text.indexOf("</section>", similarAt)) : "";
  check("UIR8 similar list links other campaigns, not itself",
    /\/campaigns\/[a-z0-9-]+/.test(afterSimilar)
      && !afterSimilar.includes(`href="/campaigns/${slugR8}"`),
    `slug=${slugR8}`);
}

// UI Round 9: native search suggestions + saved ending-soon badge.
{
  r = await modOther("/");
  check("UIR9 home search offers real suggestions",
    r.status === 200 && r.text.includes('list="home-search-suggestions"')
      && r.text.includes('<datalist id="home-search-suggestions">')
      && r.text.includes("<option"),
    `status=${r.status}`);
  r = await modOther("/discover");
  check("UIR9 discover search offers real suggestions",
    r.status === 200 && r.text.includes('list="discover-search-suggestions"')
      && r.text.includes('<datalist id="discover-search-suggestions">'),
    `status=${r.status}`);
  const { readFileSync } = await import("node:fs");
  const savedSrc = readFileSync(
    new URL("../app/saved/page.tsx", import.meta.url), "utf8");
  const savedLib = readFileSync(
    new URL("../lib/saved-campaigns.ts", import.meta.url), "utf8");
  check("UIR9 saved shelf warns ending soon, soonest first",
    savedSrc.includes("Ending soon") && savedSrc.includes("savedDaysLeft")
      && savedLib.includes("endDate"));
}

// UI Round 10: update-composer starters/cadence + print poster.
{
  const { readFileSync } = await import("node:fs");
  const upd = readFileSync(
    new URL("../components/CampaignUpdates.tsx", import.meta.url), "utf8");
  check("UIR10 update composer has starters + cadence tip",
    upd.includes("Update starters") && upd.includes("Milestone reached")
      && upd.includes("since your last update")
      && upd.includes("Starter not applied"));
  const share = readFileSync(
    new URL("../components/ShareButton.tsx", import.meta.url), "utf8");
  check("UIR10 share offers print poster for offline sharing",
    share.includes("Print poster (offline sharing)")
      && share.includes("window.print()"));
}

// UI Round 11: printable poster page (offline sharing).
{
  r = await modOther("/discover");
  const slugR11 = r.text.match(/\/campaigns\/([a-z0-9-]+)/)?.[1];
  r = await modOther(`/campaigns/${slugR11}/poster`);
  check("UIR11 poster page shows title, progress, address, demo label",
    r.status === 200 && r.text.includes("Support this campaign at")
      && r.text.includes(`/campaigns/${slugR11}`)
      && r.text.includes("Demo contribution — no real money")
      && r.text.includes("Print this poster"),
    `status=${r.status} slug=${slugR11}`);
  r = await modOther("/campaigns/no-such-campaign-uir11/poster");
  check("UIR11 poster for missing campaign is 404",
    r.status === 404, `status=${r.status}`);
  r = await modOther(`/campaigns/${slugR11}`);
  check("UIR11 detail links to poster",
    r.status === 200
      && r.text.includes(`href="/campaigns/${slugR11}/poster"`),
    `status=${r.status}`);
}

// --- Loop 212-213: link edges + password fields ---
{
  const { readFileSync } = await import("node:fs");
  const linked = readFileSync(
    new URL("../components/LinkedText.tsx", import.meta.url), "utf8");
  check("Loop212 LinkedText case-insensitive + real-host guard",
    linked.includes(")/gi;") && linked.includes("hasRealHost")
      && linked.includes('link.includes("@")'));
  const pwInput = readFileSync(
    new URL("../components/PasswordInput.tsx", import.meta.url), "utf8");
  check("Loop213 PasswordInput show/hide + caps-lock warning",
    pwInput.includes('"Hide password"') && pwInput.includes('"Show password"')
      && pwInput.includes("aria-pressed")
      && pwInput.includes('getModifierState("CapsLock")')
      && pwInput.includes("Caps Lock is on."));
  for (const [label, file] of [
    ["AuthForm", "../components/AuthForm.tsx"],
    ["settings", "../app/settings/page.tsx"],
    ["PasswordRecovery", "../components/PasswordRecovery.tsx"],
  ]) {
    const src = readFileSync(new URL(file, import.meta.url), "utf8");
    check(`Loop213 ${label} uses PasswordInput, no bare password field`,
      src.includes("<PasswordInput") && !src.includes('type="password"'));
  }
  // Space at either end: rejected with a clear message, and the
  // common-password dodge (" hopevia123 ") is closed with it.
  for (const [label, password] of [
    ["leading space", " hopevia-test-123"],
    ["trailing space", "hopevia-test-123 "],
    ["common password padded", " hopevia123 "],
  ]) {
    const { r: sr } = await signup("Space Pw",
      `spacepw-${label.replace(/\W+/g, "")}-${stamp}@example.com`, password);
    check(`Loop213 signup rejects ${label}`,
      sr.status === 400
        && JSON.stringify(sr.body).includes("start or end with a space"),
      `status=${sr.status} body=${JSON.stringify(sr.body)}`);
  }
  // Login form is client-rendered (SSR shows Loading), so count the
  // fields in source: AuthForm 1 + settings 5 + reset 2 = all 8.
  const pwCount = ["../components/AuthForm.tsx", "../app/settings/page.tsx",
    "../components/PasswordRecovery.tsx"]
    .map((f) => readFileSync(new URL(f, import.meta.url), "utf8"))
    .join("").split("<PasswordInput").length - 1;
  check("Loop213 all 8 password fields use PasswordInput",
    pwCount === 8, `count=${pwCount}`);
}

// --- Loop 214: credential-change throttle + in-app notice ---
{
  const { c: credUser, r: credSignup } = await signup("Cred Tester",
    `cred214-${stamp}@example.com`);
  check("Loop214 setup signup 201", credSignup.status === 201,
    `got ${credSignup.status}`);
  let all400 = true;
  for (let i = 0; i < 10; i++) {
    const wr = await credUser("/api/settings/email", { method: "POST",
      body: JSON.stringify({ email: `cred214-new-${stamp}@example.com`,
        currentPassword: `wrong-guess-${i}` }) });
    if (wr.status !== 400) all400 = false;
  }
  check("Loop214 first 10 wrong current-password tries -> 400", all400);
  const locked = await credUser("/api/settings/email", { method: "POST",
    body: JSON.stringify({ email: `cred214-new-${stamp}@example.com`,
      currentPassword: "hopevia-test-123" }) });
  check("Loop214 11th try locked 429 even with correct password",
    locked.status === 429, `got ${locked.status}`);
  const lockedPw = await credUser("/api/settings/password",
    { method: "POST", body: JSON.stringify({
      currentPassword: "hopevia-test-123",
      newPassword: "hopevia-test-456" }) });
  check("Loop214 password form shares the lock (429)",
    lockedPw.status === 429, `got ${lockedPw.status}`);

  // Success clears the counter and leaves in-app notices.
  const { c: noteUser } = await signup("Notice Tester",
    `note214-${stamp}@example.com`);
  for (let i = 0; i < 3; i++)
    await noteUser("/api/settings/email", { method: "POST",
      body: JSON.stringify({ email: `note214-new-${stamp}@example.com`,
        currentPassword: "wrong-guess" }) });
  const emailOk = await noteUser("/api/settings/email", { method: "POST",
    body: JSON.stringify({ email: `note214-new-${stamp}@example.com`,
      currentPassword: "hopevia-test-123" }) });
  check("Loop214 email change still works under the cap",
    emailOk.status === 200, `got ${emailOk.status}`);
  let cleared = true;
  for (let i = 0; i < 9; i++) {
    const wr = await noteUser("/api/settings/password", { method: "POST",
      body: JSON.stringify({ currentPassword: "wrong-guess",
        newPassword: "hopevia-test-456" }) });
    if (wr.status !== 400) cleared = false;
  }
  check("Loop214 success cleared the failure counter", cleared);
  const pwOk = await noteUser("/api/settings/password", { method: "POST",
    body: JSON.stringify({ currentPassword: "hopevia-test-123",
      newPassword: "hopevia-test-456" }) });
  check("Loop214 password change 200", pwOk.status === 200,
    `got ${pwOk.status}`);
  const notes = await noteUser("/api/notifications");
  const types = (notes.body?.items ?? []).map((n) => n.type);
  check("Loop214 email change left an in-app notice",
    types.includes("account_email_changed"),
    `types=${JSON.stringify(types)}`);
  check("Loop214 password change left an in-app notice",
    types.includes("account_password_changed"),
    `types=${JSON.stringify(types)}`);
  const emailNote = (notes.body?.items ?? [])
    .find((n) => n.type === "account_email_changed");
  check("Loop214 email notice names old and new address",
    !!emailNote && emailNote.body.includes(`note214-${stamp}@example.com`)
      && emailNote.body.includes(`note214-new-${stamp}@example.com`));
  const { readFileSync } = await import("node:fs");
  const schema214 = readFileSync(
    new URL("../supabase/schema.sql", import.meta.url), "utf8");
  check("Loop214 schema RPC allows self credential notices only",
    schema214.includes("'account_email_changed'")
      && schema214.includes("'account_password_changed'")
      && schema214.includes("allowed := p_user_id = auth.uid()"));
  const notifPage = readFileSync(
    new URL("../app/notifications/page.tsx", import.meta.url), "utf8");
  check("Loop214 notifications page labels credential notices",
    notifPage.includes("account_email_changed")
      && notifPage.includes("account_password_changed"));
}

// Loop215-217 queued fixes + UIR12 category intro.
{
  const { readFileSync } = await import("node:fs");
  const prog = readFileSync(new URL("../lib/progress.ts", import.meta.url), "utf8");
  check("Loop216 daysLeftLabel ends-today under 24h",
    prog.includes("ms < 86_400_000") && prog.includes('"Ends today"'));
  const hdr = readFileSync(new URL("../components/Header.tsx", import.meta.url), "utf8");
  check("Loop217 header refreshes badge on route/focus/visibility + 99+ cap",
    hdr.includes("usePathname") && hdr.includes("visibilitychange")
      && hdr.includes('"99+"'));
  const brand = readFileSync(new URL("../app/admin/branding/page.tsx", import.meta.url), "utf8");
  check("Loop215 branding long-title warning",
    brand.includes("browser tabs and search results may cut it off"));
  r = await modOther("/discover?category=education");
  check("UIR12 category landing heading + intro",
    r.status === 200 && r.text.includes("Education campaigns")
      && r.text.includes("help someone keep learning"),
    `status=${r.status}`);
  r = await modOther("/discover");
  check("UIR12 plain discover heading unchanged",
    r.status === 200 && r.text.includes("Discover campaigns"));
}

// Loop218 queued fixes + UIR13 more-by-organizer.
{
  const { readFileSync } = await import("node:fs");
  const dash = readFileSync(new URL("../app/dashboard/page.tsx", import.meta.url), "utf8");
  check("Loop218 dashboard share hint only with a campaign",
    dash.includes("t.contributions === 0 && t.campaigns > 0"));
  const mine = readFileSync(new URL("../app/my-contributions/page.tsx", import.meta.url), "utf8");
  check("Loop218 first-contribution copy only on all filter",
    mine.includes('filter === "all"') && mine.includes("Nothing here yet"));
  const detail = readFileSync(new URL("../app/campaigns/[slug]/page.tsx", import.meta.url), "utf8");
  check("UIR13 more-by-organizer search link",
    detail.includes("More by this organizer")
      && detail.includes("/discover?q=${encodeURIComponent(campaign.creatorName)}"));
}

// UIR14 active-filter removable chips.
{
  let r = await modOther("/discover?category=education&verified=1");
  check("UIR14 active filter chips shown",
    r.status === 200 && r.text.includes("Active filters:")
      && r.text.includes("Remove filter Education")
      && r.text.includes("Remove filter Verified only")
      && r.text.includes("Clear all"), `status=${r.status}`);
  r = await modOther("/discover");
  check("UIR14 no chips without filters",
    r.status === 200 && !r.text.includes("Active filters:"));
}

// UIR15 contact topic routing + privacy/terms on-this-page anchors.
{
  let r = await modOther("/contact");
  check("UIR15 contact topic cards + before-you-write checklist",
    r.status === 200 && r.text.includes("What do you need help with?")
      && r.text.includes("A campaign looks wrong")
      && r.text.includes("Refund a demo contribution")
      && r.text.includes("exact email you signed up with")
      && r.text.includes("deactivated"), `status=${r.status}`);
  r = await modOther("/privacy");
  check("UIR15 privacy on-this-page anchors",
    r.status === 200 && r.text.includes('href="#delete"')
      && r.text.includes('id="delete"') && r.text.includes('href="#cookies"'));
  r = await modOther("/terms");
  check("UIR15 terms on-this-page anchors",
    r.status === 200 && r.text.includes('href="#demo-contributions"')
      && r.text.includes('id="demo-contributions"'));
}

// Loop219/220 queued fixes.
{
  const { readFileSync } = await import("node:fs");
  const form = readFileSync(new URL("../components/CampaignForm.tsx", import.meta.url), "utf8");
  check("Loop219 preview real progress + placeholders",
    form.includes("existing?.raised") && form.includes("Set a goal amount")
      && form.includes("Pick an end date") && !form.includes('w-0 rounded-full'));
  const act = readFileSync(new URL("../app/admin/activity/page.tsx", import.meta.url), "utf8");
  check("Loop220 activity filter/search/load-older",
    act.includes("Load older entries") && act.includes("All actions")
      && act.includes("hasMore"));
}

console.log(`\nLoop functional: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
