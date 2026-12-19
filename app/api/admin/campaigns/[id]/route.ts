import { NextResponse } from "next/server";
import { handle, readJson, readToken } from "@/lib/server/http";
import { adminCampaignAction, getMode, requireActor } from "@/lib/server/service";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const token = readToken(req);
    const actor = await requireActor(token);
    const { id } = await params;
    const body = await readJson(req);
    const campaign = await adminCampaignAction(
      token!, actor, id,
      typeof body.action === "string" ? body.action : "",
      typeof body.reason === "string" ? body.reason : "");
    return NextResponse.json({ campaign, mode: getMode() });
  });
}
