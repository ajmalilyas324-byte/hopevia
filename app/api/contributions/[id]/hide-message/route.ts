import { NextResponse } from "next/server";
import { handle, readToken } from "@/lib/server/http";
import {
  getMode, hideContributionMessage, requireActor,
} from "@/lib/server/service";

// Loop 191: remove a support message from the public wall — admin
// moderation or the supporter themselves (guest -> 401, anyone else
// -> 403, no message -> 409). Amount/totals never change.
export async function POST(
  req: Request, { params }: { params: Promise<{ id: string }> },
) {
  return handle(req, async () => {
    const token = readToken(req);
    const actor = await requireActor(token);
    const { id } = await params;
    const result = await hideContributionMessage(token!, actor, id);
    return NextResponse.json({ ...result, mode: getMode() });
  });
}
