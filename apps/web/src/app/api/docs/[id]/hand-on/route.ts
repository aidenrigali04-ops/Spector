import { docGiven, docsFixtureModel, findHandOn } from "@spector/brain";
import { zonedParts } from "@spector/core";
import { DOC_ABOUT_MAX, DOC_QUESTION_MAX, passagesOf, selectedRuns, type HandOn } from "@spector/core/docs";
import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { aiFeatureOn } from "@/lib/ai-features";
import { currentMember } from "@/lib/member";
import { runAiFeature } from "@/server/ai/run";
import { firmMembers } from "@/server/crm/members";
import { fromThisSite } from "@/server/docs/from-this-site";
import { alreadyOn, cardsFor, templatesFor } from "@/server/docs/hand-on";
import { getDocument } from "@/server/docs/queries";
import { stretch, STRETCH_CHANGED } from "@/server/docs/stretches";
import { asViewer } from "@/server/sql";

/** As long as a question about the document may take: a long one is read whole. */
export const maxDuration = 300;

const PRIVATE = { "Cache-Control": "private, no-store" };
const answer = (body: { handOn: HandOn; revision: number } | { error: string }, status = 200) => Response.json(body, { status, headers: PRIVATE });

const Ask = z
  .object({
    ask: z.string().trim().min(1).max(DOC_QUESTION_MAX),
    /** What's selected, when "this" is that. */
    about: z
      .array(stretch(DOC_ABOUT_MAX))
      .min(1)
      .refine((all) => all.reduce((n, s) => n + s.text.length, 0) <= DOC_ABOUT_MAX)
      .optional(),
  })
  .strict();

const NOT_FOUND = "This document isn't available.";
const FAILED = "Spector couldn't set that up. Try again.";

/**
 * Work handed on from a document (Slice 8, Task 44): { ask, about } in, { handOn, revision } out. What's asked for (tasks,
 * events, time, a message, an agreement) is found by a model (packages/brain/src/features/docs/hand-on.ts) and made into
 * cards (server/docs/hand-on.ts). Nothing is made here: each card's Confirm goes through its own product's action, which
 * checks the person again. The document is read as the person asking, from its last save: the editor saves first. One
 * behind a wall, or in the trash, is as absent as one that isn't there.
 */
export async function POST(request: Request, ctx: RouteContext<"/api/docs/[id]/hand-on">) {
  if (!fromThisSite(request)) return answer({ error: "This can only be asked from Spector." }, 403);
  if (!aiFeatureOn(process.env, "docs-hand-on")) return answer({ error: NOT_FOUND }, 404);
  const body = Ask.safeParse(await request.json().catch(() => null));
  if (!body.success) return answer({ error: "That couldn't be read. Try a shorter one." }, 400);
  try {
    const member = await currentMember();
    if (!member) return answer({ error: "Sign in to ask Spector." }, 401);
    const { id } = await ctx.params;
    const doc = await getDocument(id);
    if (!doc || doc.removed) return answer({ error: NOT_FOUND }, 404);
    const { ask } = body.data;
    const about = body.data.about ? selectedRuns(doc.content, body.data.about) : undefined;
    if (about === null) return answer({ error: STRETCH_CHANGED }, 409);
    const read = { title: doc.title, passages: passagesOf(doc.content) };
    // Nothing to read, or too much: said without using one of their questions for the day.
    const given = docGiven(read);
    if ("stop" in given) return answer({ handOn: { status: given.stop.status === "too_long" ? "too_long" : "empty" }, revision: doc.revision });
    const templates = await asViewer((q, viewer) => templatesFor(q, viewer.firm.id, ask));
    const run = await runAiFeature({
      feature: "docs-hand-on",
      member,
      clientIds: [doc.client.id],
      typed: ask,
      matterId: doc.matter?.id ?? null,
      signal: request.signal,
      recorded: docsFixtureModel,
      call: (model, context) =>
        findHandOn({ ...read, ask, about, client: doc.client.name, matter: doc.matter?.title ?? null, templates: templates.map((t) => t.name), context, signal: request.signal }, model),
    });
    if (!run.ok) return answer({ error: run.message }, run.status);
    if (run.data.status !== "found") return answer({ handOn: run.data, revision: doc.revision });
    const found = run.data;
    const people = await firmMembers();
    const handOn = await asViewer(async (q, viewer) => {
      const [now, timeZone] = [new Date(), viewer.firm.timezone];
      return cardsFor(found, { doc, people, templates, ...(await alreadyOn(q, viewer.firm.id, doc, zonedParts(now, timeZone).date)), now, timeZone, ask });
    });
    return answer({ handOn, revision: doc.revision });
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] Couldn't hand work on from a document", err);
    return answer({ error: FAILED }, 500);
  }
}
