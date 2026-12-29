import { clientsFixtureModel, readClientPaste } from "@spector/brain";
import { PASTE_TEXT_MAX, type PasteDraft } from "@spector/core";
import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { aiFeatureOn } from "@/lib/ai-features";
import { firmDbFromEnv } from "@/lib/db";
import { currentMember } from "@/lib/member";
import { AI_DECLINED_COPY, clientInTextWhoDeclinedAi, clientsWhoDeclinedAi } from "@/server/ai/consent";
import { runAiFeature } from "@/server/ai/run";
import { firmMembers } from "@/server/crm/members";
import { opensClient, pasteFields } from "@/server/crm/paste";
import { PRIVATE } from "@/server/crm/route-guard";
import { viewOnly } from "@/server/crm/view-only";
import { fromThisSite } from "@/server/docs/from-this-site";

/** As long as a chat answer may take: a long letter is read at once. */
export const maxDuration = 300;

const Ask = z
  .object({
    object: z.enum(["client", "person"]),
    /** Who a person is added to, when it's from a client's page. */
    clientId: z.uuid().nullable(),
    text: z.string().max(PASTE_TEXT_MAX),
  })
  .strict();

const FAILED = "Spector couldn't read what you pasted. Try again.";

const answer = <T extends object>(body: T | { error: string }, status = 200): Response => Response.json(body, { status, headers: PRIVATE });

/**
 * Something pasted, read for the clients or the people in it (M1, Slice 6, Smart fill): the text in, the values it gives
 * out, each with the words it's from (packages/brain/src/features/clients/paste.ts). Nothing is written here: the form is
 * filled in, and each value stays marked until somebody has looked at it.
 */
export async function POST(request: Request): Promise<Response> {
  if (!fromThisSite(request)) return answer({ error: "This can only be asked from Spector." }, 403);
  if (!aiFeatureOn(process.env, "clients-paste")) return answer({ error: "Not found." }, 404);
  const parsed = Ask.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return answer({ error: "That couldn't be read. It may be too long to read at once." }, 400);
  const { object, clientId, text } = parsed.data;
  try {
    const member = await currentMember();
    if (!member) return answer({ error: "Sign in to ask Spector." }, 401);
    const db = await firmDbFromEnv(process.env);
    if (!db) return answer({ error: FAILED }, 503);
    if (clientId) {
      if (!(await opensClient(db, member, clientId))) return answer({ error: "That client can't be found." }, 404);
      if (await viewOnly("client", clientId)) return answer({ error: "You can view this client, not add someone to it." }, 403);
      if ((await clientsWhoDeclinedAi(db, member.firmId, [clientId])).size) return answer({ error: AI_DECLINED_COPY }, 403);
    }
    if (!text.trim()) return answer<PasteDraft>({ status: "empty" });
    const declined = await clientInTextWhoDeclinedAi(db, member, text);
    if (declined) return answer({ error: `This names ${declined}, a client who declined AI use, so Spector didn't read it.` }, 403);
    const { fields, check } = await pasteFields(object);
    const people = (await firmMembers()).map(({ name, email }) => ({ name, email }));
    const run = await runAiFeature({
      feature: "clients-paste",
      member,
      clientIds: clientId ? [clientId] : [],
      // Looked at above, before anything else is read.
      typed: null,
      signal: request.signal,
      recorded: clientsFixtureModel,
      call: (model, context) =>
        readClientPaste(
          {
            kind: object,
            text,
            firm: { name: member.firmName, people },
            // Someone added to a client is at that client.
            fields: clientId ? fields.filter((f) => f.property !== "company") : fields,
            check: (f, value) => check(f.property, value),
            context,
            signal: request.signal,
          },
          model,
        ),
    });
    return run.ok ? answer<PasteDraft>(run.data) : answer({ error: run.message }, run.status);
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] Something pasted couldn't be read", err instanceof Error ? err.name : "unknown");
    return answer({ error: FAILED }, 500);
  }
}
