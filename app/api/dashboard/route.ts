import { NextResponse } from "next/server";
import { handle, readToken } from "@/lib/server/http";
import { creatorDashboard, getMode, requireActor } from "@/lib/server/service";

export async function GET(req: Request) {
  return handle(async () => {
    const token = readToken(req);
    const actor = await requireActor(token);
    return NextResponse.json({
      ...(await creatorDashboard(token!, actor)), mode: getMode(),
    });
  });
}
