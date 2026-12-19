import { NextResponse } from "next/server";
import { handle, readJson, readToken } from "@/lib/server/http";
import { contribute, getMode, requireActor } from "@/lib/server/service";

export async function POST(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  return handle(async () => {
    const token = readToken(req);
    const actor = await requireActor(token);
    const { slug } = await params;
    const body = await readJson(req);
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
