import { NextResponse } from "next/server";
import { handle, readJson, readToken } from "@/lib/server/http";
import { adminUserAction, ApiError, getMode, requireActor } from "@/lib/server/service";

export async function POST(
  req: Request, { params }: { params: Promise<{ id: string }> },
) {
  return handle(req, async () => {
    const token = readToken(req);
    const actor = await requireActor(token);
    const { id } = await params;
    const body = await readJson(req);
    // Loop 195 (same class): a wrong-type reason must not be
    // silently dropped from the audit/rejection record.
    if (body.reason !== undefined && body.reason !== null &&
        typeof body.reason !== "string")
      throw new ApiError(400, "reason must be text.");
    const result = await adminUserAction(
      token!, actor, id,
      typeof body.action === "string" ? body.action : "",
      // Loop 170: verify requires a reason (audit log).
      typeof body.reason === "string" ? body.reason : "");
    return NextResponse.json({ ...result, mode: getMode() });
  });
}
