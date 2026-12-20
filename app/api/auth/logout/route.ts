import { handle, jsonClearSession, readToken } from "@/lib/server/http";
import { getMode, logout } from "@/lib/server/service";

export async function POST(req: Request) {
  return handle(req, async () => {
    await logout(readToken(req));
    return jsonClearSession({ message: "Signed out.", mode: getMode() });
  });
}
