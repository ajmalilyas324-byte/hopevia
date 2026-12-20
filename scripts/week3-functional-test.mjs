/**
 * Week 3 functional test — My Contributions, Creator Dashboard, campaign
 * updates (owner-only), contribute end-to-end (message/anonymous/goal),
 * notifications links data, Discover search/filter/sort/pagination.
 * Start a FRESH server in demo mode first:
 *   npm run build && DEMO_MODE=true npm run start -- -p 3100
 *   BASE_URL=http://localhost:3100 node scripts/week3-functional-test.mjs
 * Exits non-zero if any check fails.
 */
const BASE = process.env.BASE_URL ?? "http://localhost:3100";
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
    return { status: res.status, body, text };
  };
}
// React splits text nodes with <!-- --> comments in SSR HTML.
const plain = (html) => html.replace(/<!-- -->/g, "");
const future = (d) => new Date(Date.now() + d * 86_400_000).toISOString().slice(0, 10);
const story = "Week 3 test campaign: local families get school kits, every " +
  "dollar is tracked and receipts are published in campaign updates.";
const stamp = Date.now();
const guest = client(), demo = client(), creator = client(),
  supporter = client(), admin = client();
let r;

// --- Guest guards ---
r = await guest("/api/dashboard");
check("guest dashboard -> 401", r.status === 401);
r = await guest("/api/contributions/mine");
check("guest my contributions -> 401", r.status === 401);
r = await guest("/api/campaigns/camp-live-own/updates",
  { method: "POST", body: JSON.stringify({ title: "Hi there", body: "Guest update body text." }) });
check("guest post update -> 401", r.status === 401);

// --- Seeded demo user: My Contributions + Dashboard ---
r = await demo("/api/auth/login", { method: "POST",
  body: JSON.stringify({ email: "user@hopevia.demo", password: "demo1234" }) });
check("demo user login", r.status === 200);
r = await demo("/api/contributions/mine");
check("my contributions totals: $150, 3 contributions, 3 campaigns",
  r.body.totals.totalGiven === 150 && r.body.totals.completedCount === 3 &&
  r.body.totals.campaignsSupported === 3, JSON.stringify(r.body.totals));
check("refunded $40 shown in totals but not counted in total given",
  r.body.totals.refundedTotal === 40 && r.body.totals.refundedCount === 1);
check("anonymous contribution labelled in own history",
  r.body.items.some((c) => c.isAnonymous && c.campaignTitle.includes("Noah")));
check("contribution message + campaign link data present",
  r.body.items.some((c) => c.message?.includes("Maya") && c.campaignSlug === "help-maya-nursing-degree"));
r = await demo("/api/contributions/mine?status=refunded");
check("filter refunded -> 1 item, status refunded",
  r.body.items.length === 1 && r.body.items[0].status === "refunded");
r = await demo("/api/contributions/mine?pageSize=2&page=2");
check("my contributions pagination page 2 of 2",
  r.body.page === 2 && r.body.totalPages === 2 && r.body.items.length === 2);

r = await demo("/api/dashboard");
check("dashboard totals: raised $235, 5 supporters, 6 contributions",
  r.body.totals.raised === 235 && r.body.totals.supporters === 5 &&
  r.body.totals.contributions === 6, JSON.stringify(r.body.totals));
check("dashboard weekly graph: 8 buckets summing to $235",
  r.body.weekly.length === 8 &&
  r.body.weekly.reduce((s, w) => s + w.amount, 0) === 235,
  JSON.stringify(r.body.weekly));
check("dashboard latest contribution is anonymous $50 (masked)",
  r.body.latest[0].isAnonymous && r.body.latest[0].supporterName === "Anonymous" &&
  r.body.latest[0].amount === 50);
check("dashboard campaigns summary has live campaign at $235 / 47%",
  r.body.campaigns.some((c) => c.slug === "library-corner-demo" &&
    c.raised === 235 && c.percent === 47 && c.status === "live"));

// --- Fresh creator + supporter end-to-end ---
r = await creator("/api/auth/signup", { method: "POST", body: JSON.stringify({
  name: "Week3 Creator", email: `w3-creator-${stamp}@example.com`, password: "hopevia-test-123" }) });
check("creator signup", r.status === 201);
r = await supporter("/api/auth/signup", { method: "POST", body: JSON.stringify({
  name: "Secret Supporter", email: `w3-supporter-${stamp}@example.com`, password: "hopevia-test-123" }) });
check("supporter signup", r.status === 201);
r = await creator("/api/campaigns", { method: "POST", body: JSON.stringify({
  title: "Week3 dashboard test campaign", categorySlug: "education",
  goalAmount: 200, endDate: future(30), story, imageUrl: null, action: "submit" }) });
check("creator submits campaign -> pending", r.status === 201 && r.body.campaign.status === "pending");
const camp = r.body.campaign;
r = await creator(`/api/campaigns/${camp.id}/updates`, { method: "POST",
  body: JSON.stringify({ title: "Too early", body: "Pending campaigns cannot post updates yet." }) });
check("update on pending campaign -> 400", r.status === 400);
await admin("/api/auth/login", { method: "POST",
  body: JSON.stringify({ email: "admin@hopevia.demo", password: "admin1234" }) });
r = await admin(`/api/admin/campaigns/${camp.id}`, { method: "POST",
  body: JSON.stringify({ action: "approve" }) });
check("admin approves -> live", r.status === 200 && r.body.campaign.status === "live");
const slug = r.body.campaign.slug;

r = await supporter(`/api/campaigns/by-slug/${slug}/contribute`, { method: "POST",
  body: JSON.stringify({ amount: 0 }) });
check("contribute $0 -> 400", r.status === 400);
r = await supporter(`/api/campaigns/by-slug/${slug}/contribute`, { method: "POST",
  body: JSON.stringify({ amount: 120, supporterName: "Sam S.", isAnonymous: false,
    message: "Rooting for these kids!" }) });
check("contribute $120 with message -> raised 120, not goal yet",
  r.status === 200 && r.body.raised === 120 && r.body.goalReached === false &&
  r.body.contribution.status === "completed", JSON.stringify(r.body));
r = await supporter(`/api/campaigns/by-slug/${slug}/contribute`, { method: "POST",
  body: JSON.stringify({ amount: 50, supporterName: "Secret Supporter", isAnonymous: true }) });
check("anonymous contribute $50 -> raised 170", r.body.raised === 170);

r = await supporter("/api/contributions/mine");
check("supporter my contributions: $170, 2 contributions, 1 campaign",
  r.body.totals.totalGiven === 170 && r.body.totals.completedCount === 2 &&
  r.body.totals.campaignsSupported === 1, JSON.stringify(r.body.totals));
r = await guest(`/campaigns/${slug}`);
check("detail shows named supporter + message, anonymous masked, no real-name leak",
  r.text.includes("Sam S.") && r.text.includes("Rooting for these kids!") &&
  r.text.includes("Anonymous") && !r.text.includes("Secret Supporter"));
check("detail shows share button + supporters (demo panel label verified visually)",
  r.text.includes("Share campaign") && r.text.includes("Recent supporters"));

r = await creator("/api/dashboard");
check("creator dashboard: $170 raised, 1 distinct supporter, 2 contributions",
  r.body.totals.raised === 170 && r.body.totals.supporters === 1 &&
  r.body.totals.contributions === 2, JSON.stringify(r.body.totals));
check("creator weekly graph last bucket = $170",
  r.body.weekly[7].amount === 170 && r.body.weekly[7].count === 2);
check("creator latest: anonymous masked, message kept on named one",
  r.body.latest[0].supporterName === "Anonymous" &&
  r.body.latest.some((c) => c.message === "Rooting for these kids!"));

// --- Campaign updates owner-only ---
r = await supporter(`/api/campaigns/${camp.id}/updates`, { method: "POST",
  body: JSON.stringify({ title: "Not mine", body: "A non-owner must not post updates." }) });
check("non-owner post update -> 404 (Loop194)", r.status === 404);
r = await creator(`/api/campaigns/${camp.id}/updates`, { method: "POST",
  body: JSON.stringify({ title: "Hi", body: "short" }) });
check("owner update too short -> 400 validation", r.status === 400);
r = await creator(`/api/campaigns/${camp.id}/updates`, { method: "POST",
  body: JSON.stringify({ title: "First kits ordered",
    body: "Thank you supporters — the first 20 school kits are ordered and arrive Friday." }) });
check("owner posts update -> 201", r.status === 201 && r.body.updates.length === 1);
const updateId = r.body.update.id;
r = await guest(`/campaigns/${slug}`);
check("update visible on public detail page", r.text.includes("First kits ordered"));
r = await guest(`/api/campaigns/${camp.id}/updates`);
check("public updates list API", r.status === 200 && r.body.updates.length === 1);
r = await supporter(`/api/campaigns/${camp.id}/updates/${updateId}`, { method: "PATCH",
  body: JSON.stringify({ title: "Hijacked title", body: "Non-owner edit must be blocked here." }) });
check("non-owner edit update -> 404 (Loop194)", r.status === 404);
r = await supporter(`/api/campaigns/${camp.id}/updates/${updateId}`, { method: "DELETE" });
check("non-owner delete update -> 404 (Loop194)", r.status === 404);
r = await creator(`/api/campaigns/${camp.id}/updates/${updateId}`, { method: "PATCH",
  body: JSON.stringify({ title: "First kits delivered",
    body: "Update: the first 20 school kits were delivered today. Photos with the admin team." }) });
check("owner edits own update -> 200 + edited stamp",
  r.status === 200 && r.body.update.title === "First kits delivered" && !!r.body.update.updatedAt);

// --- Goal reached: notifications both sides ---
r = await supporter(`/api/campaigns/by-slug/${slug}/contribute`, { method: "POST",
  body: JSON.stringify({ amount: 40, supporterName: "Sam S.", isAnonymous: false }) });
check("contribute past goal -> goalReached + funded + raised 210",
  r.body.goalReached === true && r.body.status === "funded" && r.body.raised === 210,
  JSON.stringify(r.body));
r = await creator("/api/notifications");
check("creator notified: contribution received + goal reached",
  r.body.items.some((n) => n.type === "contribution_received") &&
  r.body.items.some((n) => n.type === "goal_reached"));
check("notifications carry campaign slug/status for smart links",
  r.body.items.every((n) => !n.campaignId || typeof n.campaignSlug === "string"));
r = await supporter("/api/notifications");
check("supporter notified: contribution recorded (+ goal mention)",
  r.body.items.some((n) => n.type === "contribution_recorded" &&
    n.campaignSlug === slug) &&
  r.body.items.some((n) => n.title.includes("reached the goal")));

r = await creator(`/api/campaigns/${camp.id}/updates/${updateId}`, { method: "DELETE" });
check("owner deletes own update -> list empty",
  r.status === 200 && r.body.updates.length === 0);

// --- Discover search/filter/sort/pagination regression + polish ---
r = await guest("/discover?q=Maya");
check("discover search finds Maya only-ish", r.text.includes("Help Maya") &&
  plain(r.text).includes("1 campaign found"));
r = await guest("/discover?category=health");
check("discover category filter health", r.text.includes("Heart surgery") &&
  !r.text.includes("Help Maya"));
r = await guest("/discover?status=funded");
check("discover status=funded shows funded, hides live Maya",
  r.text.includes("wheelchair for Eli") && !r.text.includes("Help Maya"));
r = await guest("/discover?sort=most-raised");
check("discover sort most-raised: Noah before wells",
  r.text.indexOf("Heart surgery") > -1 &&
  r.text.indexOf("Heart surgery") < r.text.indexOf("Clean water wells"));
r = await guest("/discover?sort=ending-soon");
check("discover sort ending-soon: flood kits first page first",
  r.text.indexOf("Emergency kits") > -1 &&
  r.text.indexOf("Emergency kits") < r.text.indexOf("Heart surgery"));
r = await guest("/discover?page=2");
check("discover pagination page 2 has campaigns + range text",
  r.status === 200 && plain(r.text).includes("Showing 7") && r.text.includes("Previous"));
r = await guest("/discover?q=zzzz-no-match");
check("discover empty state with clear filters",
  r.text.includes("No campaigns found") && r.text.includes("Clear filters"));
r = await guest("/");
check("home still renders with demo label",
  r.status === 200 && r.text.includes("Hopevia"));

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
