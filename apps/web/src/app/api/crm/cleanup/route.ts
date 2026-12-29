import { clientsFixtureModel, readForCleanup } from "@spector/brain";
import type { Cleanup } from "@spector/core";
import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { aiFeatureOn } from "@/lib/ai-features";
import { firmDbFromEnv } from "@/lib/db";
import { currentMember } from "@/lib/member";
import { runAiFeature } from "@/server/ai/run";
import { cleanupCandidates, cleanupFound, cleanupInput } from "@/server/crm/cleanup";
import { PRIVATE } from "@/server/crm/route-guard";
import { fromThisSite } from "@/server/docs/from-this-site";

/** As long as a chat answer may take. */
export const maxDuration = 300;

/** `looked`: the keys of what this visit's looks already read. */
const Ask = z.object({ looked: z.array(z.string().regex(/^(?:(?:client|person):[0-9a-f-]{36}:|company:|role:)[0-9a-f-]{36}$/)).max(5000) }).strict();

const FAILED = "Spector couldn't look for more to clean up. Try again.";
const REFUSED = "Spector couldn't read these records. Nothing was changed.";

const answer = <T extends object>(body: T | { error: string }, status = 200): Response => Response.json(body, { status, headers: PRIVATE });

/**
 * What may need cleaning up in the clients and people whoever asks can open and change (M1, Slice 6): { looked } in, a
 * `Cleanup` out (packages/brain/src/features/clients/cleanup.ts). Every proposal is about records on file that code
 * picked, and nothing changes until somebody accepts one.
 */
export async function POST(request: Request): Promise<Response> {
  if (!fromThisSite(request)) return answer({ error: "This can only be asked from Spector." }, 403);
  if (!aiFeatureOn(process.env, "clients-cleanup")) return answer({ error: "Not found." }, 404);
  const parsed = Ask.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return answer({ error: FAILED }, 400);
  try {
    const member = await currentMember();
    if (!member) return answer({ error: "Sign in to ask Spector." }, 401);
    const db = await firmDbFromEnv(process.env);
    if (!db) return answer({ error: FAILED }, 503);
    const found = await cleanupCandidates(db, member, new Set(parsed.data.looked));
    if (!found.pairs.length && !found.companies.length && !found.roles.length) return answer<Cleanup>({ items: [], looked: [], more: false });
    if (request.signal.aborted) return answer({ error: "Stopped." }, 499);
    const run = await runAiFeature({
      feature: "clients-cleanup",
      member,
      clientIds: found.clientIds,
      typed: null,
      signal: request.signal,
      recorded: clientsFixtureModel,
      call: (model, context) => readForCleanup({ ...cleanupInput(found), context, signal: request.signal }, model),
    });
    if (!run.ok) return answer({ error: run.message }, run.status);
    return run.data.status === "refused" ? answer({ error: REFUSED }, 422) : answer<Cleanup>(cleanupFound(found, run.data));
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] Couldn't look for records to clean up", err instanceof Error ? err.name : "unknown");
    return answer({ error: FAILED }, 500);
  }
}
