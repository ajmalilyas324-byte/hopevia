import { NextResponse } from "next/server";
import { handle, readJson, readToken } from "@/lib/server/http";
import { createCampaign, getMode, requireActor } from "@/lib/server/service";

export async function POST(req: Request) {
  return handle(req, async () => {
    const token = readToken(req);
    const actor = await requireActor(token);
    const body = await readJson(req);
    // Strict action (Loop 87): bogus action is a 400, not a silent draft.
    if (body.action !== undefined && body.action !== "draft" &&
        body.action !== "submit")
      return NextResponse.json(
        { error: "Action must be 'draft' or 'submit'." }, { status: 400 });
    const campaign = await createCampaign(
      token!, actor, body, body.action === "submit");
    return NextResponse.json({ campaign, mode: getMode() }, { status: 201 });
  });
}
