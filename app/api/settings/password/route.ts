import { NextResponse } from "next/server";
import { handle, readJson, readToken } from "@/lib/server/http";
import { changePassword, getMode, requireActor } from "@/lib/server/service";

/** Settings: change password (current password required, server-checked). */
export async function POST(req: Request) {
  return handle(req, async () => {
    const token = readToken(req);
    const actor = await requireActor(token);
    const result = await changePassword(token!, actor, await readJson(req));
    return NextResponse.json({ ...result, mode: getMode() });
  });
}
