import { NextResponse } from "next/server";
import { handle, readToken } from "@/lib/server/http";
import { adminActivity, getMode, requireActor } from "@/lib/server/service";

/** Loop 166: admin audit trail (admin-only; service enforces 403). */
export async function GET(req: Request) {
  return handle(async () => {
    const token = readToken(req);
    const actor = await requireActor(token);
    const sp = new URL(req.url).searchParams;
    const limit = Number(sp.get("limit"));
    const offset = Number(sp.get("offset"));
    const result = await adminActivity(
      token!, actor, Number.isFinite(limit) && limit > 0 ? limit : 100,
      Number.isFinite(offset) && offset > 0 ? offset : 0,
      sp.get("action") ?? "", sp.get("q") ?? "");
    return NextResponse.json({ ...result, mode: getMode() });
  });
}
