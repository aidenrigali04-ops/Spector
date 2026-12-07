import { NextResponse, type NextRequest } from "next/server";
import { supabaseAuthOn } from "@/lib/supabase-auth";

/**
 * Where old emailed sign-in links pointed. Retired (review I1, 2026-12-07): the sign-in email carries a code only,
 * because a firm's link scanner (Safe Links, Mimecast, Proofpoint) fetches every link on delivery and would use up the
 * one-time code before the person read it, and a link could sign someone in to another person's account. A GET here
 * checks nothing and uses nothing: it only sends the person to /sign-in, which says how to sign in now. Not found
 * without real sign-in.
 */
export function GET(request: NextRequest) {
  if (!supabaseAuthOn(process.env)) return new NextResponse("Not found", { status: 404 });
  return NextResponse.redirect(new URL("/sign-in?link=retired", request.url));
}
