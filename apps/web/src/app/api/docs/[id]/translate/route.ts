import { docsFixtureModel, translatePart } from "@spector/brain";
import {
  LANGUAGE_IDS,
  pieceText,
  TRANSLATE_MAX,
  TRANSLATE_TERM_CHARS,
  TRANSLATE_TERMS_MAX,
  translateParts,
  translatePieces,
  type DocTranslating,
} from "@spector/core/docs";
import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { aiFeatureOn } from "@/lib/ai-features";
import { currentMember } from "@/lib/member";
import { runAiFeature } from "@/server/ai/run";
import { fromThisSite } from "@/server/docs/from-this-site";
import { getDocument } from "@/server/docs/queries";
import { cantTranslate, makeTranslated, type NotMade } from "@/server/docs/translate";

/** A long part takes a while, and is waited for whole. */
export const maxDuration = 300;

const PRIVATE = { "Cache-Control": "private, no-store" };
type Answer =
  /** One part done, of how many, and the revision it was read at. */
  | { translating: DocTranslating; of: number; revision: number }
  /** The new document, and how many of its lines are as they were. */
  | { id: string; left: { lines: number; margins: number } }
  /** `again`: what was translated so far can't be used, since the document isn't what it was. */
  | { error: string; again?: true };
const answer = (body: Answer, status = 200) => Response.json(body, { status, headers: PRIVATE });

const count = z.number().int().min(0);
const word = z.string().trim().min(1).max(TRANSLATE_TERM_CHARS);
const Ask = z.discriminatedUnion("step", [
  z
    .object({
      step: z.literal("part"),
      language: z.enum(LANGUAGE_IDS),
      at: count,
      /** The revision the first part was read at; left out for that one. */
      revision: count.optional(),
      /** How terms were put in the parts before. */
      terms: z.array(z.object({ term: word, as: word }).strict()).max(TRANSLATE_TERMS_MAX).default([]),
    })
    .strict()
    .refine(({ at, revision }) => at === 0 || revision !== undefined),
  z
    .object({
      step: z.literal("make"),
      language: z.enum(LANGUAGE_IDS),
      title: z.string().trim().min(1).max(200),
      revision: count,
      pieces: z
        .array(
          z
            .object({
              n: count,
              bits: z.array(z.union([z.object({ text: z.string().max(TRANSLATE_MAX * 3), look: count }).strict(), z.object({ keep: count }).strict()])).max(5_000),
              unsure: z.array(z.string().max(200)).max(20).optional(),
              left: z.literal(true).optional(),
            })
            .strict(),
        )
        .min(1)
        .max(20_000),
    })
    .strict(),
]);

const NOT_FOUND = "This document isn't available.";
const FAILED = "Spector couldn't translate this. Try again.";
const CHANGED = "This document changed while it was being translated. Start again to translate it as it is now.";
const EMPTY = "There are no words here to translate.";
const TOO_LONG = `This document is too long to translate at once: Spector can take ${TRANSLATE_MAX.toLocaleString("en-US")} characters. Split it into two documents first.`;
const NOT_MADE: Record<NotMade, [string, number]> = {
  missing: [NOT_FOUND, 404],
  view_only: ["Only someone who can add documents here can translate it. The new document is filed beside this one.", 403],
  unfiled: ["A new document can't be filed where this one is: its client or matter was deleted. Move this one first.", 409],
  too_large: ["The translated document is too large to save. Split this one first.", 413],
  failed: [FAILED, 500],
};

/**
 * Translate document: a part at a time (packages/brain/src/features/docs/translate.ts), then the new document. The
 * document is read here from its last save, as the person asking, and every part has to be from the same one. Nothing
 * is written until "make", which makes a new document beside this one and leaves this one as it is. For whoever may
 * make a copy of it.
 */
export async function POST(request: Request, ctx: RouteContext<"/api/docs/[id]/translate">) {
  if (!fromThisSite(request)) return answer({ error: "This can only be asked from Spector." }, 403);
  if (!aiFeatureOn(process.env, "docs-translate")) return answer({ error: NOT_FOUND }, 404);
  const body = Ask.safeParse(await request.json().catch(() => null));
  if (!body.success) return answer({ error: FAILED }, 400);
  try {
    const member = await currentMember();
    if (!member) return answer({ error: "Sign in to ask Spector." }, 401);
    const { id } = await ctx.params;
    const doc = await getDocument(id);
    if (!doc || doc.removed) return answer({ error: NOT_FOUND }, 404);
    const ask = body.data;
    if (ask.revision !== undefined && ask.revision !== doc.revision) return answer({ error: CHANGED, again: true }, 409);
    if (ask.step === "make") {
      const made = await makeTranslated(member.userId, doc, ask);
      return "id" in made ? answer(made) : answer({ error: NOT_MADE[made.error][0] }, NOT_MADE[made.error][1]);
    }
    const pieces = translatePieces(doc.content);
    if (!pieces.length) return answer({ error: EMPTY }, 422);
    if (pieces.reduce((n, p) => n + pieceText(p.bits).length, 0) > TRANSLATE_MAX) return answer({ error: TOO_LONG }, 413);
    const parts = translateParts(pieces);
    const part = parts[ask.at];
    if (!part) return answer({ error: FAILED }, 400);
    // Before the first part, so that nobody waits for a document they can't have.
    const cant = ask.at === 0 ? await cantTranslate(member.userId, id) : null;
    if (cant) return answer({ error: NOT_MADE[cant][0] }, NOT_MADE[cant][1]);
    if (request.signal.aborted) return answer({ error: FAILED }, 499);
    const run = await runAiFeature({
      feature: "docs-translate",
      member,
      clientIds: [doc.client.id],
      typed: null,
      matterId: doc.matter?.id ?? null,
      signal: request.signal,
      recorded: docsFixtureModel,
      call: (model, context) => translatePart({ title: doc.title, to: ask.language, part, terms: ask.terms, context, signal: request.signal }, model),
    });
    return run.ok ? answer({ translating: run.data, of: parts.length, revision: doc.revision }) : answer({ error: run.message }, run.status);
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] Couldn't translate a document", (err as Error)?.name);
    return answer({ error: FAILED }, 500);
  }
}
