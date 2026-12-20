import { NextResponse } from "next/server";
import { handle, readToken } from "@/lib/server/http";
import { adminOverview, getMode, requireActor } from "@/lib/server/service";

export async function GET(req: Request) {
  return handle(async () => {
    const token = readToken(req);
    const actor = await requireActor(token);
    // Loop 167: review-queue search + pagination.
    const params = new URL(req.url).searchParams;
    const num = (name: string) => {
      const v = Number(params.get(name));
      return Number.isFinite(v) && v > 0 ? v : undefined;
    };
    return NextResponse.json({
      ...(await adminOverview(token!, actor, {
        q: params.get("q") ?? undefined,
        page: num("page"), pageSize: num("pageSize"),
      })),
      mode: getMode(),
    });
  });
}
