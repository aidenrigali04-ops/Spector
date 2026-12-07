import type { NextRequest } from "next/server";
import { endSession } from "@/lib/end-session";

/** Signs out this browser (the shell's menus call it, then load /sign-in). Recorded as the sign-in screen's sign-out is. */
export async function POST(request: NextRequest) {
  // Only our own pages may sign someone out; a form on another site can't.
  const origin = request.headers.get("origin");
  if (origin && origin !== request.nextUrl.origin) return new Response(null, { status: 403 });
  await endSession();
  return new Response(null, { status: 204 });
}
