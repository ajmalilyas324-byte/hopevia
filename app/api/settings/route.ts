import { NextResponse } from "next/server";
import { handle, readJson, readToken } from "@/lib/server/http";
import { getMode, requireActor, updateProfileName } from "@/lib/server/service";

/** Settings: update your own display name (role/verified stay admin-only). */
export async function PATCH(req: Request) {
  return handle(req, async () => {
    const token = readToken(req);
    const actor = await requireActor(token);
    const result = await updateProfileName(token!, actor, await readJson(req));
    return NextResponse.json({ ...result, mode: getMode() });
  });
}
