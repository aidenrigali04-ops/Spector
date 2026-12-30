import { draftReminder, invoicesFixtureModel } from "@spector/brain";
import type { ReminderDraft, ReminderFact } from "@spector/core";
import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { aiFeatureOn } from "@/lib/ai-features";
import { firmDbFromEnv } from "@/lib/db";
import { currentMember } from "@/lib/member";
import { runAiFeature } from "@/server/ai/run";
import { reminderOn, type NoReminder } from "@/server/billing/reminder";
import { fromThisSite } from "@/server/docs/from-this-site";
import { meetingsThatRefusedAi } from "@/server/meetings/ai-consent";
import { asViewer } from "@/server/sql";

export const maxDuration = 120;

const PRIVATE = { "Cache-Control": "private, no-store" };
const answer = (body: { draft: ReminderDraft } | { error: string }, status = 200) => Response.json(body, { status, headers: PRIVATE });
const NOT_FOUND = "This invoice isn't available.";
const FAILED = "Spector couldn't draft this note. Try again.";
const NOT: Record<NoReminder, string> = {
  not_due: "This invoice isn't past due, so there's nothing to remind them of.",
  on_its_way: "A bank transfer on its way covers what's due, so there's nothing to remind them of.",
  held: "Reminders are held back for this invoice, so Spector doesn't draft one.",
  view_only: "You can only view this matter, so Spector doesn't draft its emails.",
};

/**
 * The note for a past-due invoice's email: nothing in, { draft } out (packages/brain/src/features/invoices/reminder.ts).
 * What it's written from is read here, as the person asking. It sends nothing and saves nothing: the note goes into the
 * Send dialog, for the person to change.
 */
export async function POST(request: Request, ctx: RouteContext<"/api/billing/invoices/[id]/reminder">) {
  if (!fromThisSite(request)) return answer({ error: "This can only be asked from Spector." }, 403);
  if (!aiFeatureOn(process.env, "invoices-collections")) return answer({ error: NOT_FOUND }, 404);
  const id = z.uuid().safeParse((await ctx.params).id);
  if (!id.success) return answer({ error: NOT_FOUND }, 404);
  try {
    const member = await currentMember();
    if (!member) return answer({ error: "Sign in to ask Spector." }, 401);
    const found = await asViewer((q, viewer) => reminderOn(q, viewer, id.data));
    if (!found) return answer({ error: NOT_FOUND }, 404);
    if (found.not) return answer({ error: NOT[found.not] }, 409);
    const db = await firmDbFromEnv(process.env);
    if (!db) return answer({ error: FAILED }, 503);
    const refused = await meetingsThatRefusedAi(db, member.firmId, found.input.facts.flatMap((f) => f.meeting ?? []));
    const facts = found.input.facts.filter((f) => !f.meeting || !refused.has(f.meeting)).map(({ kind, label, text, who, href }): ReminderFact => ({ kind, label, text, who, href }));
    if (request.signal.aborted) return answer({ error: FAILED }, 499);
    const run = await runAiFeature({
      feature: "invoices-collections",
      member,
      clientIds: [found.clientId],
      // There's nowhere to type: a line of a note that names another client was left out where the notes were read.
      typed: null,
      matterId: found.matterId,
      signal: request.signal,
      recorded: invoicesFixtureModel,
      call: (model, context) => draftReminder({ ...found.input, facts, context, signal: request.signal }, model),
    });
    return run.ok ? answer({ draft: run.data }) : answer({ error: run.message }, run.status);
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] Couldn't draft a payment reminder", (err as Error)?.name);
    return answer({ error: FAILED }, 500);
  }
}
