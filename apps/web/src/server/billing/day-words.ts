import "server-only";
import { workThatFits, type DayWork } from "@spector/brain";
import { addDays, DAY_WORDS_THINGS, dayKey, zonedTime, type DayThing, type DayWordsKept } from "@spector/core";
import { passagesOf, type DocJSON } from "@spector/core/docs";
import { noteBlocks, noteLines } from "@spector/core/meetings";
import type { Queryable } from "@spector/db";
import { stretches } from "@/server/ai/records";
import { row, rows } from "@/server/sql";
import type { Viewer } from "@/server/viewer";
import { dayTimeOn } from "./day";

/*
 * What a person's things on one matter on a day hold, for Spector to write their time's descriptions from (M5, Slice 6c;
 * the feature is packages/brain/src/features/invoices/day-words.ts). It's the day of day.ts, read again as the person
 * asking, and of it only what everyone who reads the matter's time can open: never a private event, a meeting made from
 * one, or a private note.
 */

export interface DayWorkGiven extends DayWork {
  id: string;
  /** Its text was longer than is read of one thing. */
  cut: boolean;
}
export interface DayWorkFound {
  matterId: string;
  clientId: string;
  matter: string;
  client: string;
  work: DayWorkGiven[];
  /** What isn't read, and why. */
  kept: { key: string; kept: DayWordsKept }[];
}

/** Those of these events and meetings that not everyone on the matter can open. */
async function privateOf(q: Queryable, things: readonly DayThing[]): Promise<Set<string>> {
  const ids = (kind: DayThing["kind"]) => things.filter((t) => t.kind === kind).map((t) => t.id);
  const found = await rows<{ key: string }>(
    q,
    `select 'event:' || e.id as key from public.events e where e.id = any($1::uuid[]) and e.visibility <> 'default'
     union all
     select 'meeting:' || s.id from public.meeting_sessions s join public.events e on e.id = s.event_id where s.id = any($2::uuid[]) and e.visibility <> 'default'`,
    [ids("event"), ids("meeting")],
  );
  return new Set(found.map((f) => f.key));
}

/** A meeting's shared notes, as they stand: what was crossed out isn't read, and a private note never is. */
async function notesOf(q: Queryable, meetings: readonly string[]): Promise<Map<string, string>> {
  const notes = await rows<{ id: string; body: string; doc: object | null }>(
    q,
    "select n.session_id::text as id, n.body, n.doc from public.meeting_notes n where n.session_id = any($1::uuid[]) and n.visibility = 'matter' order by n.created_at, n.id",
    [meetings],
  );
  const out = new Map<string, string>();
  for (const n of notes) {
    const lines = noteLines(noteBlocks(n)).filter((l) => !l.crossed).map((l) => l.stands ?? l.text);
    out.set(n.id, [out.get(n.id), ...lines].filter(Boolean).join("\n"));
  }
  return out;
}

/** The longest document compared, in characters: past it, nothing is said of what changed. */
const DOCUMENT_MAX = 300_000;
const SUGGESTED = `'"type": ?"(insertion|deletion)"'`;

interface Saved {
  text: string;
  /** Only when something in either of the two is suggested. */
  content: DocJSON | null;
}
/** A version's lines, with what was suggested in as its writer put it. */
const linesOf = ({ text, content }: Saved): string[] =>
  (content ? passagesOf(content).flatMap((p) => [p.runs, ...p.notes].map((runs) => runs.filter((r) => r.change !== "removed").map((r) => r.text).join(""))) : text.split("\n")).map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean);

/**
 * What the person wrote in a document between two times: the lines of theirs that the save before didn't have. A
 * colleague may have saved in between, so each stretch of the person's own saves is set beside what it started from.
 */
async function writtenIn(q: Queryable, document: string, me: string, from: string, to: string): Promise<{ text: string; started: boolean }> {
  const saves = await rows<{ id: string; mine: boolean; before: string | null }>(
    q,
    `select v.id::text as id, v.author_id is not distinct from $2::uuid and v.saved_at >= $3 and v.started_at < $4 as mine,
            lag(v.id::text) over (order by v.saved_at, v.id) as before
     from public.document_versions v where v.document_id = $1 order by v.saved_at, v.id`,
    [document, me, from, to],
  );
  const stretchesOfMine: { from: string | null; to: string }[] = [];
  saves.forEach((s, i) => {
    if (!s.mine) return;
    if (i > 0 && saves[i - 1]!.mine) stretchesOfMine.at(-1)!.to = s.id;
    else stretchesOfMine.push({ from: s.before, to: s.id });
  });
  const wrote = new Set<string>();
  let last: Set<string> | null = null;
  for (const s of stretchesOfMine) {
    const pair = await row<{ text: string; content: DocJSON | null; beforeText: string | null; beforeContent: DocJSON | null }>(
      q,
      `select v.body_text as text, case when x.marked then v.content end as content, b.body_text as "beforeText", case when x.marked then b.content end as "beforeContent"
       from public.document_versions v left join public.document_versions b on b.id = $2
       cross join lateral (select v.content::text ~ ${SUGGESTED} or coalesce(b.content::text ~ ${SUGGESTED}, false) as marked) x
       where v.id = $1 and length(v.body_text) <= ${DOCUMENT_MAX}`,
      [s.to, s.from],
    );
    if (!pair) continue;
    const before = new Set(pair.beforeText === null ? [] : linesOf({ text: pair.beforeText, content: pair.beforeContent }));
    const after = linesOf(pair);
    for (const line of after) if (!before.has(line)) wrote.add(line);
    last = new Set(after);
  }
  // What they took out again that day isn't what they wrote.
  return { text: [...wrote].filter((l) => last?.has(l)).join("\n"), started: stretchesOfMine[0]?.from === null };
}

/** What was typed about a call, or a task's own details. */
async function typedOf(q: Queryable, things: readonly DayThing[]): Promise<Map<string, string>> {
  const ids = (kind: DayThing["kind"]) => things.filter((t) => t.kind === kind).map((t) => t.id);
  const found = await rows<{ key: string; text: string }>(
    q,
    `select 'activity:' || a.id as key, a.body as text from public.activities a where a.id = any($1::uuid[])
     union all
     select 'task:' || t.id, coalesce(t.notes, '') from public.tasks t where t.id = any($2::uuid[])`,
    [ids("activity"), ids("task")],
  );
  return new Map(found.map((f) => [f.key, f.text]));
}

const DID: Partial<Record<DayThing["kind"], string>> = { meeting: "attended it", event: "attended it", task: "finished it" };

/** Null when none of these are in the person's day on this matter any more, or they can't open it. */
export async function dayWorkOn(q: Queryable, viewer: Pick<Viewer, "id" | "firm">, ask: { day: string; matterId: string; things: readonly string[] }): Promise<DayWorkFound | null> {
  const day = await dayTimeOn(q, viewer, ask.day);
  const wanted = new Set(ask.things);
  const things = day?.things.filter((t) => t.matterId === ask.matterId && wanted.has(dayKey(t))) ?? [];
  const filed = things.length ? await row<{ clientId: string; matter: string; client: string }>(q, `select m.client_id::text as "clientId", m.name as matter, c.name as client from public.matters m join public.clients c on c.id = m.client_id where m.id = $1`, [ask.matterId]) : null;
  if (!filed) return null;

  const hidden = await privateOf(q, things);
  const open = things.filter((t) => !hidden.has(dayKey(t)));
  const read = open.slice(0, DAY_WORDS_THINGS);
  const [notes, typed] = [await notesOf(q, read.filter((t) => t.kind === "meeting").map((t) => t.id)), await typedOf(q, read)];
  const { timezone } = viewer.firm;
  const [from, to] = [zonedTime(ask.day, "00:00", timezone), zonedTime(addDays(ask.day, 1), "00:00", timezone)];
  const work: DayWorkGiven[] = [];
  for (const t of read) {
    const key = dayKey(t);
    const wrote = t.kind === "document" ? await writtenIn(q, t.id, viewer.id, from, to) : null;
    const did = wrote ? (wrote.started ? "started it that day" : "changed it that day") : (DID[t.kind] ?? "");
    work.push({ key, id: t.id, kind: t.kind, what: t.what, name: t.title, did, first: t.words, ...workThatFits(wrote?.text ?? notes.get(t.id) ?? typed.get(key) ?? "") });
  }
  return {
    matterId: ask.matterId,
    ...filed,
    work,
    kept: [...things.filter((t) => hidden.has(dayKey(t))).map((t) => ({ key: dayKey(t), kept: "private" as const })), ...open.slice(DAY_WORDS_THINGS).map((t) => ({ key: dayKey(t), kept: "left" as const }))],
  };
}

/** Capitalized words together, which a name may be in. */
const RUN = /(?<![\p{L}\p{N}])[\p{Lu}\p{N}][\p{L}\p{N}'’&.-]*(?:\s+(?:&\s+)?\p{Lu}[\p{L}\p{N}'’&.-]*)*/gu;
/** A word of a name without what the sentence put on it: "Halden's", "Halden,". */
const bare = (word: string) => word.replace(/[.,;:]+$/, "").replace(/['’]s?$/, "");

/**
 * Which of these descriptions name another client of the firm, by its name, how its name starts, or a name it's also
 * known by. This matter's own client and the parties on it may be named, whoever else's client they are, and so may the
 * firm's own people. Looked up as the person asking. The call itself drops a name that isn't in what it was given.
 */
export async function namesAnotherClient(q: Queryable, firmId: string, matterId: string, words: readonly string[]): Promise<boolean[]> {
  const colleagues = await rows<{ name: string }>(q, "select p.display_name as name from public.workspace_members w join public.profiles p on p.id = w.user_id where w.workspace_id = $1 and p.display_name like '% %'", [firmId]);
  const cut = words.map((w) => {
    // "Dana Okafor" is a colleague, and not the client whose name starts with Dana.
    const others = colleagues.reduce((left, { name }) => left.replaceAll(name, "·"), w);
    const runs = (others.match(RUN) ?? []).map((run) => run.split(/\s+/).map(bare));
    return [...new Set(runs.flatMap((parts) => stretches(parts).map((s) => parts.slice(...s).join(" "))))];
  });
  const asked = [...new Set(cut.flat())];
  if (!asked.length) return words.map(() => false);
  const folded = new Map((await rows<{ asked: string; f: string }>(q, "select asked, private.fold(asked) as f from unnest($1::text[]) as asked", [asked])).map((n) => [n.asked, n.f]));
  const names = [...new Set(folded.values())].filter(Boolean);
  // Compared with nothing but ^@ on what's folded already, as records.ts does: then the names are matched before anyone's rights are checked.
  const known = await rows<{ id: string; name: string }>(
    q,
    `select c.id::text as id, c.name_folded as name from public.clients c where c.workspace_id = $1 and c.deleted_at is null and c.name_folded ^@ any($2::text[])
     union all
     select a.client_id::text, a.alias_folded from public.name_aliases a where a.workspace_id = $1 and a.client_id is not null and a.alias_folded ^@ any($2::text[])`,
    [firmId, names],
  );
  const ours = await rows<{ id: string | null; name: string | null }>(
    q,
    `select m.client_id::text as id, c.name_folded as name from public.matters m join public.clients c on c.id = m.client_id where m.id = $1
     union all
     select p.client_id::text, coalesce(private.fold(p.organization), pe.name_folded) from public.matter_parties p left join public.people pe on pe.id = p.person_id where p.matter_id = $1`,
    [matterId],
  );
  const own = new Set(ours.map((o) => o.id));
  const starts = (name: string | null, f: string) => name !== null && name.startsWith(f) && !/^[\p{L}\p{N}]/u.test(name.slice(f.length));
  const isAnother = (f: string) => known.some((c) => starts(c.name, f)) && !known.some((c) => own.has(c.id) && starts(c.name, f)) && !ours.some((o) => starts(o.name, f));
  return cut.map((all) => all.some((name) => isAnother(folded.get(name)!)));
}
