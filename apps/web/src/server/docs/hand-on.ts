import "server-only";
import type { FoundHandOn, FoundWork, SaidWords } from "@spector/brain";
import { zonedParts } from "@spector/core";
import { dayWorked, minutesSaid, sameWork, timeOn, workDay, type HandOn, type HandOnItem, type HandOnProposal } from "@spector/core/docs";
import { named } from "@spector/core/messages";
import type { Queryable } from "@spector/db";
import { formatDay } from "@/lib/billing";
import { row, rows } from "../sql";
import type { EditorDoc } from "./queries";

/*
 * Handing work on from a document (Slice 8, Task 44): what a model found to be set up, made into the cards the person
 * confirms. Who a task is for, which day the words come to and how long something took are worked out here, from the
 * words as they were said. What can't be is left open on its card, with why. Nothing is made here
 * (server/chat/change-actions.ts does that, once it's confirmed).
 */

type Person = { id: string; name: string };
type Filed = Pick<EditorDoc, "client" | "matter">;

/** What the cards are made with, read as the person asking. */
export interface HandOnContext {
  doc: Filed;
  /** The firm's people, the person asking first. */
  people: readonly Person[];
  templates: readonly { id: string; name: string }[];
  /** The matter's own channel, or the client's for a document on no matter: null when there's none they may open. */
  channel: { id: string; name: string } | null;
  /** What's open on the matter already, or on the client. */
  tasks: readonly { title: string; who: string | null; day: string | null }[];
  events: readonly { title: string; day: string }[];
  now: Date;
  timeZone: string;
  /** What they asked, in their words. */
  ask: string;
}

/** As many of the firm's templates as are named to a model, and only for a request that may be for one. */
const TEMPLATES = 60;
const FOR_AN_AGREEMENT = /\b(?:agreements?|ndas?|letters?|retainers?|contracts?|sign\w*)\b/i;

export async function templatesFor(q: Queryable, firmId: string, ask: string): Promise<{ id: string; name: string }[]> {
  if (!FOR_AN_AGREEMENT.test(ask)) return [];
  return rows(q, `select id, name from public.agreement_templates where workspace_id is null or workspace_id = $1 order by workspace_id is null, name, id limit ${TEMPLATES}`, [firmId]);
}

/**
 * What's on the document's matter already, or on its client when it's on no matter: its channel, open tasks and coming events.
 * A matter without a channel has none: more people may be in the client's than may open the matter.
 */
export async function alreadyOn(q: Queryable, firmId: string, { client, matter }: Filed, today: string): Promise<Pick<HandOnContext, "channel" | "tasks" | "events">> {
  const [column, id] = matter ? ["matter_id", matter.id] : ["client_id", client.id];
  const own = matter ? "" : "and matter_id is null";
  const channel = await row<{ id: string }>(q, `select id from public.channels where workspace_id = $1 and ${column} = $2 ${own} and archived_at is null limit 1`, [firmId, id]);
  const tasks = await rows<{ title: string; who: string | null; day: string | null }>(
    q,
    `select t.title, coalesce(nullif(p.display_name, ''), p.email) as who, (t.due_at at time zone w.timezone)::date::text as day
     from public.tasks t join public.workspaces w on w.id = t.workspace_id left join public.profiles p on p.id = t.assignee_id
     where t.workspace_id = $1 and t.${column} = $2 ${own} and t.deleted_at is null and t.completed_at is null order by t.created_at desc limit 200`,
    [firmId, id],
  );
  const events = await rows<{ title: string; day: string }>(
    q,
    `select e.title, coalesce(e.start_date, (e.starts_at at time zone w.timezone)::date)::text as day
     from public.events e join public.workspaces w on w.id = e.workspace_id
     where e.workspace_id = $1 and e.${column} = $2 ${own} and e.deleted_at is null and coalesce(e.start_date, (e.starts_at at time zone w.timezone)::date) >= $3::date
     order by day limit 200`,
    [firmId, id, today],
  );
  return { channel: channel ? { id: channel.id, name: matter ? matter.title || matter.number : client.name } : null, tasks, events };
}

const REMIND = /\bremind(?:ers?)?\b/i;
const MYSELF = /^(?:me|myself|i|us)$/i;

/** Who a task is for: the one colleague by that name, or whoever asked, and what to say when it couldn't be told. */
function assignee(who: SaidWords | null, people: readonly Person[]): { is: Person; note: string | null } {
  const me = people[0]!;
  if (!who || MYSELF.test(who.words)) return { is: me, note: null };
  const them = named(who.words, people, (p) => p.name);
  if (them.length === 1) return { is: them[0]!, note: null };
  if (them.length > 1) return { is: me, note: `“${who.words}” could be ${them.map((p) => p.name).join(" or ")}. Choose who it's for.` };
  // A party the document names is nobody to give a task to. A colleague they named is.
  return { is: me, note: who.inText === null ? `Nobody at the firm is called “${who.words}”. Choose who it's for.` : null };
}

function item(found: FoundWork, context: HandOnContext): HandOnItem | { cant: string } {
  const { doc, people, templates, channel, now, timeZone } = context;
  const today = zonedParts(now, timeZone).date;
  const on = { clientId: doc.client.id, matterId: doc.matter?.id ?? null, name: (doc.matter ? doc.matter.title || doc.matter.number : doc.client.name).slice(0, 300) };
  const notes: string[] = [];
  const { day, time, notes: clocks } = timeOn(found.when?.words ?? "", workDay(found.when, now, timeZone), now, timeZone);
  const gone = day !== null && day < today;
  /** Why there's no day on the card, when words said something of one. */
  const noDay = () => {
    if (gone) notes.push(`“${found.when!.words}” has gone by.`);
    else if (found.when && !day) notes.push(`“${found.when.words}” isn't a day Spector can work out.`);
  };
  const card = (proposal: HandOnProposal): HandOnItem => ({ proposal, from: found.from, unsure: found.unsure, notes });

  switch (found.kind) {
    case "task": {
      const title = found.text.slice(0, 300);
      const who = assignee(found.who, people);
      if (who.note) notes.push(who.note);
      noDay();
      notes.push(...clocks);
      const like = context.tasks.find((t) => sameWork(t.title, title));
      if (like) notes.push(`There's an open task like this: “${like.title}”${like.who ? `, for ${like.who}` : ""}${like.day ? `, due ${formatDay(like.day)}` : ""}.`);
      return card({ kind: "add_task", title, on, assignee: { id: who.is.id, name: who.is.name.slice(0, 300) }, day: gone ? null : day, time: time && time.from, remind: REMIND.test(context.ask), notes: "" });
    }
    case "event": {
      noDay();
      notes.push(...clocks);
      // Nothing on a calendar can begin at the last minute of a day.
      const allDay = time?.from === "23:59";
      if (allDay) notes.push("It's on all day, since 11:59 PM is the end of the day. The time is in its notes.");
      const there = context.events.filter((e) => e.day === day).map((e) => `“${e.title}”`);
      if (there.length) notes.push(`Already on the calendar that day: ${there.slice(0, 3).join(", ")}.`);
      return card({ kind: "add_event", title: found.text.slice(0, 300), on, type: found.event, day: gone ? null : day, time: allDay ? null : time, notes: allDay ? "By 11:59 PM." : "" });
    }
    case "time": {
      if (!on.matterId) return { cant: "Time goes on a matter, and this document isn't on one. File it to its matter first." };
      const worked = dayWorked(found.when, now, timeZone);
      // Work isn't recorded before it's done.
      const ahead = worked !== null && worked > today;
      if (found.when && (ahead || !worked)) notes.push(`“${found.when.words}” ${ahead ? "hasn't come yet" : "isn't a day Spector can work out"}, so it's on today.`);
      return card({ kind: "log_time", title: found.text.slice(0, 2000), on, day: ahead ? today : (worked ?? today), minutes: found.hours ? minutesSaid(found.hours) : null });
    }
    case "message":
      if (!channel) return { cant: `There's no open channel for this ${doc.matter ? "matter" : "client"} that you can write in.` };
      return card({ kind: "draft_message", channelId: channel.id, title: channel.name.slice(0, 300), text: found.text.slice(0, 3500) });
    case "agreement": {
      const template = found.template === null ? null : (templates[found.template] ?? null);
      if (!template) notes.push("No template of the firm's is for this, so it starts blank.");
      return card({ kind: "start_agreement", title: found.text.slice(0, 200), on, template });
    }
  }
}

/** The cards for what was found, and what can't be made from here. */
export function cardsFor(found: Extract<FoundHandOn, { status: "found" }>, context: HandOnContext): Extract<HandOn, { status: "handed" }> {
  const all = found.items.map((it) => item(it, context));
  return {
    status: "handed",
    items: all.flatMap((x) => ("cant" in x ? [] : [x])),
    cant: [...new Set(all.flatMap((x) => ("cant" in x ? [x.cant] : [])))],
    dropped: found.dropped,
    ...(found.full ? { full: true as const } : {}),
    people: context.people.map(({ id, name }) => ({ id, name })),
  };
}
