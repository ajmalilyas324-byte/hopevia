import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { handle } from "@/lib/server/http";
import { getMode, runExpiryJob } from "@/lib/server/service";

/**
 * Daily campaign expiry, called by Vercel Cron (vercel.json).
 * Secured with CRON_SECRET: Vercel sends it as
 * "Authorization: Bearer <CRON_SECRET>". Fail-closed — with no
 * CRON_SECRET configured, or a wrong/missing header, always 401.
 * Lazy expiry still applies on every read either way.
 */
function authorized(req: Request): boolean {
  // Loop 199: trim the configured secret too — a stray space pasted
  // into the Vercel env var would otherwise make every cron call 401
  // forever (header trailing spaces never survive the trip).
  const secret = (process.env.CRON_SECRET ?? "").trim();
  if (!secret) return false;
  const header = req.headers.get("authorization") ?? "";
  const presented = header.toLowerCase().startsWith("bearer ")
    ? header.slice(7).trim() : "";
  const a = Buffer.from(presented);
  const b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

// Loop 199 Note 1: brute-force throttle on wrong secrets, per IP
// (in-memory per instance, same approach as the login throttle).
// Vercel Cron comes from its own addresses, so a guessing flood from
// elsewhere cannot lock the real job out. Success clears the bucket.
const cronFailures: Map<string, number[]> =
  (globalThis as unknown as {
  __hopeviaCronFailures?: Map<string, number[]>;
  }).__hopeviaCronFailures ??= new Map<string, number[]>();
const CRON_MAX_FAILURES = 20;
const CRON_WINDOW_MS = 15 * 60_000;

export async function GET(req: Request) {
  return handle(req, async () => {
    const ip = (req.headers.get("x-forwarded-for") ?? "")
      .split(",")[0].trim() || "unknown";
    const cutoff = Date.now() - CRON_WINDOW_MS;
    const hits = (cronFailures.get(ip) ?? []).filter((t) => t > cutoff);
    if (!authorized(req)) {
      hits.push(Date.now());
      cronFailures.set(ip, hits);
      if (hits.length > CRON_MAX_FAILURES)
        return NextResponse.json(
          { error: "Too many failed attempts. Please wait and try again.",
            mode: getMode() }, { status: 429 });
      return NextResponse.json(
        { error: "Unauthorized.", mode: getMode() }, { status: 401 });
    }
    cronFailures.delete(ip);
    const result = await runExpiryJob();
    return NextResponse.json({ ok: true, ...result });
  });
}
