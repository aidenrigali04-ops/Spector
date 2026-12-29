import { agreementsFixtureModel, fillAgreement } from "@spector/brain";
import { draftBlanks } from "@spector/core/agreements";
import { BLANKS_MAX, type BlankValue, type DocBlank, type DocFill } from "@spector/core/docs";
import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { aiFeatureOn } from "@/lib/ai-features";
import { currentMember } from "@/lib/member";
import { onPagesOn } from "@/server/agreements/fill";
import { draftToRead, type DraftRead } from "@/server/agreements/reading";
import { recordsToFillFrom } from "@/server/agreements/records";
import { runAiFeature } from "@/server/ai/run";
import { fromThisSite } from "@/server/docs/from-this-site";
import { asViewer } from "@/server/sql";

/** As long as the other things asked of an agreement may take. */
export const maxDuration = 300;

const PRIVATE = { "Cache-Control": "private, no-store" };
const answer = (body: { fill: DocFill; reads: DraftRead["reads"]; notRead: string[] } | { error: string }, status = 200) => Response.json(body, { status, headers: PRIVATE });

/** The text block to go on from, when there were more blanks than are taken to the records at once. */
const Ask = z.object({ from: z.number().int().min(0).default(0) }).strict();

const NOT_FOUND = "This agreement isn't available.";
const FAILED = "Spector couldn't look for what goes in the blanks. Try again.";
const HELD = { sent: "This agreement has been sent, so its text can't change.", view: "Only someone who can edit this agreement can fill it in." };

/**
 * What goes in a draft agreement's blanks: { fill, reads, notRead } out. What the client's and the matter's pages, the
 * draft's recipients and the firm's rates say takes no model (server/agreements/fill.ts); for the rest, the blanks and
 * the words around them go with the client's own records, as the client may be told them
 * (packages/brain/src/features/agreements/fill.ts). A signer's field is never a blank. It reads the last save, which the
 * editor makes first, and changes nothing: a value goes in when the person presses Fill, a variable's through its action
 * and any other as their edit. Only for a draft they may edit.
 */
export async function POST(request: Request, ctx: RouteContext<"/api/agreements/[id]/fill">) {
  if (!fromThisSite(request)) return answer({ error: "This can only be asked from Spector." }, 403);
  if (!aiFeatureOn(process.env, "agreements-fill")) return answer({ error: NOT_FOUND }, 404);
  const body = Ask.safeParse(await request.json().catch(() => null));
  if (!body.success) return answer({ error: FAILED }, 400);
  try {
    const member = await currentMember();
    if (!member) return answer({ error: "Sign in to ask Spector." }, 401);
    const read = await draftToRead((await ctx.params).id);
    if (!read) return answer({ error: NOT_FOUND }, 404);
    if ("bar" in read) return answer({ error: HELD[read.bar] }, read.bar === "sent" ? 409 : 403);
    const { agreement, reads } = read;
    const { blanks: found, signing, skipped } = draftBlanks(agreement.content, reads.values, reads.roles);
    const all = found.filter((b) => b.places[0]!.block >= body.data.from);
    if (!all.length) return answer({ fill: { status: "no_blanks", signing, skipped }, reads, notRead: [] });
    // The pages answer as many as there are; the records are asked for about this many at once.
    const onPages = await asViewer((q, viewer) => onPagesOn(q, viewer, agreement, all));
    // It stops between two paragraphs, so what's listed once isn't again when it goes on, and each time gets further.
    const at = (b: DocBlank) => b.places[0]!.block;
    const over = all.filter((b, i) => !b.byHand && !onPages[i]!.length)[BLANKS_MAX];
    const next = over && (at(over) > at(all[0]!) ? at(over) : all.map(at).find((block) => block > at(over)));
    const taken = all.flatMap((blank, i) => (next !== undefined && at(blank) >= next ? [] : [{ blank, onPage: onPages[i]! }]));
    const filled = (onFile: ReadonlyMap<DocBlank, BlankValue[]>, { unread, notRead = [] }: { unread?: string; notRead?: string[] } = {}) =>
      answer({
        fill: {
          status: "filled",
          blanks: taken.map(({ blank, onPage }) => ({ ...blank, values: onFile.get(blank) ?? onPage })),
          signing,
          skipped,
          more: all.length - taken.length,
          ...(next === undefined ? {} : { next }),
          ...(unread ? { unread } : {}),
        },
        reads,
        notRead,
      });
    const rest = taken.filter(({ blank, onPage }) => !blank.byHand && !onPage.length).map(({ blank }) => blank);
    // Nothing left to look for: it uses none of the day's questions.
    if (!rest.length) return filled(new Map());
    const filed = await recordsToFillFrom(agreement, member, rest);
    const run = await runAiFeature({
      feature: "agreements-fill",
      member,
      clientIds: [...new Set([agreement.client_id, ...(filed?.clientIds ?? [])])],
      typed: null,
      matterId: agreement.matter_id,
      signal: request.signal,
      recorded: agreementsFixtureModel,
      call: (model, context) => fillAgreement({ title: agreement.title, blanks: rest, records: filed?.records ?? [], today: filed?.today ?? "", context, signal: request.signal }, model),
    });
    // What the pages say is there whether or not the records could be gone through.
    if (!run.ok || !run.data) {
      const unread = run.ok ? "Spector couldn't go through the records for this agreement." : run.message;
      return taken.some(({ onPage }) => onPage.length) ? filled(new Map(), { unread }) : run.ok ? answer({ fill: { status: "refused" }, reads, notRead: [] }) : answer({ error: run.message }, run.status);
    }
    const got = run.data;
    return filled(new Map(rest.map((blank, i) => [blank, got[i]!])), { notRead: filed?.notRead ?? [] });
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] Couldn't look for what goes in an agreement's blanks", (err as Error)?.name);
    return answer({ error: FAILED }, 500);
  }
}
