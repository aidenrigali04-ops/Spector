import "server-only";
import { row, tryAsViewer } from "@/server/sql";
import { UUID } from "./timeline";

/**
 * What the person reading a matter can do about a lead attorney who can't open it: `add` them to its team, or `ask`
 * someone who can. Null when there's nothing to do.
 */
export type LeadShutOut = "add" | "ask" | null;

export async function leadShutOut(matterId: string): Promise<LeadShutOut> {
  if (!UUID.test(matterId)) return null;
  const { data, error } = await tryAsViewer((q) => row<{ can: LeadShutOut }>(q, "select public.matter_lead_shut_out($1) as can", [matterId]));
  // 42883: the database hasn't had the change that asks yet. Whatever goes wrong here, the matter still opens.
  if (error && error.code !== "42883") console.error("[spector] Could not read whether a matter's lead can open it", error);
  return data?.can ?? null;
}
