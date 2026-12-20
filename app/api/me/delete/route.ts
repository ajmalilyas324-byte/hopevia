import { handle, jsonClearSession, readJson, readToken } from "@/lib/server/http";
import { deleteMyAccount, getMode, requireActor } from "@/lib/server/service";

/** Loop 161: delete (anonymise) your own account. Current password +
 * typed DELETE required; the session cookie is cleared on success. */
export async function POST(req: Request) {
  return handle(req, async () => {
    const token = readToken(req);
    const actor = await requireActor(token);
    const result = await deleteMyAccount(token!, actor, await readJson(req));
    return jsonClearSession({ ...result, mode: getMode() });
  });
}
