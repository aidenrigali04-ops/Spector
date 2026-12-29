import { randomUUID } from "node:crypto";
import { fillTable, tablePagesRead, tablesFixtureModel } from "@spector/brain";
import { TABLE_FILL_QUESTIONS_MAX } from "@spector/core";
import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { aiFeatureOn } from "@/lib/ai-features";
import { firmDbFromEnv } from "@/lib/db";
import { currentMember } from "@/lib/member";
import type { FillAnswer } from "@/lib/review-fill";
import { AI_UNAVAILABLE_COPY, runAiFeature } from "@/server/ai/run";
import { viewOnlyWords } from "@/server/crm/view-only";
import { fromThisSite } from "@/server/docs/from-this-site";
import { claimQuestionsOn, documentToFillOn, mayBeRead, pagesToFillFromOn, releaseClaim, saveSuggestions, suggestionsForOn } from "@/server/review-tables/suggestions";
import { asViewer, tryAsViewer } from "@/server/sql";

/** A long document takes a while, and is waited for whole. */
export const maxDuration = 300;

const PRIVATE = { "Cache-Control": "private, no-store" };
const answer = (body: FillAnswer | { error: string }, status = 200) => Response.json(body, { status, headers: PRIVATE });

/** One document's cells. `again`: one cell, asked for on purpose, whatever came of it before. */
const Ask = z
  .object({ row: z.uuid(), columns: z.array(z.uuid()).min(1).max(TABLE_FILL_QUESTIONS_MAX), again: z.boolean().default(false) })
  .strict()
  .refine((a) => !a.again || a.columns.length === 1);

const NOT_FOUND = "This table was deleted, or you no longer have access to it.";
const FAILED = "Spector couldn't read this document. Try again.";

/**
 * Suggests one document's answers to some of a review table's questions (packages/brain/src/features/tables/fill.ts). It
 * reads the document's pages as the person asking, claims the open questions first so that nobody else's press asks the
 * same, and writes suggestions only: a cell is answered when a person accepts one. A press on a column asks for its
 * documents one at a time here, so stopping it keeps what's done.
 */
export async function POST(request: Request, ctx: RouteContext<"/api/review-tables/[id]/fill">) {
  if (!fromThisSite(request)) return answer({ error: "This can only be asked from Spector." }, 403);
  if (!aiFeatureOn(process.env, "tables-fill")) return answer({ error: NOT_FOUND }, 404);
  const body = Ask.safeParse(await request.json().catch(() => null));
  const table = z.uuid().safeParse((await ctx.params).id);
  if (!body.success || !table.success) return answer({ error: FAILED }, 400);
  const { row, columns, again } = body.data;
  const claim = randomUUID();
  let giveUp: (() => Promise<unknown>) | null = null;
  try {
    const member = await currentMember();
    if (!member) return answer({ error: "Sign in to ask Spector." }, 401);
    const db = await firmDbFromEnv(process.env);
    if (!db) return answer({ error: AI_UNAVAILABLE_COPY }, 503);
    const document = await asViewer((q) => documentToFillOn(q, member.firmId, table.data, row, columns));
    if (!document) return answer({ error: NOT_FOUND }, 404);
    if (!document.questions.length) return answer({ error: "This question was changed after you opened the table. Reload to see its new version." }, 409);

    // Claimed before the pages are read: a page corrected in between makes the answer out of date, never the reverse.
    const got = await tryAsViewer((q) => claimQuestionsOn(q, claim, row, document.questions.map((c) => c.id), again));
    if (got.error) {
      const viewed = viewOnlyWords(got.error);
      if (viewed) return answer({ error: viewed }, 403);
      if (got.error.code === "23503") return answer({ error: NOT_FOUND }, 404);
      throw new Error(got.error.code);
    }
    const open = document.questions.filter((c) => got.data.has(c.id));
    if (open.length) giveUp = () => releaseClaim(db, claim);
    else return answer({ status: "read", suggestions: await asViewer((q) => suggestionsForOn(q, member.firmId, row, columns)), unchecked: [], unread: [] });

    const file = await asViewer((q) => pagesToFillFromOn(q, member.firmId, document.fileId));
    // Nothing to read uses none of the day's questions.
    if (!file) return answer({ status: "not_ready" });
    const read = tablePagesRead(file.pages, file.total);
    if (!read.given.length) return answer({ status: "no_text" });
    const may = await mayBeRead(db, member.firmId, { name: document.name, pages: read.given }, open);
    const asked = open.filter((_, i) => may.document && may.questions[i]);
    if (!asked.length) return answer({ status: "unread" });

    const run = await runAiFeature({
      feature: "tables-fill",
      member,
      clientIds: [document.clientId],
      matterId: document.matterId,
      // Nothing is typed for this run. A question was typed when the table was made, by whoever made it: `mayBeRead` has
      // looked at each one with the server's rights, and one that names such a client is left out without saying why.
      typed: null,
      signal: request.signal,
      recorded: tablesFixtureModel,
      call: (model, context) => fillTable({ name: document.name, pages: read.given, questions: asked, context, signal: request.signal }, model),
    });
    if (!run.ok) return answer({ error: run.message }, run.status);
    if (!run.data) return answer({ status: "refused" });
    const found = run.data;
    const kept = await saveSuggestions(db, claim, read, asked.map((c, i) => ({ column: c.id, found: found[i]! })));
    giveUp = null;
    return answer({
      status: "read",
      suggestions: await asViewer((q) => suggestionsForOn(q, member.firmId, row, columns)),
      unchecked: asked.filter((c) => !kept.has(c.id)).map((c) => c.id),
      unread: open.filter((c) => !asked.includes(c)).map((c) => c.id),
    });
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] Couldn't read a document for a review table", (err as Error)?.name);
    return answer({ error: FAILED }, 500);
  } finally {
    // What wasn't written is given up, so the next press may ask it. A claim that can't be lapses by itself.
    await giveUp?.().catch((err: unknown) => console.error("[spector] Couldn't give up a review table's claim", (err as Error)?.name));
  }
}
