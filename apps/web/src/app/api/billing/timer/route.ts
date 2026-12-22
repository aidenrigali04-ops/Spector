import { unstable_rethrow } from "next/navigation";
import { foundationOn } from "@/lib/member";
import { PRIVATE, refuseVisitor } from "@/server/crm/route-guard";
import { recordsTimeOn, timeMattersOn, timerOn } from "@/server/billing/time";
import { asViewer } from "@/server/sql";

/**
 * The reader's timer, for the top bar: whether they record time at all, their timer if one is set, and (with
 * `?matters=1`) the matters they can start one on.
 */
export async function GET(request: Request) {
  if (!foundationOn(process.env)) return Response.json({ canRecord: false, timer: null }, { headers: PRIVATE });
  const refused = await refuseVisitor();
  if (refused) return refused;
  const withMatters = new URL(request.url).searchParams.get("matters") === "1";
  try {
    const body = await asViewer(async (q, v) => {
      if (!(await recordsTimeOn(q, v.firm.id))) return { canRecord: false, timer: null };
      const [timer, matters] = await Promise.all([timerOn(q), withMatters ? timeMattersOn(q, v.firm.id) : Promise.resolve(undefined)]);
      return { canRecord: true, timer, matters };
    });
    return Response.json(body, { headers: PRIVATE });
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] Could not read the timer", err);
    return Response.json({ error: "unavailable" }, { status: 500, headers: PRIVATE });
  }
}
