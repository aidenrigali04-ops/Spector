import { docGiven, docsFixtureModel, namedIn, outlineDocument, writeSection } from "@spector/brain";
import { DRAFT_COVERS_MAX, DRAFT_NAME_MAX, DRAFT_SECTIONS_MAX, DRAFT_TITLE_MAX, draftedDoubts, passagesOf, WRITE_CHANGES_MAX, WRITE_REQUEST_MAX, type DocOutlining, type DocWriting } from "@spector/core/docs";
import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { aiFeatureOn } from "@/lib/ai-features";
import { firmDbFromEnv } from "@/lib/db";
import { currentMember } from "@/lib/member";
import { clientInDraftWhoDeclinedAi } from "@/server/ai/consent";
import { runAiFeature } from "@/server/ai/run";
import { namesDeclinedCopy } from "@/server/chat/client-choice";
import { draftClauseOn, draftLibrary, draftTemplateOn, type KeptText } from "@/server/docs/draft-library";
import { fromThisSite } from "@/server/docs/from-this-site";
import { Picks, recordsFor } from "@/server/docs/picks";
import { getDocument } from "@/server/docs/queries";
import { asViewer } from "@/server/sql";

/** A long section takes a while, and is waited for whole. */
export const maxDuration = 300;

const PRIVATE = { "Cache-Control": "private, no-store" };
type Answer =
  | { outlining: DocOutlining; notRead?: string[] }
  | { writing: DocWriting; revision: number; notRead?: string[] }
  /** A clause or a template, word for word. */
  | { kept: KeptText & { named?: { title: string[]; section: string[] } }; revision: number; notRead?: string[] }
  | { error: string };
const answer = (body: Answer, status = 200) => Response.json(body, { status, headers: PRIVATE });

const words = z.string().trim().min(1).max(WRITE_REQUEST_MAX);
const Outline = z
  .object({
    title: z.string().max(DRAFT_TITLE_MAX),
    numbered: z.boolean(),
    sections: z
      .array(z.object({ name: z.string().trim().min(1).max(DRAFT_NAME_MAX), covers: z.string().max(DRAFT_COVERS_MAX), titled: z.boolean(), clause: z.object({ id: z.uuid(), title: z.string().max(300) }).strict().optional() }).strict())
      .min(1)
      .max(DRAFT_SECTIONS_MAX),
  })
  .strict();
const asked = {
  /** What the document is to be. */
  request: words,
  /** What they added once they were told what's missing. */
  known: z.string().trim().max(WRITE_REQUEST_MAX).default(""),
  picks: Picks,
};
const Ask = z.discriminatedUnion("step", [
  z
    .object({
      step: z.literal("outline"),
      ...asked,
      /** The outline as it stands on their screen, the changes asked for already, the latest last, and the one to make. */
      redo: z.object({ outline: Outline, earlier: z.array(words).max(WRITE_CHANGES_MAX).default([]), change: words }).strict().optional(),
    })
    .strict(),
  z.object({ step: z.literal("section"), ...asked, outline: Outline, at: z.number().int().min(0) }).strict(),
  /** The template it was offered, to start from. */
  z.object({ step: z.literal("template"), ...asked, template: z.uuid() }).strict(),
]);

const NOT_FOUND = "This document isn't available.";
const FAILED = "Spector couldn't draft this. Try again.";
const CLAUSE_GONE = "That clause isn't in your library any more. Spector can write this section, or you can leave it out.";
const TEMPLATE_GONE = "That template isn't there any more.";

/**
 * Draft with AI: a document's outline, then its sections one at a time (packages/brain/src/features/docs/draft.ts). A
 * section is written from the document's last save, which the editor makes first, so what the person changed in the
 * sections before it counts, and from the firm's records, all read here as the person asking. It changes nothing: the
 * editor puts each section in, marked as unread. A section that's one of the firm's clauses, and a template, come from
 * the library word for word: no model is asked, and none of the day's questions is used. Only for someone who may edit
 * the document.
 */
export async function POST(request: Request, ctx: RouteContext<"/api/docs/[id]/draft">) {
  if (!fromThisSite(request)) return answer({ error: "This can only be asked from Spector." }, 403);
  if (!aiFeatureOn(process.env, "docs-draft")) return answer({ error: NOT_FOUND }, 404);
  const body = Ask.safeParse(await request.json().catch(() => null));
  if (!body.success) return answer({ error: "That couldn't be read. Try a shorter request." }, 400);
  try {
    const member = await currentMember();
    if (!member) return answer({ error: "Sign in to ask Spector." }, 401);
    const { id } = await ctx.params;
    const doc = await getDocument(id);
    if (!doc || doc.removed) return answer({ error: NOT_FOUND }, 404);
    if (doc.role !== "editor") return answer({ error: "Only someone who can edit this document can draft in it." }, 403);
    const ask = body.data;
    if (ask.step === "template") {
      const kept = await asViewer((q, viewer) => draftTemplateOn(q, viewer, doc.id, ask.template));
      return kept ? answer({ kept, revision: doc.revision }) : answer({ error: TEMPLATE_GONE }, 404);
    }
    const passages = ask.step === "section" ? passagesOf(doc.content) : [];
    const clause = ask.step === "section" ? ask.outline.sections[ask.at]?.clause : undefined;
    // Too much to read: said without using one of their questions for the day.
    if (!clause && passages.length && "stop" in docGiven({ title: doc.title, passages })) return answer({ writing: { status: "too_long" }, revision: doc.revision });
    // The same words for every section, so that the records are the same too: they're then read from the cache.
    const changes = ask.step === "outline" && ask.redo ? [...ask.redo.earlier, ask.redo.change] : [];
    const typed = [ask.request, ask.known, ...changes].filter(Boolean).join("\n");
    const db = await firmDbFromEnv(process.env);
    if (!db) return answer({ error: FAILED }, 503);
    if (!clause) {
      // In what they typed, as in chat: the name of a client who declined AI use is theirs to take out.
      const declined = await clientInDraftWhoDeclinedAi(db, member, typed);
      if (declined) return answer({ error: namesDeclinedCopy(declined) }, 403);
    }
    const filed = await recordsFor(doc, member, { words: typed, picks: ask.picks });
    // Stopped while the records were read: it uses none of the day's questions.
    if (request.signal.aborted) return answer({ error: FAILED }, 499);
    if (ask.step === "section" && clause) {
      const kept = await asViewer((q, viewer) => draftClauseOn(q, viewer, doc.id, clause.id));
      if (!kept) return answer({ error: CLAUSE_GONE }, 404);
      // The title and the section's name are the outline's, and a model wrote them: they're checked as any section's are.
      const named = namedIn({ ...ask, passages, records: filed, doubted: draftedDoubts(doc.content) });
      return answer({ kept: { ...kept, named }, revision: doc.revision, notRead: filed?.notRead });
    }
    const common = {
      feature: "docs-draft" as const,
      member,
      clientIds: [doc.client.id, ...(filed?.clientIds ?? [])],
      typed: [ask.request, ask.known, ...changes].filter(Boolean).join("\n"),
      matterId: doc.matter?.id ?? null,
      signal: request.signal,
      recorded: docsFixtureModel,
    };
    const { request: wanted, known } = ask;
    if (ask.step === "outline") {
      const { redo } = ask;
      const library = await draftLibrary(db, member.firmId);
      const run = await runAiFeature({ ...common, call: (model, context) => outlineDocument({ request: wanted, known, records: filed, library, redo, context, signal: request.signal }, model) });
      return run.ok ? answer({ outlining: run.data, notRead: filed?.notRead }) : answer({ error: run.message }, run.status);
    }
    const { outline, at } = ask;
    const run = await runAiFeature({
      ...common,
      call: (model, context) =>
        writeSection({ request: wanted, known, records: filed, outline, at, passages, doubted: draftedDoubts(doc.content), context, signal: request.signal }, model),
    });
    return run.ok ? answer({ writing: run.data, revision: doc.revision, notRead: filed?.notRead }) : answer({ error: run.message }, run.status);
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] Couldn't draft a document", err);
    return answer({ error: FAILED }, 500);
  }
}
