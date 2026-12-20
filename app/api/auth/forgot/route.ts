import { NextResponse } from "next/server";
import { authRedirect, clientIp, handle, readJson } from "@/lib/server/http";
import { getMode, requestPasswordReset } from "@/lib/server/service";

/** Loop 160: forgot-password. Always the same generic answer. */
export async function POST(req: Request) {
  return handle(req, async () => {
    const result = await requestPasswordReset(
      await readJson(req), clientIp(req), authRedirect(req, "/reset-password"));
    return NextResponse.json({ ...result, mode: getMode() });
  });
}
