import { NextResponse, type NextRequest } from "next/server";
import { finishConnection, pipesFromEnv } from "@/lib/integrations/pipes";
import { PENDING_COOKIE, readPending } from "@/lib/integrations/pending";
import { returnPath, type ConnectResult } from "@/lib/integrations/return";
import { CALLBACK_PATH } from "@/lib/integrations/settings";
import { currentMember } from "@/lib/member";
import { HOME_PATH } from "@/lib/site-routing";

/**
 * Where a member comes back to after a tool's own consent screen. The connection is saved only when the return
 * carries the state this browser started with and the person signed in is the one who started it, in the same firm.
 * Anything else changes nothing, and leaves a connection still in progress alone.
 */
export async function GET(request: NextRequest) {
  const pending = readPending(request.cookies.get(PENDING_COOKIE)?.value, process.env);
  const back = (result: ConnectResult, done: boolean) => {
    // Relative, so the browser stays on the address it is on.
    const res = new NextResponse(null, {
      status: 303,
      headers: { location: returnPath(HOME_PATH, pending?.tool ?? null, result), "cache-control": "no-store", "referrer-policy": "no-referrer" },
    });
    if (done) res.cookies.set(PENDING_COOKIE, "", { path: CALLBACK_PATH, maxAge: 0 });
    return res;
  };

  const query = request.nextUrl.searchParams;
  if (!pending || query.get("state") !== pending.state) return back("failed", false);
  const member = await currentMember();
  if (!member || member.userId !== pending.userId || member.firmId !== pending.firmId) return back("failed", true);
  if (query.has("error")) return back(query.get("error") === "access_denied" ? "cancelled" : "failed", true);
  const code = query.get("connect_code");
  if (!code) return back("failed", true);
  try {
    await finishConnection(pipesFromEnv(), { code, verifier: pending.verifier, state: pending.state });
    return back("connected", true);
  } catch (err) {
    console.error("[spector] Could not finish a connection", err instanceof Error ? err.name : "error");
    return back("failed", true);
  }
}
