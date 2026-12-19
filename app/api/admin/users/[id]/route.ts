import { NextResponse } from "next/server";
import { handle, readJson, readToken } from "@/lib/server/http";
import { adminUserAction, getMode, requireActor } from "@/lib/server/service";

export async function POST(
  req: Request, { params }: { params: Promise<{ id: string }> },
) {
  return handle(async () => {
    const token = readToken(req);
    const actor = await requireActor(token);
    const { id } = await params;
    const body = await readJson(req);
    const result = await adminUserAction(
      token!, actor, id,
      typeof body.action === "string" ? body.action : "");
    return NextResponse.json({ ...result, mode: getMode() });
  });
}
