import { clientsFixtureModel, filtersFromWords } from "@spector/brain";
import { FILTER_WORDS_MAX, type FilterWords } from "@spector/core";
import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { aiFeatureOn } from "@/lib/ai-features";
import { firmDbFromEnv } from "@/lib/db";
import { currentMember } from "@/lib/member";
import { clientInTextWhoDeclinedAi } from "@/server/ai/consent";
import { runAiFeature } from "@/server/ai/run";
import { wordsFilters } from "@/server/crm/filter-words";
import { PRIVATE } from "@/server/crm/route-guard";
import { fromThisSite } from "@/server/docs/from-this-site";
import { getViewer } from "@/server/viewer";

/** As long as a chat answer may take. */
export const maxDuration = 300;

const Ask = z.object({ object: z.enum(["client", "person", "matter"]), words: z.string().max(FILTER_WORDS_MAX) }).strict();
const HOLDS = { client: "clients", person: "people", matter: "matters" } as const;

const FAILED = "Spector couldn't turn that into filters. Try again.";

const answer = <T extends object>(body: T | { error: string }, status = 200): Response => Response.json(body, { status, headers: PRIVATE });

/**
 * What a list should show, said in its search box, as the list's own filters (M1, Slice 6): { object, words } in, a
 * `FilterWords` out (packages/brain/src/features/clients/filters.ts). The list then filters as it always does, so
 * nobody finds a record this way that they couldn't before.
 */
export async function POST(request: Request): Promise<Response> {
  if (!fromThisSite(request)) return answer({ error: "This can only be asked from Spector." }, 403);
  if (!aiFeatureOn(process.env, "clients-filters")) return answer({ error: "Not found." }, 404);
  const parsed = Ask.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return answer({ error: `That couldn't be read. Keep it under ${FILTER_WORDS_MAX} characters.` }, 400);
  const { object, words } = parsed.data;
  try {
    const member = await currentMember();
    if (!member) return answer({ error: "Sign in to ask Spector." }, 401);
    const db = await firmDbFromEnv(process.env);
    if (!db) return answer({ error: FAILED }, 503);
    if (!words.trim()) return answer<FilterWords>({ status: "none" });
    const declined = await clientInTextWhoDeclinedAi(db, member, words);
    if (declined) return answer({ error: `This names ${declined}, a client who declined AI use, so Spector didn't read it. Search for their name instead.` }, 403);
    const [filters, viewer] = await Promise.all([wordsFilters(object), getViewer()]);
    if (request.signal.aborted) return answer({ error: "Stopped." }, 499);
    const run = await runAiFeature({
      feature: "clients-filters",
      member,
      clientIds: [],
      // Looked at above, before anything else is read.
      typed: null,
      signal: request.signal,
      recorded: clientsFixtureModel,
      call: (model, context) =>
        filtersFromWords(
          { of: HOLDS[object], words, filters, today: new Intl.DateTimeFormat("en-US", { dateStyle: "full", timeZone: viewer.firm.timezone }).format(new Date()), me: member.name, context, signal: request.signal },
          model,
        ),
    });
    return run.ok ? answer<FilterWords>(run.data) : answer({ error: run.message }, run.status);
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] Words couldn't be turned into filters", err instanceof Error ? err.name : "unknown");
    return answer({ error: FAILED }, 500);
  }
}
