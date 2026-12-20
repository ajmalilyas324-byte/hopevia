import { NextResponse } from "next/server";
import { handle, readToken } from "@/lib/server/http";
import {
  adminCampaignReports, getMode, requireActor,
} from "@/lib/server/service";

// Loop 162/163: admin moderation queue (campaign reports + recent
// completed contributions for admin refunds). Admin only -> 403.
export async function GET(req: Request) {
  return handle(async () => {
    const token = readToken(req);
    const actor = await requireActor(token);
    return NextResponse.json({
      ...(await adminCampaignReports(token!, actor)), mode: getMode(),
    });
  });
}
