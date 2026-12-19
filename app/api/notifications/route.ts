import { NextResponse } from "next/server";
import { handle, readJson, readToken } from "@/lib/server/http";
import {
  getMode, listNotifications, markNotificationsRead, requireActor,
} from "@/lib/server/service";

export async function GET(req: Request) {
  return handle(async () => {
    const token = readToken(req);
    const actor = await requireActor(token);
    const params = new URL(req.url).searchParams;
    const limit = Number(params.get("limit"));
    const offset = Number(params.get("offset"));
    return NextResponse.json({
      ...(await listNotifications(token!, actor, {
        limit: Number.isFinite(limit) && limit > 0 ? limit : undefined,
        offset: Number.isFinite(offset) && offset > 0 ? offset : undefined,
      })),
      mode: getMode(),
    });
  });
}
export async function POST(req: Request) {
  return handle(async () => {
    const token = readToken(req);
    const actor = await requireActor(token);
    const body = await readJson(req);
    const result = await markNotificationsRead(
      token!, actor, typeof body.id === "string" ? body.id : undefined);
    return NextResponse.json({ ...result, mode: getMode() });
  });
}
