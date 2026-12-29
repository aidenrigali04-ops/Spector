import { askDocument, docGiven, docsFixtureModel, summarizeDocument } from "@spector/brain";
import { DOC_ABOUT_MAX, DOC_EARLIER_ANSWER_MAX, DOC_EARLIER_MAX, DOC_QUESTION_MAX, passagesOf, selectedRuns, type DocReading } from "@spector/core/docs";
import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { aiFeatureOn } from "@/lib/ai-features";
import { firmDbFromEnv } from "@/lib/db";
import { currentMember } from "@/lib/member";
import { firmRecords } from "@/server/ai/records";
import { runAiFeature } from "@/server/ai/run";
import { fromThisSite } from "@/server/docs/from-this-site";
import { getDocument } from "@/server/docs/queries";
import { stretch, STRETCH_CHANGED } from "@/server/docs/stretches";

/** As long as a chat answer may take: a long document is read whole. */
export const maxDuration = 300;

/** Private to the person who asked: no shared cache may keep it. */
const PRIVATE = { "Cache-Control": "private, no-store" };
const answer = (body: { reading: DocReading; revision: number; notRead?: string[] } | { error: string }, status = 200) => Response.json(body, { status, headers: PRIVATE });

const Ask = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("summary") }).strict(),
  z
    .object({
      kind: z.literal("question"),
      question: z.string().trim().min(1).max(DOC_QUESTION_MAX),
      /** What's selected, when the question is about it. */
      about: z
        .array(stretch(DOC_ABOUT_MAX))
        .min(1)
        .refine((all) => all.reduce((n, s) => n + s.text.length, 0) <= DOC_ABOUT_MAX)
        .optional(),
      earlier: z
        .array(z.object({ question: z.string().max(DOC_QUESTION_MAX), answer: z.string().max(DOC_EARLIER_ANSWER_MAX) }).strict())
        .max(DOC_EARLIER_MAX)
        .default([]),
    })
    .strict(),
]);

const NOT_FOUND = "This document isn't available.";
const FAILED = "Spector couldn't read the document. Try again.";

/**
 * Ask Spector about a document, or for its summary: { kind, question, about, earlier } in, { reading, revision, notRead }
 * out (packages/brain/src/features/docs/read.ts). A question is answered from the firm's records on its client and
 * matter too, and on those it names (server/ai/records.ts); `notRead` is what of them wasn't read. The document is read
 * here, as the person asking, from its last save: the editor saves first; `revision` is the save it read. What's
 * selected is read from it too: the browser only says where. It changes nothing. One behind a wall, or in the trash, is
 * as absent as one that isn't there.
 */
export async function POST(request: Request, ctx: RouteContext<"/api/docs/[id]/assistant">) {
  if (!fromThisSite(request)) return answer({ error: "This can only be asked from Spector." }, 403);
  if (!aiFeatureOn(process.env, "docs-read")) return answer({ error: NOT_FOUND }, 404);
  const body = Ask.safeParse(await request.json().catch(() => null));
  if (!body.success) return answer({ error: "That question couldn't be read. Try a shorter one." }, 400);
  try {
    const member = await currentMember();
    if (!member) return answer({ error: "Sign in to ask Spector." }, 401);
    const { id } = await ctx.params;
    const doc = await getDocument(id);
    if (!doc || doc.removed) return answer({ error: NOT_FOUND }, 404);
    const ask = body.data;
    const about = ask.kind === "question" && ask.about ? selectedRuns(doc.content, ask.about) : undefined;
    if (about === null) return answer({ error: STRETCH_CHANGED }, 409);
    const read = { title: doc.title, passages: passagesOf(doc.content) };
    // Nothing in it, or too much: said without using one of their questions for the day.
    const given = docGiven(read);
    if ("stop" in given) return answer({ reading: given.stop, revision: doc.revision });
    // What the client and the matter have on file, for a question. A summary is the document's own.
    const db = ask.kind === "question" ? await firmDbFromEnv(process.env) : null;
    const filed =
      db && ask.kind === "question"
        ? await firmRecords(db, member, {
            scopes: [doc.matter ? { matterId: doc.matter.id } : { clientId: doc.client.id }],
            words: ask.question,
            earlier: ask.earlier.map((e) => e.question),
            except: id,
          })
        : undefined;
    // Stopped while the records were read: it uses none of the day's questions.
    if (request.signal.aborted) return answer({ error: FAILED }, 499);
    const run = await runAiFeature({
      feature: "docs-read",
      member,
      clientIds: [doc.client.id, ...(filed?.clientIds ?? [])],
      matterId: doc.matter?.id ?? null,
      signal: request.signal,
      recorded: docsFixtureModel,
      call: (model, context) => {
        const input = { ...read, context, signal: request.signal };
        return ask.kind === "summary" ? summarizeDocument(input, model) : askDocument({ ...input, question: ask.question, earlier: ask.earlier, about, records: filed }, model);
      },
    });
    return run.ok ? answer({ reading: run.data, revision: doc.revision, notRead: filed?.notRead }) : answer({ error: run.message }, run.status);
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] Couldn't answer from a document", err);
    return answer({ error: FAILED }, 500);
  }
}
