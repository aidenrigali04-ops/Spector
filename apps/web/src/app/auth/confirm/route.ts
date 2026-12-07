import type { EmailOtpType } from "@supabase/supabase-js";
import { redirect } from "next/navigation";
import type { NextRequest } from "next/server";
import { safeNext } from "@/lib/supabase-config";
import { createSupabase } from "@/server/supabase";

/** The links our emails carry: the one-click sign-in and the invitation. */
const LINK_TYPES = new Set<EmailOtpType>(["email", "invite", "magiclink"]);

/**
 * Where an email's link lands. A good link signs the person in with their first factor; sign-in
 * then asks for the authenticator code (or sets one up) before the app opens.
 */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const tokenHash = params.get("token_hash");
  const type = params.get("type") as EmailOtpType | null;
  const next = safeNext(params.get("next"));

  if (tokenHash && type && LINK_TYPES.has(type)) {
    const supabase = await createSupabase();
    const { error } = await supabase.auth.verifyOtp({ type, token_hash: tokenHash });
    if (!error) redirect(next === "/" ? "/sign-in" : `/sign-in?next=${encodeURIComponent(next)}`);
  }
  redirect("/sign-in?link=expired");
}
