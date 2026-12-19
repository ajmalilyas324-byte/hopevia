import { NextResponse } from "next/server";
import { handle, readToken } from "@/lib/server/http";
import { getActor, getMode, unreadCount } from "@/lib/server/service";

export async function GET(req: Request) {
  return handle(async () => {
    const token = readToken(req);
    const profile = await getActor(token);
    const unread = profile && token ? await unreadCount(token, profile) : 0;
    return NextResponse.json({ profile, unread, mode: getMode() });
  });
}
