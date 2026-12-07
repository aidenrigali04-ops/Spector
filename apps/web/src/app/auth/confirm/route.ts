import type { EmailOtpType } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { supabaseForRequest } from "@/lib/supabase-auth";

const LINK_TYPES = new Set<EmailOtpType>(["email", "magiclink"]);

/**
 * The sign-in link in the email. With the recommended template it carries `token_hash` and `type`, verified here
 * (it works in any browser); Supabase's default link carries a `code` instead, exchanged for the session here
 * (only in the browser that asked for it). Either way the person lands on / (a member) or /sign-in (anyone else,
 * which then shows the "no firm" note or the form again). Never a redirect to a URL from the query.
 */
export async function GET(request: NextRequest) {
  const supabase = await supabaseForRequest();
  if (!supabase) return new NextResponse("Not found", { status: 404 });
  const params = request.nextUrl.searchParams;
  const tokenHash = params.get("token_hash");
  const type = params.get("type") as EmailOtpType | null;
  const code = params.get("code");

  let ok = false;
  if (tokenHash && type && LINK_TYPES.has(type)) {
    ok = !(await supabase.auth.verifyOtp({ type, token_hash: tokenHash })).error;
  } else if (code) {
    ok = !(await supabase.auth.exchangeCodeForSession(code)).error;
  }
  return NextResponse.redirect(new URL(ok ? "/" : "/sign-in", request.url));
}
