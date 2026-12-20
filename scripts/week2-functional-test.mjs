/**
 * Week 2 functional test — scripted HTTP flows against a running server
 * in demo mode (no Supabase env). Start fresh so the demo store is seeded:
 *   npm run build && DEMO_MODE=true npm run start -- -p 3100
 *   BASE_URL=http://localhost:3100 node scripts/week2-functional-test.mjs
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
const future = (days) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
const story = "This campaign helps local families with school costs. " +
  "Every dollar is tracked and receipts are published in campaign updates for supporters.";
const campaignBody = (patch = {}) => ({
  title: "Week2 test campaign for school kits", categorySlug: "education",
  goalAmount: 200, endDate: future(30), story, imageUrl: null, ...patch,
});

const guest = client(), creator = client(), other = client(), admin = client();
const email = `week2-${Date.now()}@example.com`;

// --- Guards for guests ---
let r = await guest("/api/me");
check("guest /api/me -> no profile, demo mode", r.body.profile === null && r.body.mode === "demo");
r = await guest("/api/campaigns", { method: "POST", body: JSON.stringify(campaignBody()) });
check("guest create campaign -> 401", r.status === 401, `got ${r.status}`);
r = await guest("/api/admin/overview");
check("guest admin overview -> 401", r.status === 401);
r = await guest("/api/campaigns/by-slug/help-maya-nursing-degree/contribute",
  { method: "POST", body: JSON.stringify({ amount: 10 }) });
check("guest contribute -> 401", r.status === 401);

// --- Auth ---
r = await creator("/api/auth/signup", { method: "POST",
  body: JSON.stringify({ name: "Week2 Creator", email, password: "hopevia-test-123" }) });
check("signup -> 201 role user", r.status === 201 && r.body.profile?.role === "user", JSON.stringify(r.body));
r = await client()("/api/auth/signup", { method: "POST",
  body: JSON.stringify({ name: "Copy", email, password: "hopevia-test-123" }) });
check("duplicate signup -> 409", r.status === 409);
r = await client()("/api/auth/login", { method: "POST",
  body: JSON.stringify({ email, password: "wrong-password" }) });
check("wrong password -> 401", r.status === 401);
r = await client()("/api/auth/login", { method: "POST",
  body: JSON.stringify({ email: "deactivated@hopevia.demo", password: "demo1234" }) });
check("deactivated account login -> 403", r.status === 403, `got ${r.status} ${JSON.stringify(r.body)}`);
r = await creator("/api/me");
check("signed-in /api/me returns profile", r.body.profile?.email === email);

// --- Validation + draft ---
r = await creator("/api/campaigns", { method: "POST",
  body: JSON.stringify({ ...campaignBody({ goalAmount: 0 }), action: "draft" }) });
check("goal 0 draft -> 400", r.status === 400);
r = await creator("/api/campaigns", { method: "POST",
  body: JSON.stringify({ ...campaignBody({ title: "Hi", story: "short", categorySlug: "nope" }), action: "draft" }) });
check("bad title/story/category -> 400", r.status === 400);
r = await creator("/api/campaigns", { method: "POST",
  body: JSON.stringify({ ...campaignBody({ endDate: future(-2) }), action: "draft" }) });
check("draft with past end date saves", r.status === 201 && r.body.campaign.status === "draft");
const camp = r.body.campaign;
r = await creator(`/api/campaigns/${camp.id}`, { method: "PATCH",
  body: JSON.stringify({ action: "submit" }) });
check("submit with past end date -> 400 future-date rule", r.status === 400 && /future/.test(r.body.error));
r = await creator(`/api/campaigns/${camp.id}`, { method: "PATCH",
  body: JSON.stringify({ ...campaignBody(), action: "save" }) });
check("owner edits draft -> 200", r.status === 200 && r.body.campaign.status === "draft");

// --- Non-owner guards ---
r = await other("/api/auth/login", { method: "POST",
  body: JSON.stringify({ email: "other@hopevia.demo", password: "demo1234" }) });
check("other demo user login", r.status === 200);
r = await other(`/api/campaigns/${camp.id}`);
check("non-owner open edit -> 404 (Loop194, no existence oracle)", r.status === 404);
r = await other(`/api/campaigns/${camp.id}`, { method: "PATCH",
  body: JSON.stringify({ ...campaignBody({ title: "Hijacked title here" }), action: "save" }) });
check("non-owner edit -> 404 (Loop194)", r.status === 404);
r = await other(`/api/campaigns/${camp.id}`, { method: "DELETE" });
check("non-owner delete -> 404 (Loop194)", r.status === 404);
r = await other("/api/admin/overview");
check("non-admin admin overview -> 403", r.status === 403);

// --- Submit -> admin reject ---
r = await creator(`/api/campaigns/${camp.id}`, { method: "PATCH",
  body: JSON.stringify({ action: "submit" }) });
check("submit -> pending", r.status === 200 && r.body.campaign.status === "pending");
r = await other(`/api/admin/campaigns/${camp.id}`, { method: "POST",
  body: JSON.stringify({ action: "approve" }) });
check("non-admin approve -> 403", r.status === 403);
r = await admin("/api/auth/login", { method: "POST",
  body: JSON.stringify({ email: "admin@hopevia.demo", password: "admin1234" }) });
check("admin login role admin", r.status === 200 && r.body.profile?.role === "admin");
r = await admin("/api/notifications");
check("admin notified of submission", r.body.items.some((n) => n.type === "campaign_submitted"));
r = await admin("/api/admin/overview");
check("admin queue contains submitted + seeded pending",
  r.body.pending.some((c) => c.id === camp.id) &&
  r.body.pending.some((c) => c.slug === "mobile-clinic-remote-villages"));
r = await admin(`/api/admin/campaigns/${camp.id}`, { method: "POST",
  body: JSON.stringify({ action: "reject", reason: "" }) });
check("reject without reason -> 400", r.status === 400);
r = await admin(`/api/admin/campaigns/${camp.id}`, { method: "POST",
  body: JSON.stringify({ action: "reject", reason: "Add a cost breakdown please." }) });
check("admin reject with reason -> rejected",
  r.status === 200 && r.body.campaign.status === "rejected" &&
  r.body.campaign.rejectionReason.includes("cost breakdown"));
r = await creator("/api/notifications");
check("creator notified of rejection (unread)",
  r.body.unread >= 1 && r.body.items.some((n) => n.type === "campaign_rejected"));
r = await creator("/api/campaigns/mine");
const mine1 = r.body.items.find((c) => c.id === camp.id);
check("my campaigns shows rejected + reason + history",
  mine1?.status === "rejected" && mine1.rejectionReason.includes("cost breakdown") &&
  mine1.history.some((h) => h.newStatus === "rejected") &&
  mine1.history.some((h) => h.newStatus === "pending"));

// --- Edit + resubmit -> approve -> live lock ---
r = await creator(`/api/campaigns/${camp.id}`, { method: "PATCH",
  body: JSON.stringify({ ...campaignBody({
    story: story + " Cost breakdown: 40 kits at $5 each = $200 total." }),
    action: "submit" }) });
check("edit + resubmit -> pending, reason cleared",
  r.status === 200 && r.body.campaign.status === "pending" && !r.body.campaign.rejectionReason);
r = await admin(`/api/admin/campaigns/${camp.id}`, { method: "POST",
  body: JSON.stringify({ action: "approve" }) });
check("admin approve -> live", r.status === 200 && r.body.campaign.status === "live");
const slug = r.body.campaign.slug;
r = await creator("/api/notifications");
check("creator notified of approval", r.body.items.some((n) => n.type === "campaign_approved"));
r = await guest("/discover?q=Week2%20test");
check("approved campaign appears on Discover", r.text.includes("Week2 test campaign"));
r = await guest(`/campaigns/${slug}`);
check("live campaign detail page 200", r.status === 200);
r = await creator(`/api/campaigns/${camp.id}`, { method: "PATCH",
  body: JSON.stringify({ ...campaignBody({ goalAmount: 999 }), action: "save" }) });
check("live goal change -> 400 locked", r.status === 400 && /locked/.test(r.body.error));
r = await creator(`/api/campaigns/${camp.id}`, { method: "PATCH",
  body: JSON.stringify({ ...campaignBody({ endDate: future(60) }), action: "save" }) });
check("live end-date change -> 400 locked", r.status === 400);
r = await creator(`/api/campaigns/${camp.id}`, { method: "PATCH",
  body: JSON.stringify({ ...campaignBody({
    story: story + " Cost breakdown: 40 kits at $5 each. Updated story text." }),
    action: "save" }) });
check("live story edit (goal/end unchanged) -> 200", r.status === 200);

// --- Contribute -> funded -> archive stops contributions ---
r = await other(`/api/campaigns/by-slug/${slug}/contribute`, { method: "POST",
  body: JSON.stringify({ amount: 150, supporterName: "Lena F.", isAnonymous: false }) });
check("contribute $150 -> raised 150 live", r.status === 200 && r.body.raised === 150 && r.body.status === "live", JSON.stringify(r.body));
r = await creator("/api/notifications");
check("creator notified of contribution", r.body.items.some((n) => n.type === "contribution_received"));
r = await other(`/api/campaigns/by-slug/${slug}/contribute`, { method: "POST",
  body: JSON.stringify({ amount: 60, supporterName: "", isAnonymous: true }) });
check("contribute past goal -> funded, raised 210", r.body.raised === 210 && r.body.status === "funded");
r = await other(`/api/campaigns/by-slug/${slug}/contribute`, { method: "POST",
  body: JSON.stringify({ amount: 10 }) });
check("funded campaign still accepts contributions", r.status === 200 && r.body.raised === 220);
r = await creator("/api/notifications");
check("creator notified goal reached", r.body.items.some((n) => n.type === "goal_reached"));
r = await creator(`/api/campaigns/${camp.id}`, { method: "PATCH",
  body: JSON.stringify({ action: "archive" }) });
check("owner archive -> archived", r.status === 200 && r.body.campaign.status === "archived");
r = await other(`/api/campaigns/by-slug/${slug}/contribute`, { method: "POST",
  body: JSON.stringify({ amount: 10 }) });
check("archived campaign stops contributions -> 400", r.status === 400 && /archived/.test(r.body.error));
r = await guest(`/campaigns/${slug}`);
check("archived campaign detail -> 404", r.status === 404);
r = await creator(`/api/campaigns/${camp.id}`, { method: "DELETE" });
check("delete non-draft -> 400", r.status === 400);

// --- Delete draft, notifications read, logout/login, seeded demo user ---
r = await creator("/api/campaigns", { method: "POST",
  body: JSON.stringify({ ...campaignBody({ title: "Draft to delete soon" }), action: "draft" }) });
const draft2 = r.body.campaign;
r = await creator(`/api/campaigns/${draft2.id}`, { method: "DELETE" });
check("delete draft -> 200 hard delete", r.status === 200);
r = await creator("/api/campaigns/mine");
check("deleted draft gone from my campaigns", !r.body.items.some((c) => c.id === draft2.id));
r = await creator("/api/notifications", { method: "POST", body: JSON.stringify({}) });
check("mark all notifications read -> unread 0", r.body.unread === 0);
r = await creator("/api/me");
check("badge unread count 0 after mark-read", r.body.unread === 0);
r = await creator("/api/auth/logout", { method: "POST" });
check("logout -> 200", r.status === 200);
r = await creator("/api/me");
check("after logout /api/me has no profile", r.body.profile === null);
r = await creator("/api/auth/login", { method: "POST",
  body: JSON.stringify({ email, password: "hopevia-test-123" }) });
check("login again works", r.status === 200 && r.body.profile?.email === email);

const demoUser = client();
r = await demoUser("/api/auth/login", { method: "POST",
  body: JSON.stringify({ email: "user@hopevia.demo", password: "demo1234" }) });
check("seeded demo user login", r.status === 200);
r = await demoUser("/api/campaigns/mine");
const statuses = new Set(r.body.items.map((c) => c.status));
check("seeded demo user has draft + rejected + live campaigns",
  statuses.has("draft") && statuses.has("rejected") && statuses.has("live"),
  [...statuses].join(","));

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
