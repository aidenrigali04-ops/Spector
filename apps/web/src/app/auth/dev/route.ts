import { redirect } from "next/navigation";
import type { NextRequest } from "next/server";
import { devSignInAs } from "@/lib/dev-sign-in";
import { safeNext } from "@/lib/supabase-config";
import { createServiceSupabase, createSupabase } from "@/server/supabase";

/**
 * Development only: signs this browser in as SPECTER_DEV_SIGN_IN_AS (see lib/dev-sign-in.ts), then
 * goes on to `next`. The server makes a one-time email code itself, so no email is sent.
 */
export async function GET(request: NextRequest) {
  const email = devSignInAs();
  if (!email) return new Response("Not found", { status: 404 });

  const { data, error } = await createServiceSupabase().auth.admin.generateLink({ type: "magiclink", email });
  if (error) {
    return new Response(
      `Couldn't sign in as ${email} (${error.code ?? error.message}).\n\n` +
        "Seed the local database first: pnpm db:reset && pnpm db:seed\n" +
        "Or set SPECTER_DEV_SIGN_IN_AS in apps/web/.env.local to someone the seed creates.\n",
      { status: 500, headers: { "Content-Type": "text/plain; charset=utf-8" } },
    );
  }

  const supabase = await createSupabase();
  const { error: verifyError } = await supabase.auth.verifyOtp({ email, token: data.properties.email_otp, type: "email" });
  if (verifyError) {
    return new Response(`Couldn't sign in as ${email} (${verifyError.code ?? verifyError.message}).\n`, {
      status: 500,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }
  redirect(safeNext(request.nextUrl.searchParams.get("next")));
}
