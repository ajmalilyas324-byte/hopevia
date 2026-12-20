import { NextResponse } from "next/server";
import { authRedirect, clientIp, handle, readJson } from "@/lib/server/http";
import { getMode, resendConfirmation } from "@/lib/server/service";

/** Loop 160 Note: resend the signup confirmation email (generic answer). */
export async function POST(req: Request) {
  return handle(req, async () => {
    const result = await resendConfirmation(
      await readJson(req), clientIp(req), authRedirect(req, "/login"));
    return NextResponse.json({ ...result, mode: getMode() });
  });
}
