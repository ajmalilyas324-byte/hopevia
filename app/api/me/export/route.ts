import { NextResponse } from "next/server";
import { handle, readToken } from "@/lib/server/http";
import { exportMyData, requireActor } from "@/lib/server/service";

/** Loop 161: download your own data (profile/campaigns/contributions/
 * notifications) as a JSON file. Signed-in only; own rows only. */
export async function GET(req: Request) {
  return handle(async () => {
    const token = readToken(req);
    const actor = await requireActor(token);
    const data = await exportMyData(token!, actor);
    return new NextResponse(JSON.stringify(data, null, 2), {
      headers: {
        "Content-Type": "application/json",
        "Content-Disposition":
          'attachment; filename="hopevia-my-data.json"',
      },
    });
  });
}
