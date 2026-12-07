import type { NextRequest } from "next/server";
import { actorFor, auditForActor } from "@/server/audit";
import { createSupabase } from "@/server/supabase";

/** Signs out this browser, and notes it in the audit log when a full sign-in is ending. */
export async function POST(request: NextRequest) {
  // Only our own pages may sign someone out; a form on another site can't.
  const origin = request.headers.get("origin");
  if (origin && origin !== request.nextUrl.origin) return new Response(null, { status: 403 });

  const supabase = await createSupabase();
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (claims?.aal === "aal2") {
    try {
      const email = typeof claims.email === "string" ? claims.email : null;
      await auditForActor(await actorFor(claims.sub, email), { action: "auth.signed_out", summary: "Signed out" });
    } catch (err) {
      // Never keep someone signed in because the log was unreachable; the failure is still reported.
      console.error("[spector] Could not audit a sign-out", err);
    }
  }
  if (claims) await supabase.auth.signOut({ scope: "local" });
  return new Response(null, { status: 204 });
}
