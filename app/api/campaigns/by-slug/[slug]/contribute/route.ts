import { NextResponse } from "next/server";
import { handle, readJson, readToken } from "@/lib/server/http";
import { ApiError, contribute, getMode, requireActor } from "@/lib/server/service";

export async function POST(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  return handle(req, async () => {
    const token = readToken(req);
    const actor = await requireActor(token);
    const { slug } = await params;
    const body = await readJson(req);
    // Loop 195: wrong-type fields must fail loudly, never silently
    // downgrade — isAnonymous: "true"/1 used to publish the donor's
    // name on the public wall; message/supporterName/idempotencyKey
    // of the wrong type were dropped without telling the sender.
    // null counts as absent for the optional text fields.
    if (body.isAnonymous !== undefined &&
        typeof body.isAnonymous !== "boolean")
      throw new ApiError(400, "isAnonymous must be true or false.");
    for (const field of ["supporterName", "message", "idempotencyKey"] as const) {
      const v = body[field];
      if (v !== undefined && v !== null && typeof v !== "string")
        throw new ApiError(400, `${field} must be text.`);
    }
    const result = await contribute(token!, actor, slug, {
      amount: typeof body.amount === "number" ? body.amount : NaN, // number-only (Loop 80)
      supporterName: typeof body.supporterName === "string" ? body.supporterName : "",
      isAnonymous: body.isAnonymous === true,
      message: typeof body.message === "string" ? body.message : "",
      idempotencyKey: typeof body.idempotencyKey === "string"
        ? body.idempotencyKey : undefined,
    });
    return NextResponse.json({ ...result, mode: getMode() });
  });
}
