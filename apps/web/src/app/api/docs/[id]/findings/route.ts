import { changesGiven, checkAgainstRecords, describeChanges, docGiven, docsFixtureModel, findDates, findTerms } from "@spector/brain";
import { changesBetween, passagesOf, type DocFindings, type DocRecordCheck } from "@spector/core/docs";
import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { aiFeatureOn } from "@/lib/ai-features";
import { currentMember } from "@/lib/member";
import { runAiFeature } from "@/server/ai/run";
import { fromThisSite } from "@/server/docs/from-this-site";
import { recordsToCheck } from "@/server/docs/picks";
import { getDocument } from "@/server/docs/queries";
import { readVersion } from "@/server/docs/versions";

/** As long as a question about the document may take: a long one is read whole. */
export const maxDuration = 300;

const PRIVATE = { "Cache-Control": "private, no-store" };
type Found = DocFindings | DocRecordCheck;
const answer = (body: { findings: Found; revision: number; notRead?: string[] } | { error: string }, status = 200) => Response.json(body, { status, headers: PRIVATE });

const Ask = z.discriminatedUnion("kind", [
  z.object({ kind: z.enum(["terms", "dates", "records"]) }).strict(),
  /** What changed since one of the document's versions. */
  z.object({ kind: z.literal("changes"), version: z.string().uuid() }).strict(),
]);

const NOT_FOUND = "This document isn't available.";
const NO_VERSION = "That version isn't available any more. Pick another one.";
const FAILED = "Spector couldn't read the document. Try again.";

/**
 * What Spector finds in a document: { kind, version } in, { findings, revision } out
 * (packages/brain/src/features/docs/findings.ts): its defined terms, its dates, what changed since a version of it,
 * or how it compares with the firm's records on its client and matter, read as the person asking (server/ai/records.ts).
 * The document and the version are read here, as the person asking, from the last save: the editor saves first. It
 * changes nothing. One behind a wall, or in the trash, is as absent as one that isn't there.
 */
export async function POST(request: Request, ctx: RouteContext<"/api/docs/[id]/findings">) {
  if (!fromThisSite(request)) return answer({ error: "This can only be asked from Spector." }, 403);
  if (!aiFeatureOn(process.env, "docs-findings")) return answer({ error: NOT_FOUND }, 404);
  const body = Ask.safeParse(await request.json().catch(() => null));
  if (!body.success) return answer({ error: FAILED }, 400);
  try {
    const member = await currentMember();
    if (!member) return answer({ error: "Sign in to ask Spector." }, 401);
    const { id } = await ctx.params;
    const doc = await getDocument(id);
    if (!doc || doc.removed) return answer({ error: NOT_FOUND }, 404);
    const ask = body.data;
    const read = { title: doc.title, passages: passagesOf(doc.content) };
    let notRead: string[] | undefined;
    const found = (findings: Found) => answer({ findings, revision: doc.revision, ...(notRead ? { notRead } : {}) });
    let changes: ReturnType<typeof changesBetween> = [];
    // Nothing to read, or too much: said without using one of their questions for the day.
    if (ask.kind === "changes") {
      const then = await readVersion(id, ask.version, member);
      if ("error" in then) return answer({ error: then.error === "missing" ? NO_VERSION : FAILED }, then.error === "missing" ? 404 : 500);
      changes = changesBetween(passagesOf(then.version.content), read.passages);
      const given = changesGiven(doc.title, changes);
      if ("stop" in given) return found(given.stop);
    } else {
      const given = docGiven(read);
      if ("stop" in given) return found({ status: given.stop.status === "too_long" ? "too_long" : "empty" });
    }
    const filed = ask.kind === "records" ? await recordsToCheck(doc, member, read.passages) : undefined;
    notRead = filed?.notRead;
    const run = await runAiFeature<Found>({
      feature: "docs-findings",
      member,
      clientIds: [...new Set([doc.client.id, ...(filed?.clientIds ?? [])])],
      matterId: doc.matter?.id ?? null,
      signal: request.signal,
      recorded: docsFixtureModel,
      call: (model, context) => {
        const input = { ...read, context, signal: request.signal };
        if (ask.kind === "changes") return describeChanges({ ...input, changes }, model);
        if (ask.kind === "records") return checkAgainstRecords({ ...input, records: filed?.records ?? [], today: filed?.today ?? "" }, model);
        return ask.kind === "terms" ? findTerms(input, model) : findDates(input, model);
      },
    });
    return run.ok ? found(run.data) : answer({ error: run.message }, run.status);
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] Couldn't find anything in a document", err);
    return answer({ error: FAILED }, 500);
  }
}
