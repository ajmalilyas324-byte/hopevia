import { NextResponse } from "next/server";
import { handle, readJson, readToken } from "@/lib/server/http";
import {
  deleteDraft, getCampaignForEdit, getMode, requireActor, updateCampaignAction,
} from "@/lib/server/service";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const token = readToken(req);
    const actor = await requireActor(token);
    const { id } = await params;
    return NextResponse.json({
      campaign: await getCampaignForEdit(token!, actor, id), mode: getMode(),
    });
  });
}
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(req, async () => {
    const token = readToken(req);
    const actor = await requireActor(token);
    const { id } = await params;
    const body = await readJson(req);
    // Loop 195 (same class): a present-but-wrong-type action must not
    // silently default to "save" and edit the campaign.
    if (body.action !== undefined && typeof body.action !== "string")
      return NextResponse.json({ error: "Unknown action." }, { status: 400 });
    const campaign = await updateCampaignAction(
      token!, actor, id, body, typeof body.action === "string" ? body.action : "save");
    return NextResponse.json({ campaign, mode: getMode() });
  });
}
export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(req, async () => {
    const token = readToken(req);
    const actor = await requireActor(token);
    const { id } = await params;
    const expected = new URL(req.url).searchParams.get("expectedUpdatedAt");
    await deleteDraft(token!, actor, id, expected ?? undefined);
    return NextResponse.json({ message: "Draft deleted.", mode: getMode() });
  });
}
