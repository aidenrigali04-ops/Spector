import "server-only";
import type { ReaderName, ReadRow, ReadScope, ScopedRead } from "@spector/core";
import { noteConversationReads, readScoped, type Actor, type SpectorDb } from "@spector/db";
import { recordsOfClientsWhoDeclinedAi } from "@/server/ai/consent";
import { composerNamesOn } from "@/server/composer/names";

/*
 * What the firm's own records say about the clients and matters a question is about (chat actions, slice 1; owner,
 * 2026-12-27). A chat answer used to see its matter's facts and record pages and nothing else: not the calendar,
 * the agreements, the documents, the tasks or the notes. Here the question's clients and matters are found (the
 * chat's own matter, the names chosen in the box, and names written out in the words), and each is read through the
 * scoped readers (packages/db/src/repo/readers.ts): as the member, under row-level security, never writing, and
 * keeping what must stay on its matter there. What they give is handed to the answer as `named` lines: data, never
 * instructions and never a legal source.
 *
 * Nothing here calls a model, and nothing here changes a record. A read that fails costs the answer those lines,
 * never the turn. What the lines are of is given with them (`read`), for the chat to record before they are used
 * (`noteConversationReads`): a chat shared with someone is read by them only while they can read all of it.
 */

type Named = { name: string; is: string }[];

/** The firm's lines for an answer, and the clients and matters they are of. */
export interface FirmContext {
  lines: Named;
  read: { clients: string[]; matters: string[] };
}

/** The sections read, in the order they are said. A matter's record pages have their own search (`withRecords`). */
const READERS: readonly ReaderName[] = ["client", "matter", "calendar", "tasks", "agreements", "docs", "activity"];
const SAID: Record<ReaderName, string> = {
  client: "client",
  matter: "matters",
  calendar: "calendar, next 60 days",
  tasks: "tasks",
  agreements: "agreements",
  docs: "documents",
  activity: "notes, calls and meetings",
  records: "records",
};
/** How many clients and matters one question reads, rows a section gives, and letters a section and the whole may say. */
export const SCOPES_MAX = 3;
const ROWS_MAX = 8;
const SECTION_MAX = 1_400;
export const FIRM_CONTEXT_MAX = 9_000;
const CALENDAR_DAYS = 60;

const str = (v: unknown): string | null => (typeof v === "string" && v.trim() !== "" ? v.trim() : null);
const cut = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s);
const words = (s: string) => s.replaceAll("_", " ");

/** A moment as the firm reads it: "Mon, Dec 28, 2026, 2:00 PM". */
function when(iso: string | null, zone: string, dateOnly = false): string | null {
  if (!iso) return null;
  const at = new Date(dateOnly ? `${iso}T12:00:00Z` : iso);
  if (Number.isNaN(at.getTime())) return null;
  return new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
    ...(dateOnly ? { timeZone: "UTC" } : { hour: "numeric", minute: "2-digit", timeZone: zone }),
  }).format(at);
}

/** One row, in a line. Null: nothing worth saying (a busy block names no event). */
export function rowLine(reader: ReaderName, row: ReadRow, zone: string): string | null {
  const v = row.value;
  const join = (...parts: (string | null | false | undefined)[]) => parts.filter((p): p is string => typeof p === "string" && p !== "").join(", ");
  switch (reader) {
    case "client":
      return join(str(v.name), str(v.kind) && `${words(str(v.kind)!)} client`, str(v.status) && `status ${words(str(v.status)!)}`, str(v.practiceArea));
    case "matter":
      return join(
        [str(v.number), str(v.name)].filter(Boolean).join(" "),
        str(v.status) && `status ${words(str(v.status)!)}`,
        str(v.practiceArea),
        str(v.jurisdiction),
        str(v.leadName) && `lead ${str(v.leadName)}`,
        str(v.openedOn) && `opened ${when(str(v.openedOn), zone, true)}`,
      );
    case "calendar": {
      if (v.busyOnly === true) return null;
      const start = v.allDay === true ? when(str(v.startDate), zone, true) : when(str(v.startsAt), zone);
      const end = v.allDay === true ? null : when(str(v.endsAt), zone);
      return join(
        `${words(str(v.kind) ?? "event")}: ${str(v.title) ?? "untitled"}`,
        start && (end ? `${start} to ${end}` : v.allDay === true ? `${start}, all day` : start),
        str(v.location) && `at ${str(v.location)}`,
        str(v.organizerName) && `organized by ${str(v.organizerName)}`,
        str(v.responsibleName) && `responsible: ${str(v.responsibleName)}`,
        str(v.doneAt) && "marked done",
        str(v.recurrence) && "repeats (this is its first time)",
        v.private === true && "private",
      );
    }
    case "tasks":
      return join(
        str(v.title),
        str(v.completedAt) ? `done ${when(str(v.completedAt), zone)}` : "open",
        str(v.dueAt) && `due ${when(str(v.dueAt), zone)}`,
        str(v.assigneeName) && `assigned to ${str(v.assigneeName)}`,
        str(v.notes) && cut(str(v.notes)!, 160),
      );
    case "agreements":
      return join(
        str(v.title),
        str(v.status) && `status ${words(str(v.status)!)}`,
        str(v.sentAt) && `sent ${when(str(v.sentAt), zone)}`,
        str(v.completedAt) && `completed ${when(str(v.completedAt), zone)}`,
        str(v.updatedAt) && `last changed ${when(str(v.updatedAt), zone)}`,
      );
    case "docs":
      return join(str(v.title), str(v.ownerName) && `by ${str(v.ownerName)}`, str(v.updatedAt) && `last changed ${when(str(v.updatedAt), zone)}`);
    case "activity":
      return join(
        `${words(str(v.kind) ?? "note")}${str(v.title) ? `: ${str(v.title)}` : ""}`,
        str(v.occurredAt) && when(str(v.occurredAt), zone),
        v.role === "communication_preference" && "how the client likes to be reached",
        str(v.body) && cut(str(v.body)!.replace(/\s+/g, " "), 240),
      );
    default:
      return null;
  }
}

/** A read, as the lines the answer is given: one per section that has something, named for the client or matter. */
export function scopedLines(read: ScopedRead, label: string, zone: string): Named {
  if (read.status === "not_found") return [];
  const out: Named = [];
  for (const reader of READERS) {
    const section = read.sections[reader];
    if (!section || section.status !== "ok") continue;
    const lines = section.rows.slice(0, ROWS_MAX).flatMap((row) => rowLine(reader, row, zone) ?? []);
    if (lines.length === 0) continue;
    const more = section.rows.length > ROWS_MAX || section.nextCursor !== null || section.truncated;
    out.push({ name: `${label}, ${SAID[reader]}`, is: cut(`${lines.join("; ")}${more ? "; and more not listed here" : ""}`, SECTION_MAX) });
  }
  return out;
}

/** Names written out in the words: runs of capitalised words ("Bellhaven Marine", "Tim Reyes"), longest first. */
export function namesWritten(question: string): string[] {
  const found = new Set<string>();
  // A word that only starts a sentence is no name; one that is, is found again with the word after it.
  const runs = question.match(/\b[A-Z][\p{L}\p{N}'&.-]*(?:\s+(?:&\s+)?[A-Z][\p{L}\p{N}'&.-]*){0,3}/gu) ?? [];
  for (const run of runs) {
    const name = run.replace(/[.,;:!?]+$/, "").trim();
    if (name.length >= 3 && !STARTERS.has(name.toLowerCase())) found.add(name);
  }
  return [...found].sort((a, b) => b.length - a.length).slice(0, 4);
}
/** Words that start a sentence and aren't a name. */
export const STARTERS: ReadonlySet<string> = new Set(
  "the a an and but for what when where who why how which can could would should will did does do is are was were please tell show give find get make draft write send email schedule reschedule move change update check review summarize explain list remind bill i my our we you it this that these those monday tuesday wednesday thursday friday saturday sunday january february march april may june july august september october november december today tomorrow".split(" "),
);

/** What the answer is told of a name whose records it isn't given. */
export const DECLINED_IS = "may be a client who declined AI use, or a matter or a contact of theirs, so none of the firm's records on them are here. If the question is about them, say that Spector doesn't read their records";

export interface FirmAsk {
  /** The chat's own matter, if it is filed on one. */
  matterId: string | null;
  /** The clients and matters chosen in the box. */
  chips: readonly { kind: string; id?: string | null | undefined }[];
  /** The words of the question. */
  question: string;
  /** The firm's time zone (an IANA name); null: UTC. */
  timezone: string | null;
}

/**
 * The firm's records on what the question is about, as `named` lines. At most `SCOPES_MAX` clients and matters:
 * the chat's matter, then those chosen, then those written out. `read` names each client and matter a line is of: a
 * matter read's matter; a client read's client and the matters it lists.
 */
export async function firmContext(db: SpectorDb, member: Actor, ask: FirmAsk, now: () => Date = () => new Date()): Promise<FirmContext> {
  const zone = ask.timezone ?? "UTC";
  const scopes = new Map<string, { scope: ReadScope; label: string | null }>();
  /** `label`: the name written out that it was found by. */
  const add = (kind: "client" | "matter", id: string, label: string | null) => {
    if (scopes.size >= SCOPES_MAX || scopes.has(id)) return;
    scopes.set(id, { scope: kind === "matter" ? { matterId: id } : { clientId: id }, label });
  };
  if (ask.matterId) add("matter", ask.matterId, null);
  for (const chip of ask.chips) if ((chip.kind === "matter" || chip.kind === "client") && chip.id) add(chip.kind, chip.id, null);

  // Names written out, when there is room: a client or a matter by its name, or the client of a contact named.
  if (scopes.size < SCOPES_MAX) {
    try {
      const viewer = { id: member.userId, firm: { id: member.firmId } };
      for (const name of namesWritten(ask.question)) {
        if (scopes.size >= SCOPES_MAX) break;
        const { entries } = await db.asMember(member.userId, (q) => composerNamesOn(q, viewer, name));
        for (const e of entries) {
          if (e.kind === "matter") add("matter", e.id, name);
          else if (e.kind === "client") add("client", e.id, name);
          else if (e.kind === "person" && !e.member && e.clientId) add("client", e.clientId, name);
        }
      }
    } catch (err) {
      console.error("A chat couldn't look up the names in a question", err instanceof Error ? err.message : "unknown");
    }
  }

  const out: Named = [];
  const clients = new Set<string>();
  const matters = new Set<string>();
  const done = (): FirmContext => ({ lines: out, read: { clients: [...clients], matters: [...matters] } });
  // A client who declined AI use: nothing of theirs is read, and the answer is told so, by the words of the question only.
  let declined: Set<string>;
  try {
    declined = await recordsOfClientsWhoDeclinedAi(db, member.firmId, [...scopes.keys()]);
  } catch (err) {
    // Not knowing isn't a yes: nothing is read.
    console.error("A chat couldn't read the clients' choices on AI use", err instanceof Error ? err.message : "unknown");
    return done();
  }
  for (const id of declined) {
    const label = scopes.get(id)?.label;
    if (label && !out.some((l) => l.name === label)) out.push({ name: label, is: DECLINED_IS });
    scopes.delete(id);
  }
  let size = 0;
  for (const { scope } of scopes.values()) {
    let read: ScopedRead;
    try {
      read = await readScoped(db, member, scope, { readers: READERS, limit: ROWS_MAX, days: CALENDAR_DAYS, now });
    } catch (err) {
      console.error("A chat couldn't read the firm's records", err instanceof Error ? err.message : "unknown");
      continue;
    }
    if (read.status === "not_found") continue;
    const lines = scopedLines(read, labelOf(read), zone);
    if (lines.length === 0) continue;
    for (const id of readOf(read)) (id.kind === "client" ? clients : matters).add(id.id);
    for (const line of lines) {
      size += line.name.length + line.is.length;
      if (size > FIRM_CONTEXT_MAX) return done();
      out.push(line);
    }
  }
  return done();
}

/**
 * The firm's lines for an answer in chat `conversationId`, given only once what they are of is recorded with the chat
 * (`noteConversationReads`). When it can't be recorded the answer goes without them: a chat shared with someone must
 * never show them what it read that they can't read.
 */
export async function firmLinesForChat(db: SpectorDb, member: Actor, conversationId: string, ask: FirmAsk, now?: () => Date): Promise<Named> {
  const { lines, read } = await firmContext(db, member, ask, now);
  if (lines.length === 0) return [];
  try {
    await noteConversationReads(db, member, conversationId, read);
  } catch (err) {
    console.error("A chat couldn't record what its answer read", err instanceof Error ? err.message : "unknown");
    return [];
  }
  return lines;
}

/** The clients and matters a read's lines are of: a matter read's matter; a client read's client and the matters it lists. */
export function readOf(read: Exclude<ScopedRead, { status: "not_found" }>): { kind: "client" | "matter"; id: string }[] {
  if (read.scope.kind === "matter") return read.scope.matterId ? [{ kind: "matter", id: read.scope.matterId }] : [];
  const listed = read.sections.matter;
  return [
    { kind: "client", id: read.scope.clientId },
    ...(listed && listed.status === "ok" ? listed.rows.map((r) => ({ kind: "matter" as const, id: r.source.id })) : []),
  ];
}

/** What a read is of, by its own name: "Matter 2026-0001 Bellhaven contract dispute", "Client Bellhaven Marine Supply Inc.". */
function labelOf(read: Exclude<ScopedRead, { status: "not_found" }>): string {
  const first = (reader: ReaderName) => {
    const s = read.sections[reader];
    return s && s.status === "ok" ? s.rows[0]?.value : undefined;
  };
  if (read.scope.kind === "matter") {
    const m = first("matter");
    return `Matter ${[str(m?.number), str(m?.name)].filter(Boolean).join(" ") || "of this chat"}`;
  }
  return `Client ${str(first("client")?.name) ?? "named here"}`;
}
