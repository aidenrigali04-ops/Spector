import { connection } from "next/server";
import { workDisputes } from "@/server/billing/disputes";
import { runBillingEmail } from "@/server/billing/email";
import { settleDueTransfers, workRefunds } from "@/server/billing/payments";
import { fromSchedule } from "@/server/cron";

const NO_STORE = { "Cache-Control": "no-store" };

/**
 * Billing's scheduled work (M5, slices 3a and 3b): bank transfers whose day has come on each firm's clock settle,
 * refunds are sent and settled, disputes are answered and decided,
 * the reminders each firm's schedule calls for are queued, and queued email is sent. Refused without the cron secret; with none set, nothing runs.
 */
export async function GET(request: Request) {
  await connection();
  if (!fromSchedule(request)) return Response.json({ message: "Not allowed." }, { status: 401, headers: NO_STORE });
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
