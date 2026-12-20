import { NextResponse } from "next/server";
import { handle, readJson, readToken } from "@/lib/server/http";
import { changeEmail, getMode, requireActor } from "@/lib/server/service";

/** Settings: change account email (current password required). Loop 160. */
export async function POST(req: Request) {
  return handle(req, async () => {
    const token = readToken(req);
    const actor = await requireActor(token);
    const result = await changeEmail(token!, actor, await readJson(req));
    return NextResponse.json({ ...result, mode: getMode() });
  });
}
