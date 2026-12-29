import { docsFixtureModel, fillBlanks } from "@spector/brain";
import { BLANKS_MAX, blanksIn, type DocBlank, type DocFill, type FilledBlank } from "@spector/core/docs";
import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { aiFeatureOn } from "@/lib/ai-features";
import { currentMember } from "@/lib/member";
import { runAiFeature } from "@/server/ai/run";
import { fromPagesOn } from "@/server/docs/fill";
import { fromThisSite } from "@/server/docs/from-this-site";
import { recordsToFill } from "@/server/docs/picks";
import { getDocument } from "@/server/docs/queries";
import { asViewer } from "@/server/sql";

/** As long as the other things asked of a document may take. */
export const maxDuration = 300;

const PRIVATE = { "Cache-Control": "private, no-store" };
const answer = (body: { fill: DocFill; revision: number; notRead?: string[] } | { error: string }, status = 200) => Response.json(body, { status, headers: PRIVATE });

/** The text block to go on from, when there were more blanks than are taken to the records at once. */
const Ask = z.object({ from: z.number().int().min(0).default(0) }).strict();

const NOT_FOUND = "This document isn't available.";
const FAILED = "Spector couldn't look for what goes in the blanks. Try again.";

/**
 * What goes in a document's blanks (Smart fill): { fill, revision } out. What the client's and the matter's own pages
 * say is filled with no model (server/docs/fill.ts); for the rest, the blanks and the words around them go with the
 * firm's records on that client and matter, read as the person asking (packages/brain/src/features/docs/fill.ts). It
 * reads the last save: the editor saves first. It changes nothing: each value goes in when the person presses Fill.
 * Only for someone who may edit the document.
 */
export async function POST(request: Request, ctx: RouteContext<"/api/docs/[id]/fill">) {
  if (!fromThisSite(request)) return answer({ error: "This can only be asked from Spector." }, 403);
  if (!aiFeatureOn(process.env, "docs-fill")) return answer({ error: NOT_FOUND }, 404);
  const body = Ask.safeParse(await request.json().catch(() => null));
  if (!body.success) return answer({ error: FAILED }, 400);
  try {
    const member = await currentMember();
    if (!member) return answer({ error: "Sign in to ask Spector." }, 401);
    const { id } = await ctx.params;
    const doc = await getDocument(id);
    if (!doc || doc.removed) return answer({ error: NOT_FOUND }, 404);
    if (doc.role !== "editor") return answer({ error: "Only someone who can edit this document can fill it in." }, 403);
    const { blanks: found, signing, skipped } = blanksIn(doc.content);
    const all = found.filter((b) => b.places[0]!.block >= body.data.from);
    if (!all.length) return answer({ fill: { status: "no_blanks", signing, skipped }, revision: doc.revision });
    // The client's and the matter's pages answer as many as there are; the records are asked for about this many at once.
    const answered = await asViewer((q, viewer) => fromPagesOn(q, viewer, doc, all));
    // It stops between two paragraphs, so what's listed once isn't again when it goes on, and each time gets further.
    const at = (b: DocBlank) => b.places[0]!.block;
    const over = all.filter((_, i) => !answered[i])[BLANKS_MAX];
    const next = over && (at(over) > at(all[0]!) ? at(over) : all.map(at).find((block) => block > at(over)));
    const taken = all.flatMap((b, i) => (next !== undefined && at(b) >= next ? [] : [{ b, page: answered[i] }]));
    const [blanks, pages] = [taken.map(({ b }) => b), taken.map(({ page }) => page)];
    const filled = (values: (i: number) => FilledBlank["values"], unread?: string, notRead?: string[]) =>
      answer({
        fill: {
          status: "filled",
          blanks: blanks.map((b, i) => ({ ...b, values: values(i) })),
          signing,
          skipped,
          more: all.length - blanks.length,
          ...(next === undefined ? {} : { next }),
          ...(unread ? { unread } : {}),
        },
        revision: doc.revision,
        ...(notRead ? { notRead } : {}),
      });
    const onPage = (i: number) => (pages[i] ? [pages[i]] : []);
    const rest = blanks.flatMap((b, i) => (pages[i] ? [] : [{ i, b }]));
    // Nothing left to look for: it uses none of the day's questions.
    if (!rest.length) return filled(onPage);
    const filed = await recordsToFill(doc, member, rest.map(({ b }) => b));
    const run = await runAiFeature({
      feature: "docs-fill",
      member,
      clientIds: [...new Set([doc.client.id, ...(filed?.clientIds ?? [])])],
      typed: null,
      matterId: doc.matter?.id ?? null,
      signal: request.signal,
      recorded: docsFixtureModel,
      call: (model, context) => fillBlanks({ title: doc.title, blanks: rest.map(({ b }) => b), records: filed?.records ?? [], today: filed?.today ?? "", context, signal: request.signal }, model),
    });
    // What the pages say is there whether or not the records could be gone through.
    if (!run.ok || !run.data) {
      const why = run.ok ? "Spector couldn't go through the records for this document." : run.message;
      return pages.some(Boolean) ? filled(onPage, why) : run.ok ? answer({ fill: { status: "refused" }, revision: doc.revision }) : answer({ error: run.message }, run.status);
    }
    const onFile = new Map(rest.map(({ i }, n) => [i, run.data![n]!]));
    return filled((i) => onFile.get(i) ?? onPage(i), undefined, filed?.notRead);
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] Couldn't look for what goes in a document's blanks", err);
    return answer({ error: FAILED }, 500);
  }
}
