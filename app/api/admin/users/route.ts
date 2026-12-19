import { NextResponse } from "next/server";
import { handle, readToken } from "@/lib/server/http";
import { adminUsers, getMode, requireActor } from "@/lib/server/service";

export async function GET(req: Request) {
  return handle(async () => {
    const token = readToken(req);
    const actor = await requireActor(token);
    const params = new URL(req.url).searchParams;
    const result = await adminUsers(token!, actor, {
      search: params.get("search") ?? undefined,
      role: params.get("role") ?? undefined,
      status: params.get("status") ?? undefined,
    });
    return NextResponse.json({ ...result, mode: getMode() });
  });
}
