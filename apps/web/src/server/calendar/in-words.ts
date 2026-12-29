import "server-only";
import type { FoundInWords } from "@spector/brain";
import { eventInWords, matterWords, slotInWords, type EventInWords, type MatterNames, type Slot, type WordsKind } from "@spector/core";
import { sameWork } from "@spector/core/docs";
import type { SpectorDb } from "@spector/db";
import type { Member } from "@/lib/member";
import { row, rows } from "@/server/sql";

/*
 * An event in words (Calendar's AI, part 1): the words a model found in a line, looked up in what the person who typed
 * it can open. What they come to is worked out in core (calendar/in-words.ts). Nothing here writes.
 */

/** As many matters as are looked through. More share the words only when they say nothing of which. */
const MATTERS = 200;

/** What a matter is looked for among: all of them, one client's, or the one the event is on. */
type Among = { clientId?: string | null; matterId?: string | null };

/** The matters that share a word with these, by name, number or client. */
async function mattersNamed(db: SpectorDb, { userId, firmId }: Pick<Member, "userId" | "firmId">, words: string, { clientId = null, matterId = null }: Among): Promise<MatterNames[]> {
  const said = matterWords(words);
  if (!said.length) return [];
  const found = await db.asMember(userId, (q) =>
    rows<{ id: string; name: string; number: string; client_name: string; also: string[] | null; closed: boolean }>(
      q,
      `with near as (
         select m.id, m.name, m.number, m.updated_at, m.status = 'closed' as closed, c.name as client_name, c.name_folded, m.search_text,
           (select array_agg(a.alias) from public.name_aliases a where a.client_id = c.id) as also,
           (select string_agg(a.alias_folded, ' ') from public.name_aliases a where a.client_id = c.id) as also_folded
         from public.matters m join public.clients c on c.id = m.client_id
         where m.workspace_id = $1 and m.deleted_at is null and c.deleted_at is null and ($3::uuid is null or c.id = $3) and ($4::uuid is null or m.id = $4)
       ), scored as (
         select near.*, (select count(*) from unnest($2::text[]) w where position(w in near.search_text || ' ' || near.name_folded || ' ' || coalesce(near.also_folded, '')) > 0) as shared from near
       )
       select id, name, number, client_name, also, closed from scored where shared > 0 order by shared desc, closed, updated_at desc, id limit ${MATTERS}`,
      [firmId, said, clientId, matterId],
    ),
  );
  return found.map(({ client_name, also, ...m }) => ({ ...m, clientName: client_name, also: also ?? [] }));
}

/** The client of a matter the person can open, or null. */
export async function matterClient(db: SpectorDb, { userId, firmId }: Pick<Member, "userId" | "firmId">, matterId: string): Promise<string | null> {
  const its = await db.asMember(userId, (q) => row<{ client_id: string }>(q, "select client_id from public.matters where workspace_id = $1 and id = $2 and deleted_at is null", [firmId, matterId]));
  return its?.client_id ?? null;
}

/** Whether this is a client the person can open. */
export async function canOpenClient(db: SpectorDb, { userId, firmId }: Pick<Member, "userId" | "firmId">, clientId: string): Promise<boolean> {
  return (await db.asMember(userId, (q) => row(q, "select 1 from public.clients where workspace_id = $1 and id = $2 and deleted_at is null", [firmId, clientId]))) !== null;
}

export interface InWordsContext {
  people: readonly { id: string; name: string }[];
  /** The matter the event is on already. */
  matterId: string | null;
  /** The client it's for, when it has no matter: only theirs are looked through. */
  clientId: string | null;
  /** The kind the person chose, which stays. */
  chose: WordsKind | null;
  /** Where it is on the grid now. */
  slot: Slot;
  now: Date;
  timeZone: string;
}

/** The event a line comes to, for the form. */
export async function eventFor(db: SpectorDb, member: Pick<Member, "userId" | "firmId">, found: Extract<FoundInWords, { status: "found" }>, { people, matterId, clientId, chose, slot, now, timeZone }: InWordsContext): Promise<EventInWords> {
  const { userId, firmId } = member;
  const matters = found.about ? await mattersNamed(db, member, found.about, { matterId, clientId: matterId ? null : clientId }) : [];
  const event = eventInWords(found, { people, me: userId, matters, on: matterId, chose, now, timeZone });
  // One like it on the same day, on the matter or their own calendar.
  const { day } = slotInWords(event, slot);
  const there = await db.asMember(userId, (q) =>
    rows<{ title: string }>(
      q,
      `select title from public.events
       where workspace_id = $1 and deleted_at is null and (organizer_id = $2 or matter_id = $3) and coalesce(start_date, (starts_at at time zone $4)::date) = $5::date
       order by created_at limit 100`,
      [firmId, userId, matterId ?? event.matter?.id ?? null, timeZone, day],
    ),
  );
  const like = there.find((e) => sameWork(e.title, event.title));
  return like ? { ...event, notes: [...event.notes, `“${like.title}” is already on the calendar that day.`] } : event;
}
