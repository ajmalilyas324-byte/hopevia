import { NextResponse } from "next/server";

// Loop 115 Note 1: unknown /api/* routes return a JSON 404, not the
// branded HTML not-found page. Specific API routes take precedence;
// this catch-all only matches paths nothing else handles.
function notFound() {
  return NextResponse.json({ error: "Not found" },
    { status: 404, headers: { "Cache-Control": "private, no-store" } });
}

export const GET = notFound;
export const POST = notFound;
export const PUT = notFound;
export const PATCH = notFound;
export const DELETE = notFound;
