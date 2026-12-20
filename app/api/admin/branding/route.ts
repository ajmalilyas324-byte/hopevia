import { revalidatePath, revalidateTag } from "next/cache";
import { NextResponse } from "next/server";
import { BRANDING_CACHE_TAG, updateBranding } from "@/lib/server/branding";
import { handle, readJson, readToken } from "@/lib/server/http";
import { getMode, requireActor } from "@/lib/server/service";

/** Admin only: save site name / tagline / logo / primary colour. */
export async function POST(req: Request) {
  return handle(req, async () => {
    const actor = await requireActor(readToken(req));
    // Larger body cap: an uploaded logo travels as a data URL
    // (<=200 KB image); branding validation enforces the real limit.
    const branding = await updateBranding(actor, await readJson(req, 400_000));
    revalidateTag(BRANDING_CACHE_TAG);
    // Loop 143: static pages carried the old name on their first hit
    // after a rename (ISR stale-while-revalidate) — refresh them now.
    for (const path of ["/", "/about", "/how-it-works", "/login",
      "/signup", "/discover"]) revalidatePath(path);
    return NextResponse.json({
      branding, mode: getMode(),
      message: "Branding saved. The site now uses the new name, logo and colour.",
    });
  });
}
