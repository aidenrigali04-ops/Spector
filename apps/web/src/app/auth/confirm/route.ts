import type { EmailOtpType } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { firmsOf, recordSession } from "@spector/db";
import { firmDbFromEnv } from "@/lib/db";
import { supabaseForRequest } from "@/lib/supabase-auth";

const LINK_TYPES = new Set<EmailOtpType>(["email", "magiclink"]);

/**
 * The sign-in link in the email. With the recommended template it carries `token_hash` and `type`, verified here
 * (it works in any browser); Supabase's default link carries a `code` instead, exchanged for the session here
 * (only in the browser that asked for it). Either way a member lands on / (the sign-in recorded, as with a code),
 * someone in no firm on /sign-in (its "no firm" note), and a link that didn't work on /sign-in?link=failed (the form,
 * saying so). Never a redirect to a URL from the query.
 */
export async function GET(request: NextRequest) {
  const supabase = await supabaseForRequest();
  if (!supabase) return new NextResponse("Not found", { status: 404 });
  const params = request.nextUrl.searchParams;
  const tokenHash = params.get("token_hash");
  const type = params.get("type") as EmailOtpType | null;
  const code = params.get("code");

  let userId: string | null = null;
  if (tokenHash && type && LINK_TYPES.has(type)) {
    const { data, error } = await supabase.auth.verifyOtp({ type, token_hash: tokenHash });
    userId = error ? null : (data.user?.id ?? null);
  } else if (code) {
    const { data, error } = await supabase.auth.exchangeCodeForSession(code);
    userId = error ? null : (data.user?.id ?? null);
  }
  if (!userId) return NextResponse.redirect(new URL("/sign-in?link=failed", request.url));
  const db = await firmDbFromEnv(process.env);
  const [member] = db ? await firmsOf(db, userId) : [];
  if (member && db) await recordSession(db, member, "signed_in").catch(() => undefined);
  return NextResponse.redirect(new URL(member ? "/" : "/sign-in", request.url));
}
