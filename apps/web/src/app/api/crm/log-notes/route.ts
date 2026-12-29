import { clientsFixtureModel, readClientLog } from "@spector/brain";
import { LOG_NOTES_MAX, mentionsIn, type LogChange, type LogDraft } from "@spector/core";
import type { ProposedTask } from "@spector/core/meetings";
import { daySaid, named } from "@spector/core/messages";
import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { aiFeatureOn } from "@/lib/ai-features";
import { firmDbFromEnv } from "@/lib/db";
import { currentMember } from "@/lib/member";
import { AI_DECLINED_COPY, clientsWhoDeclinedAi } from "@/server/ai/consent";
import { runAiFeature } from "@/server/ai/run";
import { logCheck, logPage, type LogPage } from "@/server/crm/log-notes";
import { firmMembers } from "@/server/crm/members";
import { PRIVATE } from "@/server/crm/route-guard";
import { viewOnly } from "@/server/crm/view-only";
import { fromThisSite } from "@/server/docs/from-this-site";

/** As long as a chat answer may take: long notes are read at once. */
export const maxDuration = 300;

const Ask = z
  .object({
    kind: z.enum(["call", "meeting"]),
    target: z.object({ object: z.enum(["client", "person", "matter"]), id: z.uuid() }).strict(),
    matterId: z.uuid().nullable(),
    personId: z.uuid().nullable(),
    /** When it was: "Friday" is counted from it. */
    at: z.iso.datetime({ offset: true }),
    title: z.string().max(200),
    notes: z.string().max(LOG_NOTES_MAX),
  })
  .strict();
type Ask = z.infer<typeof Ask>;

const FAILED = "Spector couldn't read the notes. Try again.";
const ABSENT = "That client, person or matter can't be found.";

const answer = <T extends object>(body: T | { error: string }, status = 200): Response => Response.json(body, { status, headers: PRIVATE });

/** What's said beside the notes, so that names can be spelled and "I" is someone. */
const detailsOf = (ask: Ask, page: LogPage, by: string, colleagues: string[]) =>
  [
    `A ${ask.kind} on ${new Intl.DateTimeFormat("en-US", { dateStyle: "full", timeStyle: "short", timeZone: page.zone }).format(new Date(ask.at))}, logged by ${by}.`,
    ask.title.trim() && `Title: ${ask.title.trim()}.`,
    page.person && `With: ${page.person}.`,
    page.client && `Client: ${page.client}.`,
    page.matter && `About: ${page.matter}.`,
    colleagues.length && `Colleagues: ${colleagues.join(", ")}.`,
    page.contacts.length && `Others at the client: ${page.contacts.join(", ")}.`,
  ]
    .filter(Boolean)
    .join(" ");

/**
 * Rough notes of a call or a meeting, read as they're logged (M1, Slice 6): what's typed in the sheet in, the note
 * written out, tasks and changes to offer out (packages/brain/src/features/clients/log.ts). Nothing is written here: the
 * person sees each part, and what's still ticked is saved with the call (`logWithParts`).
 */
export async function POST(request: Request): Promise<Response> {
  if (!fromThisSite(request)) return answer({ error: "This can only be asked from Spector." }, 403);
  if (!aiFeatureOn(process.env, "clients-log")) return answer({ error: ABSENT }, 404);
  const parsed = Ask.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return answer({ error: "That couldn't be read." }, 400);
  const ask = parsed.data;
  try {
    const member = await currentMember();
    if (!member) return answer({ error: "Sign in to ask Spector." }, 401);
    const db = await firmDbFromEnv(process.env);
    if (!db) return answer({ error: FAILED }, 503);
    const page = await logPage(db, member, ask, ask.notes);
    if (!page) return answer({ error: ABSENT }, 404);
    // They couldn't save any of it.
    const of = page.matterId ? ({ object: "matter", id: page.matterId } as const) : ask.target.object === "client" ? ({ object: "client", id: ask.target.id } as const) : null;
    if (of && (await viewOnly(of.object, of.id))) return answer({ error: `You can view this ${of.object}, not log on it.` }, 403);
    if ((await clientsWhoDeclinedAi(db, member.firmId, page.clientIds)).size) return answer({ error: AI_DECLINED_COPY }, 403);
    if (!ask.notes.trim()) return answer<LogDraft>({ status: "empty" });
    const members = await firmMembers();
    const check = await logCheck();
    const byKey = new Map(page.fields.map((f) => [f.key, f]));
    const details = detailsOf(ask, page, member.name, members.filter((m) => m.id !== member.userId).map((m) => m.name));
    const run = await runAiFeature({
      feature: "clients-log",
      member,
      clientIds: page.clientIds,
      typed: [ask.title, ask.notes].join("\n"),
      matterId: page.matterId,
      signal: request.signal,
      recorded: clientsFixtureModel,
      call: (model, context) => readClientLog({ kind: ask.kind, by: member.name, details, notes: ask.notes, fields: page.fields, check: (f, value) => check(byKey.get(f.key)!, value), context, signal: request.signal }, model),
    });
    if (!run.ok) return answer({ error: run.message }, run.status);
    if (run.data.status !== "read") return answer<LogDraft>(run.data);
    const { note, tasks, fields, full } = run.data;
    const people = [...members.map((m) => ({ id: m.id as string | null, name: m.name })), ...[page.person, ...page.contacts].flatMap((name) => (name ? [{ id: null, name }] : []))];
    const kept = new Set(note ? mentionsIn(note.text, members) : []);
    return answer<LogDraft>({
      status: "read",
      note,
      tasks: tasks.map(({ when, ...task }): ProposedTask => {
        // Someone at the firm, and only when nobody else there or at the client has that name. A client's promise is nobody's here.
        const [who, another] = task.who && task.whose === "firm" ? (/^(?:i|me|myself)$/i.test(task.who) ? [{ id: member.userId, name: member.name }] : named(task.who, people, (p) => p.name)) : [];
        return { ...task, owner: who?.id && !another ? { id: who.id, name: who.name } : null, due: when ? { words: when, day: daySaid(when, ask.at, page.zone) } : null };
      }),
      changes: fields.map(({ key, ...filled }): LogChange => {
        const { object, id, property, label, of: whose, type, options } = byKey.get(key)!;
        return { key, ...filled, object, id, property, label, of: whose, type, ...(options ? { options } : {}) };
      }),
      unmentioned: note ? mentionsIn(ask.notes, members).flatMap((id) => (kept.has(id) ? [] : [members.find((m) => m.id === id)!.name])) : [],
      ...(full ? { full } : {}),
    });
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] A call's notes couldn't be read", err instanceof Error ? err.name : "unknown");
    return answer({ error: FAILED }, 500);
  }
}
