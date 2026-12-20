import { NextResponse } from "next/server";
import { handle, readJson, readToken } from "@/lib/server/http";
import { getMode, reportCampaign, requireActor } from "@/lib/server/service";

// Loop 162: signed-in users flag a campaign for admin review
// (guest -> 401, duplicate -> 409, own campaign -> 400).
export async function POST(
  req: Request, { params }: { params: Promise<{ slug: string }> },
) {
  return handle(req, async () => {
    const token = readToken(req);
    const actor = await requireActor(token);
    const { slug } = await params;
    const body = await readJson(req);
    const result = await reportCampaign(token!, actor, slug, body);
    return NextResponse.json(
      { message: result.message, mode: getMode() }, { status: 201 });
  });
}
