import { NextResponse } from "next/server";
import { handle, readToken } from "@/lib/server/http";
import { adminReports, getMode, requireActor } from "@/lib/server/service";

export async function GET(req: Request) {
  return handle(async () => {
    const token = readToken(req);
    const actor = await requireActor(token);
    return NextResponse.json({
      ...(await adminReports(token!, actor)), mode: getMode(),
    });
  });
}
