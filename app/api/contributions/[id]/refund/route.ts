import { NextResponse } from "next/server";
import { handle, readToken } from "@/lib/server/http";
import { getMode, refundContribution, requireActor } from "@/lib/server/service";

// Loop 163: demo refund by the contribution owner or an admin
// (guest -> 401, non-owner -> 403, already refunded -> 409).
export async function POST(
  req: Request, { params }: { params: Promise<{ id: string }> },
) {
  return handle(req, async () => {
    const token = readToken(req);
    const actor = await requireActor(token);
    const { id } = await params;
    const result = await refundContribution(token!, actor, id);
    return NextResponse.json({ ...result, mode: getMode() });
  });
}
