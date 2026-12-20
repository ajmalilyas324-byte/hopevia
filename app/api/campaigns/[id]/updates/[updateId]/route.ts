import { NextResponse } from "next/server";
import { handle, readJson, readToken } from "@/lib/server/http";
import {
  deleteCampaignUpdate, editCampaignUpdate, getMode, requireActor,
} from "@/lib/server/service";

type Ctx = { params: Promise<{ id: string; updateId: string }> };
export async function PATCH(req: Request, { params }: Ctx) {
  return handle(req, async () => {
    const token = readToken(req);
    const actor = await requireActor(token);
    const { id, updateId } = await params;
    const result = await editCampaignUpdate(
      token!, actor, id, updateId, await readJson(req));
    return NextResponse.json({ ...result, mode: getMode() });
  });
}
export async function DELETE(req: Request, { params }: Ctx) {
  return handle(req, async () => {
    const token = readToken(req);
    const actor = await requireActor(token);
    const { id, updateId } = await params;
    const result = await deleteCampaignUpdate(token!, actor, id, updateId);
    return NextResponse.json({ ...result, mode: getMode() });
  });
}
