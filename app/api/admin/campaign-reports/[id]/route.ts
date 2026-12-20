import { NextResponse } from "next/server";
import { handle, readJson, readToken } from "@/lib/server/http";
import {
  adminCampaignReportAction, getMode, requireActor,
} from "@/lib/server/service";

// Loop 162: dismiss / resolve a report, or archive the campaign
// (reuses the admin archive path). Admin only -> 403.
export async function POST(
  req: Request, { params }: { params: Promise<{ id: string }> },
) {
  return handle(req, async () => {
    const token = readToken(req);
    const actor = await requireActor(token);
    const { id } = await params;
    const body = await readJson(req);
    const result = await adminCampaignReportAction(
      token!, actor, id,
      typeof body.action === "string" ? body.action : "");
    return NextResponse.json({ ...result, mode: getMode() });
  });
}
