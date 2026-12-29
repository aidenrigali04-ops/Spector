import "server-only";
import type { ReaderName, ScopedRead } from "@spector/core";
import { listFacts, listMatterNames, readScoped, searchRecordPages, type FactRow, type MatterName, type RecordPageHit } from "@spector/db";
import { buildDemo } from "@/components/try/data";
import { memberName } from "@/components/try/data/people";
import { docText } from "@/components/try/markup";
import type { Demo } from "@/components/try/types";
import { firmDbFromEnv } from "@/lib/db";
import { matterClientDeclinedAi, mattersWhoseClientDeclinedAi } from "@/server/ai/consent";
import { clip, type MatterChoice, type MatterContext, type MatterContextDeps, type MatterSource } from "./matter-context";

type Env = Record<string, string | undefined>;

/** The sample matter a demo link opens: the one `/try` is built around. */
export const SAMPLE_MATTER_ID = "coastline";
const PASSAGE_MAX = 5;
const ROWS = 25;
/** The most facts returned: a fact sheet can be long, and the answer has to fit in an assistant's result. */
const FACTS_MAX = 40;
/** The most matters a name is matched against. */
const MATTERS_MAX = 500;
/** How far ahead dates are read (the calendar reader's most). */
const DAYS_AHEAD = 62;

/** An agreement's terms worth returning: what was agreed, not the names and dates the matter already gives. */
const TERM_KEYS = /^(Fee|Engagement|Nda|Terms)\./;
const PARTIES_GAP = "Parties and opposing counsel: not read by this tool yet. Ask the lawyer.";
const MEETINGS_GAP = "Meeting notes: not read by this tool yet.";
const DOC_TEXT_GAP = "The text of documents: only titles are listed. Ask the lawyer to paste the part you need.";

type Value = Record<string, unknown>;
const str = (v: unknown): string | null => (typeof v === "string" && v ? v : null);
const day = (v: unknown): string | null => str(v)?.slice(0, 10) ?? null;

/** A timed event's day and time where it happens: an evening hearing is not on the next day. */
function when(startsAt: unknown, timeZone: unknown): { on: string; time: string } | null {
  const at = str(startsAt) ? new Date(str(startsAt)!) : null;
  if (!at || Number.isNaN(at.getTime())) return null;
  const zone = (z: string) => {
    const part = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-CA", { timeZone: z, ...o }).format(at);
    return { on: part({ year: "numeric", month: "2-digit", day: "2-digit" }), time: `${part({ hour: "2-digit", minute: "2-digit", hourCycle: "h23" })} ${z}` };
  };
  try {
    return zone(str(timeZone) ?? "UTC");
  } catch {
    return zone("UTC");
  }
}

const READER_WORDS: Partial<Record<ReaderName, string>> = { activity: "Notes", calendar: "Dates", agreements: "Agreements", records: "Records", docs: "Documents" };
const READERS = Object.keys(READER_WORDS) as ReaderName[];

/** A member's matter, from what the readers gave. Every reader that failed, was cut short or is not read is named. */
export function memberContext(
  matter: MatterName,
  read: Exclude<ScopedRead, { status: "not_found" }>,
  facts: FactRow[] | null,
  hits: RecordPageHit[] | null,
): MatterContext {
  const gaps: string[] = [];
  const rows = (reader: ReaderName): Value[] => {
    const s = read.sections[reader];
    const word = READER_WORDS[reader] ?? reader;
    if (!s || s.status === "unavailable") {
      gaps.push(`${word}: could not be read right now.`);
      return [];
    }
    if (s.status === "empty") return [];
    if (s.nextCursor || s.truncated) gaps.push(`${word}: there are more than the ${s.rows.length} listed here.`);
    return s.rows.map((r) => r.value);
  };
  if (facts === null) gaps.push("Fact sheet: could not be read right now.");
  else if (facts.length > FACTS_MAX) gaps.push(`Fact sheet: there are ${facts.length} facts; the first ${FACTS_MAX} are listed here.`);
  if (hits === null) gaps.push("The record: could not be searched right now.");

  const records = rows("records").map((v) => ({
    title: String(v.name ?? "Record"),
    detail: ["record", str(v.kind), v.pageCount ? `${String(v.pageCount)} pages` : null, day(v.documentDate) ? `dated ${day(v.documentDate)}` : null, v.status === "ready" ? null : "not read yet"].filter(Boolean).join(", "),
  }));
  const docs = rows("docs").map((v) => ({
    title: String(v.title ?? "Untitled"),
    detail: ["document", str(v.ownerName) ? `by ${str(v.ownerName)}` : null, day(v.updatedAt) ? `updated ${day(v.updatedAt)}` : null].filter(Boolean).join(", "),
  }));
  if (docs.length > 0) gaps.push(DOC_TEXT_GAP);
  gaps.push(PARTIES_GAP, MEETINGS_GAP);

  return {
    sample: false,
    matter: { id: matter.id, name: matter.name, number: matter.number, clientName: matter.clientName, status: matter.status, practiceArea: matter.practiceArea, jurisdiction: matter.jurisdiction, summary: null },
    parties: [],
    facts: (facts ?? []).slice(0, FACTS_MAX).map((f) => ({
      label: f.label,
      value: f.value,
      source: [f.classification.replace(/_/g, " "), f.sourceQuote ? `"${clip(f.sourceQuote, 240)}"` : `approved by ${f.approvedByName}`].join("; "),
    })),
    documents: [...docs, ...records],
    agreements: rows("agreements").map((v) => ({
      title: String(v.title ?? "Agreement"),
      detail: [str(v.status), day(v.completedAt) ? `completed ${day(v.completedAt)}` : day(v.sentAt) ? `sent ${day(v.sentAt)}` : null].filter(Boolean).join(", "),
      terms: [],
    })),
    dates: rows("calendar")
      // A deadline already marked done is not ahead.
      .filter((v) => v.busyOnly !== true && !v.doneAt)
      .map((v) => {
        const timed = v.allDay === true || day(v.startDate) ? null : when(v.startsAt, v.timeZone);
        return {
          on: day(v.startDate) ?? timed?.on ?? day(v.startsAt) ?? "",
          title: String(v.title ?? "Event"),
          kind: String(v.kind ?? "event"),
          note: [timed?.time, v.recurrence ? "repeats from this day" : null, str(v.location)].filter(Boolean).join(", ") || null,
        };
      })
      .sort((a, b) => a.on.localeCompare(b.on)),
    notes: rows("activity").map((v) => ({ on: day(v.occurredAt) ?? "", title: str(v.title) ?? String(v.kind ?? "note"), text: clip(String(v.body ?? "")) })),
    passages: (hits ?? []).slice(0, PASSAGE_MAX).map((h) => ({ file: h.fileName, page: h.pageNo, ...(h.quality === "typed" ? { typed: true } : {}), text: clip(h.text) })),
    gaps,
  };
}

/**
 * A member's firm, read as that member: what they cannot open is not listed and reads as not there. A matter whose
 * client declined AI use is marked in the list and isn't read.
 */
export function memberMatterSource(env: Env, member: { userId: string; firmId: string }): MatterSource {
  const open = async () => {
    const db = await firmDbFromEnv(env);
    if (!db) throw new Error("no firm database");
    return db;
  };
  return {
    list: async () => {
      const db = await open();
      const all = await listMatterNames(db, member, MATTERS_MAX);
      const declined = await mattersWhoseClientDeclinedAi(db, member.firmId, all.map((m) => m.id));
      return all.map(({ id, name, number, clientName, status }) => ({ id, name, number, clientName, status, ...(declined.has(id) ? { declined: true as const } : {}) }));
    },
    read: async (id, question) => {
      const db = await open();
      const matter = (await listMatterNames(db, member, MATTERS_MAX)).find((m) => m.id === id);
      if (!matter || (await matterClientDeclinedAi(db, member.firmId, id))) return null;
      const read = await readScoped(db, member, { matterId: id }, { readers: READERS, limit: ROWS, days: DAYS_AHEAD });
      if (read.status === "not_found") return null;
      const [facts, hits] = await Promise.all([
        listFacts(db, member, id).catch(() => null),
        question ? searchRecordPages(db, member, id, question, PASSAGE_MAX).catch(() => null) : Promise.resolve([] as RecordPageHit[]),
      ]);
      return memberContext(matter, read, facts, hits);
    },
  };
}

const words = (s: string) => [...new Set(s.toLowerCase().match(/[a-z0-9]{4,}/g) ?? [])];

/** The sample's paragraphs that share the most words with the question. */
function samplePassages(d: Demo, question: string): MatterContext["passages"] {
  const want = words(question);
  if (want.length === 0) return [];
  const found: { file: string; page: number; text: string; score: number }[] = [];
  for (const doc of d.docs.filter((x) => x.matter === SAMPLE_MATTER_ID)) {
    const pages = doc.pdf ? doc.pdf.pages : [doc.body];
    pages.forEach((page, i) => {
      for (const line of docText(page).split("\n")) {
        const low = line.toLowerCase();
        const score = want.filter((w) => low.includes(w)).length;
        if (score > 0 && line.length > 40) found.push({ file: doc.title, page: i + 1, text: clip(line), score });
      }
    });
  }
  return found.sort((a, b) => b.score - a.score).slice(0, PASSAGE_MAX).map(({ file, page, text }) => ({ file, page, text }));
}

/** The sample matter as a context. Pure: the same day gives the same answer. */
export function sampleContext(today: string, question: string | null): MatterContext | null {
  const d = buildDemo(today);
  const m = d.matters.find((x) => x.id === SAMPLE_MATTER_ID);
  if (!m) return null;
  const client = d.clients.find((c) => c.id === m.client);
  return {
    sample: true,
    matter: { id: m.id, name: m.name, number: m.number, clientName: client?.name ?? m.client, status: m.stage, practiceArea: m.area, jurisdiction: null, summary: m.summary },
    parties: [...(client ? [{ name: `${client.name} (${client.contact}, ${client.title})`, role: "Client" }] : []), ...m.other],
    facts: [],
    documents: d.docs.filter((x) => x.matter === m.id).map((x) => ({ title: x.title, detail: `${x.kind}, ${x.status.toLowerCase()}, updated ${x.updated}` })),
    agreements: d.agreements
      .filter((a) => a.matter === m.id)
      .map((a) => ({ title: a.name, detail: `${a.status}, updated ${a.updated}`, terms: Object.entries(a.terms).filter(([k]) => TERM_KEYS.test(k)).map(([k, v]) => `${k}: ${v}`) })),
    dates: d.events
      .filter((e) => e.matter === m.id && e.day >= today && !e.done)
      .map((e) => ({ on: e.day, title: e.title, kind: e.kind, note: [e.where, e.notes].filter(Boolean).join(". ") || null }))
      .sort((a, b) => a.on.localeCompare(b.on)),
    // `only` is what the writer keeps from everyone else: it is never read here.
    notes: d.meetings
      .filter((x) => x.matter === m.id)
      .flatMap((x) => x.notes.map((n) => ({ on: x.on, title: `${x.title} (${x.via}, notes by ${memberName(x.by)}): ${n.heading}`, text: clip(n.text) }))),
    passages: question ? samplePassages(d, question) : [],
    gaps: ["Fact sheet: the sample matter has none. Its facts are in the summary, notes and documents above.", ...(question ? [] : ["The text of documents: ask a question to get the passages that bear on it."])],
  };
}

export function sampleMatterSource(today: () => string = () => new Date().toISOString().slice(0, 10)): MatterSource {
  const choice = (c: MatterContext): MatterChoice => ({ id: c.matter.id, name: c.matter.name, number: c.matter.number, clientName: c.matter.clientName, status: c.matter.status });
  return {
    list: async () => {
      const c = sampleContext(today(), null);
      return c ? [choice(c)] : [];
    },
    read: async (id, question) => (id === SAMPLE_MATTER_ID ? sampleContext(today(), question) : null),
  };
}

export function matterContextDepsFromEnv(env: Env): MatterContextDeps {
  return { member: (member) => memberMatterSource(env, member), sample: () => sampleMatterSource() };
}
