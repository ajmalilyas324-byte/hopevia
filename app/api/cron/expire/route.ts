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
  const secret = process.env.CRON_SECRET ?? "";
  if (!secret) return false;
  const header = req.headers.get("authorization") ?? "";
  const presented = header.toLowerCase().startsWith("bearer ")
    ? header.slice(7).trim() : "";
  const a = Buffer.from(presented);
  const b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function GET(req: Request) {
  return handle(async () => {
    if (!authorized(req))
      return NextResponse.json(
        { error: "Unauthorized.", mode: getMode() }, { status: 401 });
    const result = await runExpiryJob();
    return NextResponse.json({ ok: true, ...result });
  });
}
