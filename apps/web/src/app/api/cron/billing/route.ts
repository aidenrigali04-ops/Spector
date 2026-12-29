import { timingSafeEqual } from "node:crypto";
import { connection } from "next/server";
import { workDisputes } from "@/server/billing/disputes";
import { runBillingEmail } from "@/server/billing/email";
import { settleDueTransfers, workRefunds } from "@/server/billing/payments";

const NO_STORE = { "Cache-Control": "no-store" };

/** Whether the request carries `Authorization: Bearer <CRON_SECRET>`, as Vercel Cron sends it. */
function authorized(request: Request): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret || secret.length < 16) return false;
  const given = Buffer.from(request.headers.get("authorization") ?? "", "utf8");
  const expected = Buffer.from(`Bearer ${secret}`, "utf8");
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/**
 * Billing's scheduled work (M5, slices 3a and 3b): bank transfers whose day has come on each firm's clock settle,
 * refunds are sent and settled, disputes are answered and decided,
 * the reminders each firm's schedule calls for are queued, and queued email is sent. Refused without the cron secret; with none set, nothing runs.
 */
export async function GET(request: Request) {
  await connection();
  if (!authorized(request)) return Response.json({ message: "Not allowed." }, { status: 401, headers: NO_STORE });
  try {
    const settled = await settleDueTransfers(null);
    const refunds = await workRefunds(null);
    const disputes = await workDisputes(null);
    const email = await runBillingEmail(null);
    return Response.json({ settled, refunds, disputes, email }, { headers: NO_STORE });
  } catch (error) {
    console.error("[spector] Billing's scheduled work failed", error);
    return Response.json({ message: "Failed." }, { status: 500, headers: NO_STORE });
  }
}
