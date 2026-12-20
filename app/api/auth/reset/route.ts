import { NextResponse } from "next/server";
import { handle, readJson } from "@/lib/server/http";
import { getMode, resetPassword } from "@/lib/server/service";

/** Loop 160: set a new password from the emailed recovery token. */
export async function POST(req: Request) {
  return handle(req, async () => {
    const result = await resetPassword(await readJson(req));
    return NextResponse.json({ ...result, mode: getMode() });
  });
}
