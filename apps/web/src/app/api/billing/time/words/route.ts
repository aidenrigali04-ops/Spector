import { invoicesFixtureModel, writeDayWords } from "@spector/brain";
import { DAY_KINDS, isDay, type DayWordsAnswer, type DayWritten } from "@spector/core";
import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { aiFeatureOn } from "@/lib/ai-features";
import { firmDbFromEnv } from "@/lib/db";
import { currentMember } from "@/lib/member";
import { runAiFeature } from "@/server/ai/run";
import { dayWorkOn, namesAnotherClient } from "@/server/billing/day-words";
import { fromThisSite } from "@/server/docs/from-this-site";
import { meetingsThatRefusedAi } from "@/server/meetings/ai-consent";
import { asViewer } from "@/server/sql";

export const maxDuration = 120;

const PRIVATE = { "Cache-Control": "private, no-store" };
const answer = (body: DayWordsAnswer | { error: string }, status = 200) => Response.json(body, { status, headers: PRIVATE });
const NOT_FOUND = "This isn't in your day any more. Open the day again.";
const FAILED = "Spector couldn't write these. Try again.";
const DECLINED = "Spector couldn't write from this. Say what you did yourself.";

const Ask = z
  .object({
    day: z.string().refine(isDay),
    matterId: z.uuid(),
    /** `dayKey` of each thing to write. */
    things: z.array(z.string().regex(new RegExp(`^(?:${DAY_KINDS.join("|")}):[0-9a-f-]{36}$`))).min(1).max(300),
  })
  .strict();

/**
 * Better words for a person's time on one matter on one day: which things in, a description of each out, or why there's
 * none (packages/brain/src/features/invoices/day-words.ts). What they hold is read here, as the person asking. It saves
 * nothing: the descriptions go into the sheet, and are recorded when the person records them.
 */
export async function POST(request: Request) {
  if (!fromThisSite(request)) return answer({ error: "This can only be asked from Spector." }, 403);
  if (!aiFeatureOn(process.env, "invoices-time")) return answer({ error: NOT_FOUND }, 404);
  const ask = Ask.safeParse(await request.json().catch(() => null));
  if (!ask.success) return answer({ error: FAILED }, 400);
  try {
    const member = await currentMember();
    if (!member) return answer({ error: "Sign in to ask Spector." }, 401);
    const found = await asViewer((q, viewer) => dayWorkOn(q, viewer, ask.data));
    if (!found) return answer({ error: NOT_FOUND }, 404);
    // Nothing that may be read: it uses none of the day's questions.
    if (!found.work.length) return answer({ written: found.kept.map((k) => ({ ...k, words: null })) });
    const db = await firmDbFromEnv(process.env);
    if (!db) return answer({ error: FAILED }, 503);
    const refused = await meetingsThatRefusedAi(db, member.firmId, found.work.filter((w) => w.kind === "meeting").map((w) => w.id));
    const unread = (w: { kind: string; id: string }) => w.kind === "meeting" && refused.has(w.id);
    const work = found.work.map((w) => (unread(w) ? { ...w, text: "", cut: false } : w));
    if (request.signal.aborted) return answer({ error: FAILED }, 499);
    const run = await runAiFeature({
      feature: "invoices-time",
      member,
      clientIds: [found.clientId],
      typed: null,
      matterId: found.matterId,
      signal: request.signal,
      recorded: invoicesFixtureModel,
      call: (model, context) => writeDayWords({ matter: found.matter, client: found.client, work, context, signal: request.signal }, model),
    });
    if (!run.ok) return answer({ error: run.message }, run.status);
    if (run.data.status === "refused") return answer({ error: DECLINED }, 422);
    const { written } = run.data;
    const another = await asViewer((q) => namesAnotherClient(q, member.firmId, found.matterId, written.map((w) => w.words ?? "")));
    return answer({
      written: [
        ...written.map((w, i): DayWritten => {
          const its = another[i] ? { key: w.key, words: null, kept: "dropped" as const } : w;
          const from = work[i]!;
          return { ...its, ...(unread(from) ? { less: "refused" as const } : from.cut ? { less: "cut" as const } : {}) };
        }),
        ...found.kept.map((k) => ({ ...k, words: null })),
      ],
    });
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] Couldn't write a day's descriptions", (err as Error)?.name);
    return answer({ error: FAILED }, 500);
  }
}
