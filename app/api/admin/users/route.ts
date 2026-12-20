import { NextResponse } from "next/server";
import { handle, readToken } from "@/lib/server/http";
import { adminUsers, getMode, requireActor } from "@/lib/server/service";

export async function GET(req: Request) {
  return handle(async () => {
    const token = readToken(req);
    const actor = await requireActor(token);
    const params = new URL(req.url).searchParams;
    // Loop 187: pagination params (fractional values are floored
    // in the service, same as the admin review queue).
    const num = (name: string) => {
      const v = Number(params.get(name));
      return Number.isFinite(v) && v > 0 ? v : undefined;
    };
    const result = await adminUsers(token!, actor, {
      search: params.get("search") ?? undefined,
      role: params.get("role") ?? undefined,
      status: params.get("status") ?? undefined,
      page: num("page"), pageSize: num("pageSize"),
    });
    return NextResponse.json({ ...result, mode: getMode() });
  });
}
