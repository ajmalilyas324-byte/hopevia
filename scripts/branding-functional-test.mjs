/**
 * Admin Branding functional test.
 * Start a FRESH production server in demo mode first:
 *   npm run build
 *   DEMO_MODE=true npm run start -- -p 3217
 *   BASE_URL=http://localhost:3217 node scripts/branding-functional-test.mjs
 * Exits non-zero if any check fails. Restores default branding at the
 * end so other suites can run against the same server afterwards.
 */
const BASE = process.env.BASE_URL ?? "http://localhost:3217";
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
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const post = (c, body) => c("/api/admin/branding", {
  method: "POST", body: JSON.stringify(body) });
const DEFAULTS = {
  siteName: "Hopevia", tagline: "Small help. Big change.",
  logoUrl: null, primaryColor: "#009688",
};

const anon = client();
let r = await anon("/api/branding");
check("GET /api/branding defaults", r.status === 200 &&
  r.body.branding.siteName === "Hopevia" &&
  r.body.branding.tagline === "Small help. Big change." &&
  r.body.branding.logoUrl === null &&
  r.body.branding.primaryColor === "#009688",
  `status=${r.status} body=${JSON.stringify(r.body)}`);

r = await post(anon, DEFAULTS);
check("unauthenticated POST -> 401", r.status === 401, `status=${r.status}`);

const user = client();
r = await user("/api/auth/login", { method: "POST",
  body: JSON.stringify({ email: "user@hopevia.demo", password: "demo1234" }) });
check("demo user login 200", r.status === 200, `status=${r.status}`);
r = await post(user, { ...DEFAULTS, siteName: "Hacked Name" });
check("non-admin POST -> 403", r.status === 403, `status=${r.status}`);
r = await anon("/api/branding");
check("branding unchanged after non-admin attempt",
  r.body.branding.siteName === "Hopevia", JSON.stringify(r.body.branding));

const admin = client();
r = await admin("/api/auth/login", { method: "POST",
  body: JSON.stringify({ email: "admin@hopevia.demo", password: "admin1234" }) });
check("admin login 200", r.status === 200, `status=${r.status}`);

for (const [label, patch] of [
  ["empty site name", { siteName: "  " }],
  ["site name 41 chars", { siteName: "x".repeat(41) }],
  ["tagline 81 chars", { tagline: "x".repeat(81) }],
  ["colour not hex", { primaryColor: "teal" }],
  ["colour short hex", { primaryColor: "#098" }],
  ["logo http URL", { logoUrl: "http://example.com/logo.png" }],
  ["logo javascript URL", { logoUrl: "javascript:alert(1)" }],
  ["logo data text", { logoUrl: "data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==" }],
  ["logo URL too long", { logoUrl: `https://example.com/${"a".repeat(500)}.png` }],
  ["logo SVG with script", {
    logoUrl: "data:image/svg+xml;base64," +
      Buffer.from('<svg onload="alert(1)"></svg>').toString("base64") }],
  ["logo SVG entity-encoded handler", {
    logoUrl: "data:image/svg+xml;base64," +
      Buffer.from('<svg &#111;nload="alert(1)"></svg>').toString("base64") }],
  ["logo SVG slash handler", {
    logoUrl: "data:image/svg+xml;base64," +
      Buffer.from('<svg/onload="alert(1)"></svg>').toString("base64") }],
  ["logo SVG foreignObject", {
    logoUrl: "data:image/svg+xml;base64," +
      Buffer.from("<svg><foreignObject><body/></foreignObject></svg>").toString("base64") }],
  ["logo SVG external image", {
    logoUrl: "data:image/svg+xml;base64," +
      Buffer.from('<svg><image href="https://example.com/x.png"/></svg>').toString("base64") }],
  ["logo SVG style import", {
    logoUrl: "data:image/svg+xml;base64," +
      Buffer.from("<svg><style>@import 'https://example.com/x.css';</style></svg>").toString("base64") }],
  ["logo SVG doctype entity", {
    logoUrl: "data:image/svg+xml;base64," +
      Buffer.from('<!DOCTYPE svg [<!ENTITY x "y">]><svg/>').toString("base64") }],
  ["logo URL with credentials", { logoUrl: "https://user:pass@example.com/logo.png" }],
  ["logo URL with space", { logoUrl: "https://example.com/my logo.png" }],
  ["colour too light for white text", { primaryColor: "#ffffff" }],
]) {
  r = await post(admin, { ...DEFAULTS, ...patch });
  check(`admin POST invalid (${label}) -> 400`, r.status === 400,
    `status=${r.status} body=${JSON.stringify(r.body)}`);
}

r = await post(admin, {
  siteName: "NoorFund", tagline: "Help together.",
  logoUrl: "https://example.com/logo.png", primaryColor: "#7C3AED",
});
check("admin POST update OK", r.status === 200 &&
  r.body.branding.siteName === "NoorFund" &&
  r.body.branding.primaryColor === "#7c3aed",
  `status=${r.status} body=${JSON.stringify(r.body)}`);
r = await anon("/api/branding");
check("GET reflects update", r.body.branding.siteName === "NoorFund" &&
  r.body.branding.tagline === "Help together." &&
  r.body.branding.logoUrl === "https://example.com/logo.png",
  JSON.stringify(r.body.branding));

// Site-wide application: home HTML carries new name, title and colour
// (ISR copy refreshes on save; allow a few seconds).
let homeOk = false;
for (let i = 0; i < 10 && !homeOk; i++) {
  r = await anon("/");
  homeOk = r.text.includes("NoorFund") &&
    r.text.includes("--color-teal-brand:#7c3aed");
  if (!homeOk) await sleep(1000);
}
check("home HTML shows new name + primary colour variable", homeOk, "");
check("home title uses new name + tagline",
  r.text.includes("NoorFund — Help together."), "");

// Uploaded logo as a small PNG data URL.
const pngDataUrl = "data:image/png;base64," +
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).toString("base64");
r = await post(admin, { ...DEFAULTS, logoUrl: pngDataUrl });
check("admin POST uploaded PNG data URL OK", r.status === 200 &&
  r.body.branding.logoUrl === pngDataUrl, `status=${r.status}`);
r = await anon("/api/branding");
check("GET reflects uploaded logo", r.body.branding.logoUrl === pngDataUrl, "");

// Oversized upload (>200 KB decoded) rejected.
const bigDataUrl = "data:image/png;base64," +
  Buffer.alloc(210 * 1024, 1).toString("base64");
r = await post(admin, { ...DEFAULTS, logoUrl: bigDataUrl });
check("oversized logo upload -> 400", r.status === 400, `status=${r.status}`);

// A plain SVG logo (shapes only) is still accepted.
r = await post(admin, { ...DEFAULTS, logoUrl: "data:image/svg+xml;base64," +
  Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><rect width="10" height="10" fill="#009688"/></svg>').toString("base64") });
check("plain SVG logo OK", r.status === 200, `status=${r.status}`);

// Restore defaults for any suite that runs after this one.
r = await post(admin, DEFAULTS);
check("restore default branding OK", r.status === 200, `status=${r.status}`);
r = await anon("/api/branding");
check("GET back to defaults", r.body.branding.siteName === "Hopevia" &&
  r.body.branding.logoUrl === null, JSON.stringify(r.body.branding));

console.log(`\nBranding functional: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
