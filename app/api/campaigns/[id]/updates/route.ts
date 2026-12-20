import { NextResponse } from "next/server";
import { handle, readJson, readToken } from "@/lib/server/http";
import {
  createCampaignUpdate, getActor, getMode, listCampaignUpdates, requireActor,
} from "@/lib/server/service";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const token = readToken(req);
    const actor = await getActor(token);
    const { id } = await params;
    const offset = Number(new URL(req.url).searchParams.get("offset") ?? 0);
    return NextResponse.json({
      ...(await listCampaignUpdates(token, actor, id, offset)),
      mode: getMode(),
    });
  });
}
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(req, async () => {
    const token = readToken(req);
    const actor = await requireActor(token);
    const { id } = await params;
    const result = await createCampaignUpdate(token!, actor, id, await readJson(req));
    return NextResponse.json({ ...result, mode: getMode() }, { status: 201 });
  });
}
