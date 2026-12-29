import "server-only";
import { DISPLAY_STATUS_LABELS, displayStatus, FACT_LABEL_WORDS, formatMoney, occurrences, parseRule, type InvoiceStatus, type Occurrence, type Series, type AiRecord, type AiRecordKind, type ReaderName, type ReadRow, type ReadScope } from "@spector/core";
import { money } from "@spector/core/agreements";
import { passagesOf, type DocJSON } from "@spector/core/docs";
import { noteBlocks, noteLines } from "@spector/core/meetings";
import { listFacts, listNegotiations, readScoped, searchRecordPages, type Actor, type Queryable, type SpectorDb } from "@spector/db";
import { seesBillingOn } from "@/server/billing/invoices";
import { unbilledOn } from "@/server/billing/time";
import { namesWritten, rowLine, STARTERS } from "@/server/chat/firm-context";
import { meetingsThatRefusedAi } from "@/server/meetings/ai-consent";
import { rows } from "@/server/sql";
import { bearing, stemsOf } from "./bearing";
import { clientsWhoDeclinedAi } from "./consent";

/*
 * The firm's records for an AI feature (docs/phases/ai-slices.md): what a document's, a conversation's or a meeting's
 * client and matter have on file, and the clients and matters the words name. Every product's AI reads them here.
 *
 * Everything is read as the person asking, under row-level security: a record behind a wall, a limited document or an
 * invoice they may not see is as absent as one that isn't there, and nothing says otherwise. A client who said no to
 * AI use is left out before anything of theirs is read. What couldn't be read is named in `notRead`. Never read:
 * a client's settlement instructions and counsel's notes on an offer, private meeting notes, the notes of a meeting where
 * someone said no to AI use, mail and messages.
 *
 * An answer that uses any of these is for the person who asked: others in a conversation may not be able to open them.
 * Nothing here calls a model, and nothing here changes a record.
 */

export interface RecordsAsk {
  /** What it's filed to, the closest first: a document's matter, else its client. A matter brings its client. */
  scopes: readonly ReadScope[];
  /** The question, or what to write: it names other clients and matters, and long texts are read where they bear on it. */
  words: string;
  /** The questions before it, the oldest first: "And when is it due?" names nobody, and means the client just asked about. */
  earlier?: readonly string[];
  /** Clients and matters they brought in themselves (@). */
  picks?: readonly ReadScope[];
  /** Documents they brought in, wherever they're filed: read first, and more of each. */
  documents?: readonly string[];
  /** What the person already has open: it isn't read as a record too. */
  except?: string;
}

/** The dates a repeating event has from now on, as many as are given; none for one that doesn't repeat, null when it's over. */
function nextDates(r: ReadRow, zone: string): Occurrence[] | null {
  const v = r.value;
  const rule = str(v.recurrence) ? parseRule(str(v.recurrence)!) : null;
  if (!rule) return [];
  const timeZone = str(v.timeZone) ?? zone;
  const series: Series =
    v.allDay === true
      ? { allDay: true, startDate: String(v.startDate), endDate: String(v.endDate), timeZone, rule }
      : { allDay: false, startsAt: String(v.startsAt), endsAt: String(v.endsAt), timeZone, rule };
  const now = Date.now();
  const skips = Array.isArray(v.skips) ? new Set(v.skips.map(String)) : undefined;
  const dates = occurrences(series, { from: new Date(now).toISOString(), to: new Date(now + DAYS_AHEAD * 86_400_000).toISOString(), timeZone: zone }, skips);
  return dates.length ? dates.slice(0, REPEATS) : null;
}

export interface FirmRecords {
  records: AiRecord[];
  /** What wasn't read, in sentences for the person. */
  notRead: string[];
  /** The clients the records are of. */
  clientIds: string[];
  /** The day it is at the firm, to read the dates by: "Monday, December 28, 2026". */
  today: string;
}

/** The most clients and matters one ask reads, and characters all of it, and all agreements or documents, may take. */
export const RECORD_SCOPES_MAX = 12;
export const RECORDS_MAX = 28_000;
const AGREEMENTS_MAX = 9_000;
const DOCUMENTS_MAX = 7_000;
const PICKED_MAX = 12_000;
/** The start of a document they brought in, when none of it holds the words. */
const PICKED_START = 1_500;
const MEETINGS_MAX = 4_000;
const NOTE_MAX = 700;
const PAGE_MAX = 900;
/** Letters of a long text looked through for what bears on the words. */
const TEXT_READ = 60_000;
/** Matters read of a client, when it's the client that's asked about: the latest that aren't closed. */
const CLIENT_MATTERS = 3;
const FACTS = 40;
const PEOPLE = 40;
const WORK_LINES = 12;
/** Dates given of an event that repeats. */
const REPEATS = 5;
const ROWS = 25;
const PAGES = 5;
const DAYS_AHEAD = 62;

interface Scope {
  kind: "client" | "matter";
  id: string;
  clientId: string;
  client: string;
  label: string;
  href: string;
  /** A client that's asked about itself, not only as whose matter it is: what it owes is read whichever matter it's on. */
  asked?: boolean;
}

const said = (s: string) => s.replaceAll("_", " ");
const cut = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s);
const flat = (s: string) => s.replace(/\s+/g, " ").trim();
const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
/** A draft or a void invoice asks nobody for money, whatever its total. */
const INVOICE_IS: Record<string, string> = { draft: "draft, not issued yet", void: "void, nothing is owed on it", uncollectible: "written off" };
/** Sentences of what there is: "Status: open. Court: Maine Superior." */
const facts = (all: Record<string, string | null | undefined>) =>
  Object.entries(all)
    .flatMap(([name, value]) => (value ? [`${name}: ${value.replace(/\.$/, "")}.`] : []))
    .join(" ");
/** A document's words without what's only suggested. */
const asItStands = (content: DocJSON) =>
  passagesOf(content)
    .flatMap((p) => [p.runs, ...p.notes].map((runs) => runs.filter((r) => r.change !== "added").map((r) => r.text).join("")))
    .filter((line) => line.trim())
    .join("\n");
const dayIn = (zone: string) => (at: string | null) => (at ? new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: /^\d{4}-\d{2}-\d{2}$/.test(at) ? "UTC" : zone }).format(new Date(at)) : null);

/**
 * The clients and matters the words name, of those the person can open: a client by its name or how it starts
 * ("Bellhaven" for Bellhaven Marine Supply), a contact by their whole name, a matter by its number or whole name. A
 * document is full of capitals ("Tenant", "Lease"), so half a match isn't one, and a name two clients share is asked about.
 */
async function namedIn(q: Queryable, firmId: string, texts: readonly string[]): Promise<{ scopes: ReadScope[]; unclear: string[] }> {
  const runs = texts.flatMap(namesWritten).map((run) => run.replace(/['’]s?$/, "").split(" "));
  const numbers = texts.flatMap((words) => words.match(/\b\d{4}-\d{3,}\b/g) ?? []);
  // "Compare Ridgeway" names Ridgeway: each stretch of a run is looked up, the longest first.
  const asked = [...new Set(runs.flatMap((parts) => stretches(parts).map((s) => parts.slice(...s).join(" "))))];
  if (!asked.length && !numbers.length) return { scopes: [], unclear: [] };
  const found: { asked: string; kind: "client" | "matter"; id: string; whole: boolean }[] = [];
  if (asked.length) {
    const folded = await rows<{ asked: string; f: string }>(q, "select asked, private.fold(asked) as f from unnest($1::text[]) as asked", [asked]);
    const names = [...new Set(folded.map((n) => n.f))];
    // Folded first, and compared with nothing but = and ^@: only then does Postgres match the names before it checks who may
    // read each row, and not every client of the firm. A row they can't read still isn't returned.
    const clients = await rows<{ id: string; name: string }>(q, "select c.id::text as id, c.name_folded as name from public.clients c where c.workspace_id = $1 and c.deleted_at is null and c.name_folded ^@ any($2::text[])", [firmId, names]);
    const people = await rows<{ id: string; name: string }>(q, "select p.client_id::text as id, p.name_folded as name from public.people p where p.workspace_id = $1 and p.deleted_at is null and p.client_id is not null and p.name_folded = any($2::text[])", [firmId, names]);
    const matters = await rows<{ id: string; name: string }>(q, "select m.id::text as id, m.name_folded as name from public.matters m where m.workspace_id = $1 and m.deleted_at is null and m.name_folded = any($2::text[])", [firmId, names]);
    for (const { asked: name, f } of folded) {
      for (const c of clients) if (c.name.startsWith(f) && !/^[a-z0-9]/.test(c.name.slice(f.length))) found.push({ asked: name, kind: "client", id: c.id, whole: c.name === f });
      for (const p of people) if (p.name === f) found.push({ asked: name, kind: "client", id: p.id, whole: true });
      for (const m of matters) if (m.name === f) found.push({ asked: name, kind: "matter", id: m.id, whole: true });
    }
  }
  if (numbers.length)
    found.push(...(await rows<(typeof found)[number]>(q, "select m.number as asked, 'matter' as kind, m.id::text as id, true as whole from public.matters m where m.workspace_id = $1 and m.deleted_at is null and m.number = any($2::text[])", [firmId, numbers])));

  const scopes: ReadScope[] = [];
  const unclear: string[] = [];
  /** What `name` is, if it's anything. */
  const settle = (name: string): boolean => {
    const all = [...new Map(found.filter((f) => f.asked === name).map((f) => [`${f.kind} ${f.id}`, f])).values()];
    const best = all.some((f) => f.whole) ? all.filter((f) => f.whole) : all;
    if (best.length === 1) scopes.push(best[0]!.kind === "client" ? { clientId: best[0]!.id } : { matterId: best[0]!.id });
    else if (best.length > 1 && !unclear.includes(name)) unclear.push(name);
    return best.length > 0;
  };
  for (const parts of runs) {
    const taken = new Set<number>();
    for (const [from, to] of stretches(parts)) {
      const places = Array.from({ length: to - from }, (_, i) => from + i);
      if (places.every((i) => !taken.has(i)) && settle(parts.slice(from, to).join(" "))) places.forEach((i) => taken.add(i));
    }
  }
  numbers.forEach(settle);
  return { scopes, unclear };
}

/** Every stretch of a run of capitalized words that may be a name, the longest first: not one that starts with "Compare the". */
function stretches(parts: readonly string[]): [number, number][] {
  const out: [number, number][] = [];
  for (let size = parts.length; size > 0; size--)
    for (let from = 0; from + size <= parts.length; from++) {
      const first = parts[from]!;
      if (!STARTERS.has(first.toLowerCase()) && (size > 1 || first.length > 2)) out.push([from, from + size]);
    }
  return out;
}

/** The clients and matters to read, as the person sees them. One they can't open isn't there. */
async function scopesOf(db: SpectorDb, member: Actor, ask: RecordsAsk): Promise<{ scopes: Scope[]; notes: string[]; zone: string }> {
  const lookedUp = await db
    .asMember(member.userId, async (q) => ({
      named: await namedIn(q, member.firmId, [ask.words]),
      // The latest first. A name two clients share was asked about when it was said.
      before: await namedIn(q, member.firmId, (ask.earlier ?? []).toReversed()),
    }))
    .catch((err: unknown) => {
      console.error("[spector] The names in a question couldn't be looked up:", err instanceof Error ? err.name : "unknown");
      return null;
    });
  const { named, before } = lookedUp ?? { named: { scopes: [], unclear: [] }, before: { scopes: [] } };
  return db.asMember(member.userId, async (q) => {
    const [firm] = await rows<{ zone: string }>(q, "select timezone as zone from public.workspaces where id = $1", [member.firmId]);
    const wanted = [...ask.scopes, ...(ask.picks ?? []), ...named.scopes, ...before.scopes];
    const clients = wanted.flatMap((s) => ("clientId" in s ? [s.clientId] : []));
    const matters = wanted.flatMap((s) => ("matterId" in s ? [s.matterId] : []));
    // A client that's asked about is asked about with its matters: its invoices and most of its file are theirs.
    const m = await rows<{ id: string; clientId: string; client: string; number: string | null; name: string; own: boolean; n: number }>(
      q,
      `select * from (
         select m.id::text as id, m.client_id::text as "clientId", c.name as client, m.number, m.name, m.id = any($2::uuid[]) as own,
                row_number() over (partition by m.client_id, m.id = any($2::uuid[]) order by m.status = 'open' desc, m.updated_at desc, m.id)::int as n
         from public.matters m join public.clients c on c.id = m.client_id and c.deleted_at is null
         where m.workspace_id = $1 and m.deleted_at is null and (m.id = any($2::uuid[]) or (m.client_id = any($3::uuid[]) and m.status <> 'closed'))
       ) x where own or n <= $4 + 1 order by n`,
      [member.firmId, matters, clients, CLIENT_MATTERS],
    );
    const c = await rows<{ id: string; name: string }>(q, "select id::text as id, name from public.clients where workspace_id = $1 and deleted_at is null and id = any($2::uuid[])", [
      member.firmId,
      [...clients, ...m.map((x) => x.clientId)],
    ]);
    const out = new Map<string, Scope>();
    const client = (id: string) => {
      const found = c.find((x) => x.id === id);
      if (found) out.set(id, { kind: "client", id, clientId: id, client: found.name, label: `Client ${found.name}`, href: `/clients/${id}`, asked: clients.includes(id) });
    };
    const matter = (x: (typeof m)[number]) => {
      out.set(x.id, { kind: "matter", id: x.id, clientId: x.clientId, client: x.client, label: `Matter ${[x.number, x.name].filter(Boolean).join(" ")}`, href: `/matters/${x.id}` });
      client(x.clientId);
    };
    const notes = named.unclear.map((name) => `More than one client or matter is called “${name}”. Say which one to read its records.`);
    if (!lookedUp) notes.push("Spector couldn't look up other clients and matters right now, so only this one's records were read.");
    // All that was asked for, then the matters the clients bring.
    for (const s of wanted) {
      if ("matterId" in s) m.filter((x) => x.id === s.matterId).forEach(matter);
      else client(s.clientId);
    }
    // Said alike whether it's gone, in the trash or behind a wall.
    if ((ask.picks ?? []).some((s) => !out.has("matterId" in s ? s.matterId : s.clientId))) notes.push("A client or matter you brought in isn't available any more, so it wasn't read.");
    for (const s of wanted) {
      if ("matterId" in s) continue;
      const theirs = m.filter((x) => x.clientId === s.clientId && !x.own);
      theirs.filter((x) => x.n <= CLIENT_MATTERS).forEach(matter);
      if (theirs.length > CLIENT_MATTERS) notes.push(`${theirs[0]!.client} has more matters than were read: only the latest ${CLIENT_MATTERS}. Name one to read it.`);
    }
    const all = [...out.values()];
    const over = all.slice(RECORD_SCOPES_MAX).map((s) => s.label);
    if (over.length) notes.push(`Only ${RECORD_SCOPES_MAX} clients and matters are read at once, so these weren't: ${over.join(", ")}.`);
    return { scopes: all.slice(0, RECORD_SCOPES_MAX), notes: [...new Set(notes)], zone: firm?.zone ?? "UTC" };
  });
}

interface DocumentRow {
  id: string;
  title: string;
  updated: string;
  text: string;
  long: boolean;
  /** Only when something in it is suggested. */
  content: DocJSON | null;
}
const DOCUMENT = `d.id::text as id, d.title, d.updated_at::text as updated, left(d.body_text, ${TEXT_READ}) as text, length(d.body_text) > ${TEXT_READ} as long,
  case when d.content::text ~ '"type": ?"(insertion|deletion)"' then d.content end as content`;
/** Its plain text has suggested words run into those they'd replace: read as it stands, and `SUGGESTED` says so. */
const standing = <T extends DocumentRow>(d: T): T => (d.content ? { ...d, text: asItStands(d.content).slice(0, TEXT_READ) } : d);
/** A meeting's shared note. `doc` only when something in it is crossed out: that no longer stands, and its plain text has it. */
interface NoteRow {
  body: string;
  doc: object | null;
}
const noteAsItStands = (n: NoteRow): string =>
  n.doc
    ? noteLines(noteBlocks(n))
        .filter((l) => !l.crossed)
        .map((l) => l.stands ?? l.text)
        .join("\n")
    : n.body;
const SUGGESTED = (d: DocumentRow) => (d.content ? "some are open, and aren't in this text" : null);

type Picked = DocumentRow & { clientId: string; client: string; of: string };

/** The documents they brought in, of those they can open. */
async function pickedDocuments(db: SpectorDb, member: Actor, ids: readonly string[]): Promise<Picked[]> {
  if (!ids.length) return [];
  const found = await db.asMember(member.userId, (q) =>
    rows<Picked>(
      q,
      `select ${DOCUMENT}, d.client_id::text as "clientId", c.name as client,
              case when m.id is null then 'Client ' || c.name else concat_ws(' ', 'Matter', m.number, m.name) end as of
       from public.documents d join public.clients c on c.id = d.client_id left join public.matters m on m.id = d.matter_id
       where d.workspace_id = $1 and d.deleted_at is null and d.id = any($2::uuid[]) order by array_position($2::uuid[], d.id)`,
      [member.firmId, ids],
    ),
  );
  return found.map(standing);
}

/** The firm's records that `ask` is about. A read that fails is named in `notRead`, and the rest still answer. */
export async function firmRecords(db: SpectorDb, member: Actor, ask: RecordsAsk): Promise<FirmRecords> {
  const { scopes: found, notes, zone } = await scopesOf(db, member, ask);
  const day = dayIn(zone);
  const today = new Intl.DateTimeFormat("en-US", { dateStyle: "full", timeZone: zone }).format(new Date());
  const notRead = new Set<string>(notes);
  // A document they brought in is read whoever's it is; the rest of that client's file isn't, for that.
  const wanted = [...new Set(ask.documents ?? [])].filter((id) => id !== ask.except);
  const picked = await pickedDocuments(db, member, wanted);
  if (picked.length < wanted.length) notRead.add("A document you brought in isn't available any more, so it wasn't read.");
  const declined = await clientsWhoDeclinedAi(db, member.firmId, [...found, ...picked].map((s) => s.clientId));
  for (const s of [...found, ...picked]) if (declined.has(s.clientId)) notRead.add(`${s.client} declined AI use, so Spector didn't read their records.`);
  const scopes = found.filter((s) => !declined.has(s.clientId));
  const brought = picked.filter((d) => !declined.has(d.clientId));
  if (!scopes.length && !brought.length) return { records: [], notRead: [...notRead], clientIds: [], today };

  const matters = scopes.filter((s) => s.kind === "matter");
  const clients = scopes.filter((s) => s.kind === "client");
  /** A record on a matter, or on a client and no matter: the scope it's of. */
  const of = (r: { clientId: string; matterId: string | null }) => scopes.find((s) => s.id === (r.matterId ?? r.clientId));
  const ids = [member.firmId, matters.map((s) => s.id), clients.map((s) => s.id)];
  const filed = (t: string) => `${t}.workspace_id = $1 and (${t}.matter_id = any($2::uuid[]) or (${t}.matter_id is null and ${t}.client_id = any($3::uuid[])))`;

  const records: AiRecord[] = [];
  const add = (kind: AiRecordKind, scope: Pick<Scope, "label"> | undefined, title: string, href: string, text: string) => {
    if (!scope || !text) return;
    const record = { kind, title: flat(title), of: scope.label, href, text };
    // A client's pinned note is on each of its matters too.
    if (!records.some((r) => r.kind === kind && r.title === record.title && r.text === text)) records.push(record);
  };
  const tried = async (what: string, read: () => Promise<void>) => {
    try {
      await read();
    } catch (err) {
      console.error(`[spector] ${what} couldn't be read for an AI feature:`, err instanceof Error ? err.name : "unknown");
      notRead.add(`${what} couldn't be read right now.`);
    }
  };
  const asMember = <T,>(read: (q: Queryable) => Promise<T>) => db.asMember(member.userId, read);
  const latest = <T,>(what: string, all: T[], max = ROWS): T[] => {
    if (all.length > max) notRead.add(`${what}: only the latest ${max} were read.`);
    return all.slice(0, max);
  };

  const long = (what: string, all: readonly { title: string; long: boolean }[]) => {
    const titles = all.filter((x) => x.long).map((x) => `“${flat(x.title)}”`);
    if (titles.length) notRead.add(`Very long ${what} were read only in their first part: ${titles.join(", ")}.`);
  };

  long("documents", brought);
  const broughtTexts = bearing(brought, ask.words, PICKED_MAX).map((text, i) => text || bearing([brought[i]!], "", PICKED_START)[0]!);
  const partly = brought.filter((d, i) => !d.long && broughtTexts[i]!.includes("[…]") && !d.text.includes("[…]")).map((d) => `“${flat(d.title)}”`);
  if (partly.length) notRead.add(`Only the parts of ${partly.join(", ")} that bear on your words were read: together, what you brought in is too long to read whole.`);
  brought.forEach((d, i) => add("document", { label: d.of }, d.title, `/docs/${d.id}`, [facts({ "Last changed": day(d.updated), "Suggested changes": SUGGESTED(d) }), broughtTexts[i]].filter(Boolean).join("\n")));
  const always = new Set(records);

  await tried("The client and matter", async () => {
    await asMember(async (q) => {
      const c = await rows<{ id: string; kind: string; status: string; practiceArea: string | null; industry: string | null; address: string | null; email: string | null; phone: string | null; since: string | null; lead: string | null }>(
        q,
        `select c.id::text as id, c.kind::text as kind, c.status::text as status, c.practice_area as "practiceArea", c.industry, c.address, c.email, c.phone, c.client_since::text as since,
                (select p.display_name from public.profiles p where p.id = c.responsible_id) as lead
         from public.clients c where c.id = any($1::uuid[])`,
        [clients.map((s) => s.id)],
      );
      const people = await rows<{ clientId: string; name: string; title: string | null; company: string | null; email: string | null; phone: string | null }>(
        q,
        `select p.client_id::text as "clientId", concat_ws(' ', p.first_name, p.last_name) as name, p.title, p.company, p.email, p.phone
         from public.people p where p.workspace_id = $1 and p.client_id = any($2::uuid[]) and p.deleted_at is null
         order by p.last_activity_at desc nulls last, p.created_at, p.id limit ${PEOPLE + 1}`,
        [member.firmId, clients.map((s) => s.id)],
      );
      const m = await rows<{ id: string; status: string; practiceArea: string | null; jurisdiction: string | null; opened: string | null; fee: string | null; lead: string | null; team: string | null; parties: { role: string; name: string }[] | null }>(
        q,
        `select m.id::text as id, m.status::text as status, m.practice_area as "practiceArea", m.jurisdiction, m.opened_on::text as opened, m.fee_terms::text as fee,
                (select p.display_name from public.profiles p where p.id = m.lead_id) as lead,
                (select string_agg(p.display_name, ', ' order by p.display_name) from public.matter_team t join public.profiles p on p.id = t.user_id where t.matter_id = m.id) as team,
                (select json_agg(json_build_object('role', mp.role, 'name', coalesce(nullif(concat_ws(' ', pe.first_name, pe.last_name), ''), cl.name, mp.organization)) order by mp.created_at)
                 from public.matter_parties mp left join public.people pe on pe.id = mp.person_id left join public.clients cl on cl.id = mp.client_id
                 where mp.matter_id = m.id and mp.removed_at is null) as parties
         from public.matters m where m.id = any($1::uuid[])`,
        [matters.map((s) => s.id)],
      );
      const listed = latest("People", people, PEOPLE);
      for (const s of scopes) {
        const x = m.find((r) => r.id === s.id);
        if (x)
          add("matter", s, s.label, s.href, facts({
            Client: s.client,
            Status: said(x.status),
            "Practice area": x.practiceArea,
            Jurisdiction: x.jurisdiction,
            Opened: day(x.opened),
            Fee: x.fee && said(x.fee),
            "Lead attorney": x.lead,
            Team: x.team,
            Parties: x.parties?.filter((p) => p.name).map((p) => `${p.name} (${said(p.role)})`).join("; "),
          }));
        const r = c.find((y) => y.id === s.id);
        if (r)
          add("client", s, s.client, s.href, facts({
            Kind: r.kind,
            Status: said(r.status),
            "Practice area": r.practiceArea,
            Industry: r.industry,
            Address: r.address && flat(r.address),
            Email: r.email,
            Phone: r.phone,
            "Client since": day(r.since),
            "Responsible attorney": r.lead,
          }));
        const theirs = listed.filter((p) => p.clientId === s.id).map((p) => [p.name, p.title, p.company, p.email, p.phone].filter(Boolean).join(", "));
        if (theirs.length) add("contacts", s, `People at ${s.client}`, s.href, theirs.join("\n"));
      }
    });
  });

  await tried("The fact sheet", async () => {
    for (const s of matters)
      // Listed oldest first.
      for (const f of latest("The fact sheet", (await listFacts(db, member, s.id)).toReversed(), FACTS))
        add("fact", s, f.label, s.href, `${f.label}: ${f.value}${f.classification === "verified" ? "" : ` [${FACT_LABEL_WORDS[f.classification]}]`}${f.sourceQuote ? ` (from “${cut(flat(f.sourceQuote), 240)}”)` : ""}`);
  });

  await tried("Agreements", async () => {
    const all = await asMember((q) =>
      rows<{ id: string; clientId: string; matterId: string | null; title: string; status: string; sent: string | null; completed: string | null; expires: string | null; cents: number | null; currency: string; signers: string | null; text: string; long: boolean }>(
        q,
        `select a.id::text as id, a.client_id::text as "clientId", a.matter_id::text as "matterId", a.title, a.status, a.sent_at::text as sent, a.completed_at::text as completed,
                a.expires_at::text as expires, a.value_cents::float8 as cents, a.currency, left(a.body_text, ${TEXT_READ}) as text, length(a.body_text) > ${TEXT_READ} as long,
                (select string_agg(r.name || ' (' || replace(r.status, '_', ' ') || ')', ', ' order by r.signing_order, r.name) from public.agreement_recipients r where r.agreement_id = a.id) as signers
         from public.agreements a where ${filed("a")} and a.deleted_at is null and a.id::text is distinct from $4
         order by a.completed_at desc nulls last, a.updated_at desc, a.id limit ${ROWS + 1}`,
        [...ids, ask.except ?? null],
      ),
    );
    const kept = latest("Agreements", all);
    long("agreements", kept);
    const texts = bearing(kept, ask.words, AGREEMENTS_MAX);
    for (const [i, a] of kept.entries())
      add("agreement", of(a), a.title, `/agreements/${a.id}`, [
        facts({ Status: said(a.status), Value: a.cents === null ? null : money(a.cents, a.currency), Sent: day(a.sent), "Signed by everyone": day(a.completed), Expires: a.completed ? null : day(a.expires), Signers: a.signers }),
        texts[i],
      ].filter(Boolean).join("\n"));
  });

  await tried("Offers", async () => {
    for (const s of matters)
      for (const n of await listNegotiations(db, member, s.id))
        // The terms that went across the table, and no more: instructions and counsel's notes are never read here.
        add("offer", s, n.title, s.href, [
          n.counterparty ? facts({ With: n.counterparty }) : "",
          ...n.events
            .filter((e) => e.correctedByRevision === null)
            .map((e) => `${day(e.loggedAt)}: ${said(e.kind)} by ${e.madeBy === "ours" ? "our side" : "the other side"}${e.amountCents === null ? "" : `, ${money(e.amountCents, e.currency)}`}. ${facts({ Payment: e.paymentTerms, Conditions: e.conditions, "Other terms": e.otherTerms, Expires: day(e.expiresAt) })}`.trim()),
        ].filter(Boolean).join("\n"));
  });

  await tried("Invoices", async () => {
    const read = await asMember(async (q) => {
      // Who may see billing: for anyone else there is nothing here, and nothing says so.
      if (!(await seesBillingOn(q, member.firmId))) return null;
      const invoices = await rows<{ id: string; of: string; number: string | null; status: InvoiceStatus; issued: string | null; due: string | null; total: number; paid: number; credited: number; clientCredit: number; owed: number; memo: string | null }>(
        q,
        `select i.id::text as id, concat_ws(' ', 'Matter', m.number, m.name) as of, i.number, i.status::text as status, i.issued_on::text as issued, i.due_on::text as due,
                i.total_cents::float8 as total, i.amount_paid_cents::float8 as paid, i.credited_cents::float8 as credited, i.client_credit_cents::float8 as "clientCredit",
                i.amount_due_cents::float8 as owed, i.memo
         from public.invoices i join public.matters m on m.id = i.matter_id
         where i.workspace_id = $1 and (i.matter_id = any($2::uuid[]) or i.client_id = any($3::uuid[]))
         order by i.status = 'open' desc, i.issued_on desc nulls first, i.created_at desc, i.id limit ${ROWS + 1}`,
        [member.firmId, matters.map((s) => s.id), clients.filter((s) => s.asked).map((s) => s.id)],
      );
      const work = [];
      for (const s of matters) work.push({ scope: s, items: await unbilledOn(q, member.firmId, s.id) });
      return { invoices, work };
    });
    if (!read) return;
    for (const i of latest("Invoices", read.invoices)) {
      const shows = displayStatus({ status: i.status, dueOn: i.due, amountPaidCents: i.paid, creditedCents: i.credited, clientCreditCents: i.clientCredit }, new Date(), zone);
      add("invoice", { label: i.of }, i.number ? `Invoice ${i.number}` : "Draft invoice", `/invoices/${i.id}`, facts({
        Status: INVOICE_IS[i.status] ?? DISPLAY_STATUS_LABELS[shows].toLowerCase(),
        Issued: day(i.issued),
        Due: day(i.due),
        Total: formatMoney(i.total),
        Paid: formatMoney(i.paid),
        "Paid from the client's credit": i.clientCredit ? formatMoney(i.clientCredit) : null,
        "Taken off by credit notes": i.credited ? formatMoney(i.credited) : null,
        "Still owed": i.status === "open" ? formatMoney(i.owed) : null,
        Memo: i.memo && cut(flat(i.memo), 300),
      }));
    }
    for (const { scope, items } of read.work)
      if (items.length) {
        const hours = items.reduce((n, w) => n + (w.minutes ?? 0), 0) / 60;
        add("unbilled", scope, "Unbilled work", "/invoices/time", [
          facts({ Total: formatMoney(items.reduce((n, w) => n + w.amountCents, 0)), Hours: hours ? hours.toFixed(1) : null }),
          ...(items.length > WORK_LINES ? [`The latest ${WORK_LINES} of ${items.length}:`] : []),
          ...items.toSorted((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0)).slice(-WORK_LINES).map((w) => `${day(w.day)}: ${w.personName}, ${w.minutes ? `${(w.minutes / 60).toFixed(1)} hours` : "expense"}, ${formatMoney(w.amountCents)}. ${cut(flat(w.description), 200)}`),
        ].join("\n"));
      }
  });

  const READERS: Partial<Record<ReaderName, { what: string; add: (row: ReadRow, s: Scope) => void }>> = {
    calendar: {
      what: "The calendar",
      add: (r, s) => {
        const next = nextDates(r, zone);
        if (!next) return;
        const more = next.slice(1).map((o) => day(o.startsAt ?? o.startDate));
        add("event", s, str(r.value.title) ?? "Event", r.value.busyOnly === true ? s.href : `/calendar/event/${r.source.id}`, [
          rowLine("calendar", next[0] ? { ...r, value: { ...r.value, ...next[0], recurrence: null } } : r, zone),
          next[0] && (more.length ? `repeats, next also on ${more.join("; ")}` : "repeats"),
        ].filter(Boolean).join(", "));
      },
    },
    tasks: { what: "Tasks", add: (r, s) => add("task", s, str(r.value.title) ?? "Task", "/clients/tasks", rowLine("tasks", r, zone) ?? "") },
    activity: {
      what: "Notes",
      add: (r, s) => {
        const body = str(r.value.body);
        add("note", s, str(r.value.title) ?? said(str(r.value.kind) ?? "note"), s.href, [`${said(str(r.value.kind) ?? "note")}, ${day(str(r.value.occurredAt)) ?? "no date"}${r.value.marked ? `, marked ${String(r.value.marked)}` : ""}.`, body && cut(flat(body), NOTE_MAX)].filter(Boolean).join(" "));
      },
    },
  };
  for (const s of scopes) {
    const read = await readScoped(db, member, s.kind === "matter" ? { matterId: s.id } : { clientId: s.id }, { readers: Object.keys(READERS) as ReaderName[], limit: ROWS, days: DAYS_AHEAD }).catch(() => null);
    if (read?.status === "not_found") continue;
    for (const [name, reader] of Object.entries(READERS) as [ReaderName, NonNullable<(typeof READERS)[ReaderName]>][]) {
      const section = read?.sections[name];
      if (!section || section.status === "unavailable") notRead.add(`${reader.what} couldn't be read right now.`);
      else if (section.status === "ok") {
        // The calendar's own cut is of when the team is busy elsewhere, which isn't read here.
        if (section.nextCursor || (section.truncated && name !== "calendar")) notRead.add(`${reader.what}: only ${ROWS} entries were read.`);
        section.rows.forEach((r) => reader.add(r, s));
      }
    }
  }

  await tried("Meetings", async () => {
    const found = await asMember((q) =>
      rows<{ id: string; clientId: string; matterId: string | null; title: string; starts: string; notes: NoteRow[] }>(
        q,
        `select s.id::text as id, s.client_id::text as "clientId", s.matter_id::text as "matterId", s.title, s.starts_at::text as starts,
                coalesce((select json_agg(json_build_object('body', left(n.body, ${TEXT_READ}), 'doc', case when n.doc::text ~ '"type": ?"strike"' then n.doc end) order by n.created_at)
                          from public.meeting_notes n where n.session_id = s.id and n.visibility = 'matter'), '[]') as notes
         from public.meeting_sessions s where ${filed("s")} and s.state <> 'canceled' and s.id::text is distinct from $4 order by s.starts_at desc, s.id limit ${ROWS + 1}`,
        [...ids, ask.except ?? null],
      ),
    );
    const all = found.map(({ notes, ...s }) => ({ ...s, text: notes.map(noteAsItStands).join("\n").slice(0, TEXT_READ) }));
    const listed = latest("Meetings", all);
    const refused = await meetingsThatRefusedAi(db, member.firmId, listed.map((s) => s.id));
    const unread = listed.filter((s) => refused.has(s.id) && s.text.trim()).map((s) => `“${flat(s.title)}”, ${day(s.starts)}`);
    if (unread.length) notRead.add(`Notes weren't read where someone in the meeting said no to AI use: ${unread.join("; ")}.`);
    const kept = listed.map((s) => (refused.has(s.id) ? { ...s, text: "" } : s));
    const texts = bearing(kept, ask.words, MEETINGS_MAX);
    kept.forEach((s, i) => add("meeting", of(s), s.title, `/meetings/${s.id}`, [`Meeting, ${day(s.starts)}.`, texts[i]].filter(Boolean).join("\n")));
  });

  await tried("The record", async () => {
    for (const s of matters)
      for (const p of await searchRecordPages(db, member, s.id, ask.words, PAGES))
        add("page", s, `${p.fileName}, page ${p.pageNo}`, `/matters/${s.id}/records/${p.fileId}?page=${p.pageNo}`, bearing([{ text: p.text }], ask.words, PAGE_MAX)[0]!);
  });

  await tried("Documents", async () => {
    const all = await asMember((q) =>
      rows<DocumentRow & { clientId: string; matterId: string | null; owner: string | null }>(
        q,
        `select ${DOCUMENT}, d.client_id::text as "clientId", d.matter_id::text as "matterId",
                (select p.display_name from public.profiles p where p.id = d.owner_id) as owner
         from public.documents d where ${filed("d")} and d.deleted_at is null and d.id::text <> all($4::text[])
         order by d.updated_at desc, d.id limit ${ROWS + 1}`,
        [...ids, [...(ask.except ? [ask.except] : []), ...picked.map((d) => d.id)]],
      ),
    );
    const kept = latest("Documents", all).map(standing);
    long("documents", kept);
    const texts = bearing(kept, ask.words, DOCUMENTS_MAX);
    kept.forEach((d, i) => add("document", of(d), d.title, `/docs/${d.id}`, [facts({ "Last changed": day(d.updated), Owner: d.owner, "Suggested changes": SUGGESTED(d) }), texts[i]].filter(Boolean).join("\n")));
  });

  for (const r of records) if (ALWAYS.has(r.kind)) always.add(r);
  const fit = fitting(records, ask.words, always);
  if (fit.length < records.length) notRead.add("There was more on file than Spector could read at once. It read what's closest to your words.");
  return { records: fit, notRead: [...notRead], clientIds: [...new Set([...scopes, ...brought].map((s) => s.clientId))], today };
}

/** Whose file it is, always. */
const ALWAYS: ReadonlySet<AiRecordKind> = new Set(["client", "matter"]);

/** What one prompt can take of `records`, in their own order: those that hold the most of what the words look for come first. */
function fitting(records: readonly AiRecord[], words: string, always: ReadonlySet<AiRecord>): AiRecord[] {
  const size = (r: AiRecord) => r.title.length + r.of.length + r.text.length;
  if (records.reduce((n, r) => n + size(r), 0) <= RECORDS_MAX) return [...records];
  const stems = stemsOf(words);
  const held = (r: AiRecord) => {
    const text = `${r.kind} ${r.title} ${r.text}`.toLowerCase();
    return always.has(r) ? Infinity : stems.filter((stem) => text.includes(stem)).length;
  };
  let left = RECORDS_MAX;
  const kept = new Set<AiRecord>();
  for (const { r } of records.map((r) => ({ r, n: held(r) })).toSorted((a, b) => b.n - a.n))
    if (size(r) <= left) {
      left -= size(r);
      kept.add(r);
    }
  return records.filter((r) => kept.has(r));
}
