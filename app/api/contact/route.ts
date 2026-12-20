import { NextResponse } from "next/server";
import { clientIp, handle, readJson, readToken } from "@/lib/server/http";
import {
  ApiError, contactAdmin, getActor, getMode,
} from "@/lib/server/service";

// Loop 162: public contact form. Signed-in senders are identified
// from their profile; guests (including deactivated users, who
// cannot sign in) give a name + reply email. A deactivated session
// reads as guest here so the form still works for them.
export async function POST(req: Request) {
  return handle(req, async () => {
    const token = readToken(req);
    let actor = null;
    try {
      actor = await getActor(token);
    } catch (e) {
      if (!(e instanceof ApiError && e.status === 403)) throw e;
    }
    const body = await readJson(req);
    const result = await contactAdmin(
      actor ? token : null, actor, body, clientIp(req));
    return NextResponse.json({ ...result, mode: getMode() });
  });
}
