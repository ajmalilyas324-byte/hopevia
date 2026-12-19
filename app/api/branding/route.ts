import { NextResponse } from "next/server";
import { getBranding } from "@/lib/server/branding";
import { handle } from "@/lib/server/http";
import { getMode } from "@/lib/server/service";

/** Public: current site branding (defaults until an admin changes it). */
export async function GET() {
  return handle(async () =>
    NextResponse.json({ branding: await getBranding(), mode: getMode() }));
}
