import { calendarFixtureModel, sortDocumentDates } from "@spector/brain";
import type { OrderDatesRead } from "@spector/core";
import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { aiFeatureOn } from "@/lib/ai-features";
import { currentMember } from "@/lib/member";
import { runAiFeature } from "@/server/ai/run";
import { datesToSortOn } from "@/server/calendar/order-dates";
import { calendarPreferences } from "@/server/calendar/preferences";
import { PRIVATE } from "@/server/crm/route-guard";
import { fromThisSite } from "@/server/docs/from-this-site";
import { asViewer } from "@/server/sql";

/** As long as a chat answer may take. */
export const maxDuration = 300;

const Ask = z.object({ matterId: z.uuid(), fileId: z.uuid() }).strict();

const FAILED = "The document's dates couldn't be read. Try again.";
const GONE = "That document can't be found. It may have been deleted.";
const REFUSED = "Spector couldn't say what these dates are for.";

const answer = <T extends object>(body: T | { error: string }, status = 200): Response => Response.json(body, { status, headers: PRIVATE });

/**
 * The dates in one of a matter's documents, for an amended order (Calendar's AI, part 2): { matterId, fileId } in, the
 * dates out, each with its sentence. Code finds them, as the person asking may read the document, and Spector says what
 * each is for (packages/brain/src/features/calendar/dates.ts). When it can't be asked they're given all the same, with
 * why. Nothing is written, and nothing moves.
 */
export async function POST(request: Request): Promise<Response> {
  if (!fromThisSite(request)) return answer({ error: "This can only be asked from Spector." }, 403);
  if (!aiFeatureOn(process.env, "calendar-dates")) return answer({ error: "This isn't available." }, 404);
  const ask = Ask.safeParse(await request.json().catch(() => null));
  if (!ask.success) return answer({ error: "That couldn't be read." }, 400);
  const { matterId, fileId } = ask.data;
  try {
    const member = await currentMember();
    if (!member) return answer({ error: "Sign in to ask Spector." }, 401);
    const { timeZone } = await calendarPreferences();
    const today = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
    const found = await asViewer((q, viewer) => datesToSortOn(q, viewer, matterId, fileId, today));
    if (found === "gone") return answer({ error: GONE }, 404);
    if (found === "no_text") return answer({ error: "None of this document's pages has words Spector can read." }, 422);
    const { input, read, unsorted } = found;
    // With no date still to come, no model is asked, and none of the person's questions is used.
    if (!found.ask) return answer<OrderDatesRead>({ ...read, dates: unsorted, unsorted: null });
    const run = await runAiFeature({
      feature: "calendar-dates",
      member,
      clientIds: [found.clientId],
      // Nothing is typed for it: a document was picked.
      typed: null,
      matterId,
      signal: request.signal,
      recorded: calendarFixtureModel,
      call: (model, context) => sortDocumentDates({ ...input, context, signal: request.signal }, model),
    });
    if (request.signal.aborted) return answer({ error: "Stopped." }, 499);
    return answer<OrderDatesRead>({ ...read, dates: (run.ok && run.data) || unsorted, unsorted: run.ok ? (run.data ? null : REFUSED) : run.message });
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] A document's dates couldn't be read", err instanceof Error ? err.name : "unknown");
    return answer({ error: FAILED }, 500);
  }
}
