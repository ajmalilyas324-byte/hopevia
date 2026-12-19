import { NextResponse } from "next/server";
import { handle, readToken } from "@/lib/server/http";
import { getMode, listMyContributions, requireActor } from "@/lib/server/service";

export async function GET(req: Request) {
  return handle(async () => {
    const token = readToken(req);
    const actor = await requireActor(token);
    const params = new URL(req.url).searchParams;
    const result = await listMyContributions(token!, actor, {
      status: params.get("status") ?? undefined,
      page: Number(params.get("page") ?? 1) || 1,
      pageSize: Number(params.get("pageSize") ?? 10) || 10,
    });
    return NextResponse.json({ ...result, mode: getMode() });
  });
}
