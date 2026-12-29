import "server-only";
import { formatMoney, type AiRecord, type AiRecordKind, type ReaderName, type ReadRow, type ReadScope } from "@spector/core";
import { money } from "@spector/core/agreements";
import { listFacts, listNegotiations, readScoped, searchRecordPages, type Actor, type Queryable, type SpectorDb } from "@spector/db";
import { seesBillingOn } from "@/server/billing/invoices";
import { unbilledOn } from "@/server/billing/time";
import { namesWritten, rowLine, STARTERS } from "@/server/chat/firm-context";
import { rows } from "@/server/sql";
import { bearing } from "./bearing";
import { clientsWhoDeclinedAi } from "./consent";

/*
 * The firm's records for an AI feature (docs/phases/ai-slices.md): what a document's, a conversation's or a meeting's
 * client and matter have on file, and the clients and matters the words name. Every product's AI reads them here.
 *
 * Everything is read as the person asking, under row-level security: a record behind a wall, a limited document or an
 * invoice they may not see is as absent as one that isn't there, and nothing says otherwise. A client who said no to
 * AI use is left out before anything of theirs is read. What couldn't be read is named in `notRead`. Never read:
 * a client's settlement instructions and counsel's notes on an offer, private meeting notes, mail and messages.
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
  /** Documents they brought in themselves (@), wherever they're filed: read first, and more of each. */
  documents?: readonly string[];
  /** What the person already has open: it isn't read as a record too. */
  except?: string;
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
export const RECORD_SCOPES_MAX = 6;
export const RECORDS_MAX = 28_000;
const AGREEMENTS_MAX = 9_000;
const DOCUMENTS_MAX = 7_000;
const PICKED_MAX = 12_000;
const MEETINGS_MAX = 4_000;
const NOTE_MAX = 700;
const PAGE_MAX = 900;
/** Letters of a long text looked through for what bears on the words. */
const TEXT_READ = 60_000;
/** Matters read of a client, for what's filed to the client and no matter. */
const CLIENT_MATTERS = 3;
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
const dayIn = (zone: string) => (at: string | null) => (at ? new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: /^\d{4}-\d{2}-\d{2}$/.test(at) ? "UTC" : zone }).format(new Date(at)) : null);

/**
 * The clients and matters the words name, of those the person can open: a client by its name or how it starts
 * ("Bellhaven" for Bellhaven Marine Supply), a contact by their whole name, a matter by its number or whole name. A
 * document is full of capitals ("Tenant", "Lease"), so half a match isn't one, and a name two clients share is asked about.
 */
async function namedIn(q: Queryable, firmId: string, texts: readonly string[]): Promise<{ scopes: ReadScope[]; unclear: string[] }> {
  const names = texts.flatMap(namesWritten).flatMap((run) => {
    const parts = run.replace(/['’]s?$/, "").split(" ");
    while (parts[0] && STARTERS.has(parts[0].toLowerCase())) parts.shift();
    return parts.length ? [parts.join(" ")] : [];
  });
  const numbers = texts.flatMap((words) => words.match(/\b\d{4}-\d{3,}\b/g) ?? []);
  if (!names.length && !numbers.length) return { scopes: [], unclear: [] };
  const found = await rows<{ asked: string; kind: "client" | "matter"; id: string; whole: boolean }>(
    q,
    `with n as (select asked, private.fold(asked) as f from unnest($2::text[]) as asked)
     select n.asked, 'client' as kind, c.id::text as id, private.fold(c.name) = n.f as whole
       from n join public.clients c on c.workspace_id = $1 and c.deleted_at is null and starts_with(private.fold(c.name), n.f)
         and substr(private.fold(c.name), length(n.f) + 1, 1) !~ '[a-z0-9]'
     union select n.asked, 'client', p.client_id::text, true
       from n join public.people p on p.workspace_id = $1 and p.deleted_at is null and p.client_id is not null and private.fold(concat_ws(' ', p.first_name, p.last_name)) = n.f
     union select n.asked, 'matter', m.id::text, true
       from n join public.matters m on m.workspace_id = $1 and m.deleted_at is null and private.fold(m.name) = n.f
     union select m.number, 'matter', m.id::text, true
       from public.matters m where m.workspace_id = $1 and m.deleted_at is null and m.number = any($3::text[])`,
    [firmId, names, numbers],
  );
  const scopes: ReadScope[] = [];
  const unclear: string[] = [];
  for (const asked of [...names, ...numbers]) {
    const all = found.filter((f) => f.asked === asked);
    const best = all.some((f) => f.whole) ? all.filter((f) => f.whole) : all;
    if (best.length === 1) scopes.push(best[0]!.kind === "client" ? { clientId: best[0]!.id } : { matterId: best[0]!.id });
    else if (best.length > 1) unclear.push(asked);
  }
  return { scopes, unclear };
}

/** The clients and matters to read, as the person sees them. One they can't open isn't there. */
async function scopesOf(db: SpectorDb, member: Actor, ask: RecordsAsk): Promise<{ scopes: Scope[]; unclear: string[]; zone: string }> {
  const [first] = ask.scopes;
  // What's filed to a client and no matter is about any of its matters: the latest that are open.
  const ofClient = first && "clientId" in first ? first.clientId : null;
  return db.asMember(member.userId, async (q) => {
    const [firm] = await rows<{ zone: string }>(q, "select timezone as zone from public.workspaces where id = $1", [member.firmId]);
    const named = await namedIn(q, member.firmId, [ask.words]);
    // The latest first. A name two clients share was asked about when it was said.
    const before = await namedIn(q, member.firmId, (ask.earlier ?? []).toReversed());
    const wanted = [...ask.scopes, ...named.scopes, ...before.scopes];
    const clients = wanted.flatMap((s) => ("clientId" in s ? [s.clientId] : []));
    const matters = wanted.flatMap((s) => ("matterId" in s ? [s.matterId] : []));
    const m = await rows<{ id: string; clientId: string; client: string; number: string | null; name: string; own: boolean }>(
      q,
      `select * from (
         select m.id::text as id, m.client_id::text as "clientId", c.name as client, m.number, m.name, m.id = any($2::uuid[]) as own,
                row_number() over (partition by m.id = any($2::uuid[]) order by m.status = 'open' desc, m.updated_at desc, m.id) as n
         from public.matters m join public.clients c on c.id = m.client_id and c.deleted_at is null
         where m.workspace_id = $1 and m.deleted_at is null and (m.id = any($2::uuid[]) or (m.client_id = $3 and m.status <> 'closed'))
       ) x where own or n <= $4`,
      [member.firmId, matters, ofClient, CLIENT_MATTERS],
    );
    const c = await rows<{ id: string; name: string }>(q, "select id::text as id, name from public.clients where workspace_id = $1 and deleted_at is null and id = any($2::uuid[])", [
      member.firmId,
      [...clients, ...m.map((x) => x.clientId)],
    ]);
    const out = new Map<string, Scope>();
    const client = (id: string) => {
      const found = c.find((x) => x.id === id);
      if (found) out.set(id, { kind: "client", id, clientId: id, client: found.name, label: `Client ${found.name}`, href: `/clients/${id}` });
    };
    const matter = (x: (typeof m)[number]) => {
      out.set(x.id, { kind: "matter", id: x.id, clientId: x.clientId, client: x.client, label: `Matter ${[x.number, x.name].filter(Boolean).join(" ")}`, href: `/matters/${x.id}` });
      client(x.clientId);
    };
    for (const s of wanted) {
      if ("clientId" in s) client(s.clientId);
      else m.filter((x) => x.id === s.matterId).forEach(matter);
      if (s === first) m.filter((x) => !x.own).forEach(matter);
    }
    return { scopes: [...out.values()].slice(0, RECORD_SCOPES_MAX), unclear: named.unclear, zone: firm?.zone ?? "UTC" };
  });
}

interface Picked {
  id: string;
  clientId: string;
  client: string;
  of: string;
  title: string;
  updated: string;
  text: string;
}

/** The documents they brought in, of those they can open. */
async function pickedDocuments(db: SpectorDb, member: Actor, ids: readonly string[]): Promise<Picked[]> {
  if (!ids.length) return [];
  return db.asMember(member.userId, (q) =>
    rows<Picked>(
      q,
      `select d.id::text as id, d.client_id::text as "clientId", c.name as client, d.title, d.updated_at::text as updated, left(d.body_text, ${TEXT_READ}) as text,
              case when m.id is null then 'Client ' || c.name else concat_ws(' ', 'Matter', m.number, m.name) end as of
       from public.documents d join public.clients c on c.id = d.client_id left join public.matters m on m.id = d.matter_id
       where d.workspace_id = $1 and d.deleted_at is null and d.id = any($2::uuid[]) order by array_position($2::uuid[], d.id)`,
      [member.firmId, ids],
    ),
  );
}

/** The firm's records that `ask` is about. A read that fails is named in `notRead`, and the rest still answer. */
export async function firmRecords(db: SpectorDb, member: Actor, ask: RecordsAsk): Promise<FirmRecords> {
  const { scopes: found, unclear, zone } = await scopesOf(db, member, ask);
  const day = dayIn(zone);
  const today = new Intl.DateTimeFormat("en-US", { dateStyle: "full", timeZone: zone }).format(new Date());
  const notRead = new Set<string>();
  for (const name of unclear) notRead.add(`More than one client or matter is called “${name}”. Say which one to read its records.`);
  // A document they brought in is read whoever's it is; the rest of that client's file isn't, for that.
  const picked = await pickedDocuments(db, member, (ask.documents ?? []).filter((id) => id !== ask.except));
  if (picked.length < new Set((ask.documents ?? []).filter((id) => id !== ask.except)).size) notRead.add("A document you brought in isn't available any more, so it wasn't read.");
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
    if (scope && text) records.push({ kind, title: flat(title), of: scope.label, href, text });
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
  const pickedTexts = bearing(brought, ask.words, PICKED_MAX);
  brought.forEach((d, i) => add("document", { label: d.of }, d.title, `/docs/${d.id}`, [facts({ "Last changed": day(d.updated) }), pickedTexts[i]].filter(Boolean).join("\n")));
  const latest = <T,>(what: string, all: T[], max = ROWS): T[] => {
    if (all.length > max) notRead.add(`${what}: only the latest ${max} were read.`);
    return all.slice(0, max);
  };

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
         order by p.last_activity_at desc nulls last, p.created_at, p.id limit 40`,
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
        const theirs = people.filter((p) => p.clientId === s.id).map((p) => [p.name, p.title, p.company, p.email, p.phone].filter(Boolean).join(", "));
        if (theirs.length) add("contacts", s, `People at ${s.client}`, s.href, theirs.join("\n"));
      }
    });
  });

  await tried("The fact sheet", async () => {
    for (const s of matters)
      for (const f of latest("The fact sheet", await listFacts(db, member, s.id), 40))
        add("fact", s, f.label, s.href, `${f.label}: ${f.value}${f.sourceQuote ? ` (from “${cut(flat(f.sourceQuote), 240)}”)` : ""}`);
  });

  await tried("Agreements", async () => {
    const all = await asMember((q) =>
      rows<{ id: string; clientId: string; matterId: string | null; title: string; status: string; sent: string | null; completed: string | null; expires: string | null; cents: number | null; currency: string; signers: string | null; text: string }>(
        q,
        `select a.id::text as id, a.client_id::text as "clientId", a.matter_id::text as "matterId", a.title, a.status, a.sent_at::text as sent, a.completed_at::text as completed,
                a.expires_at::text as expires, a.value_cents::float8 as cents, a.currency, left(a.body_text, ${TEXT_READ}) as text,
                (select string_agg(r.name || ' (' || replace(r.status, '_', ' ') || ')', ', ' order by r.signing_order, r.name) from public.agreement_recipients r where r.agreement_id = a.id) as signers
         from public.agreements a where ${filed("a")} and a.deleted_at is null and a.id::text is distinct from $4
         order by a.completed_at desc nulls last, a.updated_at desc, a.id limit ${ROWS + 1}`,
        [...ids, ask.except ?? null],
      ),
    );
    const texts = bearing(latest("Agreements", all), ask.words, AGREEMENTS_MAX);
    for (const [i, a] of latest("Agreements", all).entries())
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
      const invoices = await rows<{ id: string; clientId: string; matterId: string | null; number: string | null; status: string; issued: string | null; due: string | null; total: number; paid: number; owed: number; memo: string | null }>(
        q,
        `select i.id::text as id, i.client_id::text as "clientId", i.matter_id::text as "matterId", i.number, i.status::text as status, i.issued_on::text as issued, i.due_on::text as due,
                i.total_cents::float8 as total, i.amount_paid_cents::float8 as paid, i.amount_due_cents::float8 as owed, i.memo
         from public.invoices i where ${filed("i")} order by i.issued_on desc nulls first, i.created_at desc, i.id limit ${ROWS + 1}`,
        ids,
      );
      const work = [];
      for (const s of matters) work.push({ scope: s, items: await unbilledOn(q, member.firmId, s.id) });
      return { invoices, work };
    });
    if (!read) return;
    for (const i of latest("Invoices", read.invoices))
      add("invoice", of(i), i.number ? `Invoice ${i.number}` : "Draft invoice", `/invoices/${i.id}`, facts({ Status: INVOICE_IS[i.status] ?? said(i.status), Issued: day(i.issued), Due: day(i.due), Total: formatMoney(i.total), Paid: formatMoney(i.paid), "Still owed": i.status === "open" ? formatMoney(i.owed) : null, Memo: i.memo && cut(flat(i.memo), 300) }));
    for (const { scope, items } of read.work)
      if (items.length) {
        const hours = items.reduce((n, w) => n + (w.minutes ?? 0), 0) / 60;
        add("unbilled", scope, "Unbilled work", "/invoices/time", [
          facts({ Total: formatMoney(items.reduce((n, w) => n + w.amountCents, 0)), Hours: hours ? hours.toFixed(1) : null }),
          ...items.slice(-12).map((w) => `${day(w.day)}: ${w.personName}, ${w.minutes ? `${(w.minutes / 60).toFixed(1)} hours` : "expense"}, ${formatMoney(w.amountCents)}. ${cut(flat(w.description), 200)}`),
        ].join("\n"));
      }
  });

  const READERS: Partial<Record<ReaderName, { what: string; add: (row: ReadRow, s: Scope) => void }>> = {
    calendar: { what: "The calendar", add: (r, s) => add("event", s, str(r.value.title) ?? "Event", r.value.busyOnly === true ? s.href : `/calendar/event/${r.source.id}`, rowLine("calendar", r, zone) ?? "") },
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
        if (section.nextCursor || section.truncated) notRead.add(`${reader.what}: only ${ROWS} entries were read.`);
        section.rows.forEach((r) => reader.add(r, s));
      }
    }
  }

  await tried("Meetings", async () => {
    const all = await asMember((q) =>
      rows<{ id: string; clientId: string; matterId: string | null; title: string; starts: string; text: string }>(
        q,
        `select s.id::text as id, s.client_id::text as "clientId", s.matter_id::text as "matterId", s.title, s.starts_at::text as starts,
                left(coalesce((select string_agg(n.body, E'\\n' order by n.created_at) from public.meeting_notes n where n.session_id = s.id and n.visibility = 'matter'), ''), ${TEXT_READ}) as text
         from public.meeting_sessions s where ${filed("s")} order by s.starts_at desc, s.id limit ${ROWS + 1}`,
        ids,
      ),
    );
    const kept = latest("Meetings", all);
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
      rows<{ id: string; clientId: string; matterId: string | null; title: string; owner: string | null; updated: string; text: string }>(
        q,
        `select d.id::text as id, d.client_id::text as "clientId", d.matter_id::text as "matterId", d.title, d.updated_at::text as updated, left(d.body_text, ${TEXT_READ}) as text,
                (select p.display_name from public.profiles p where p.id = d.owner_id) as owner
         from public.documents d where ${filed("d")} and d.deleted_at is null and d.id::text <> all($4::text[])
         order by d.updated_at desc, d.id limit ${ROWS + 1}`,
        [...ids, [...(ask.except ? [ask.except] : []), ...picked.map((d) => d.id)]],
      ),
    );
    const kept = latest("Documents", all);
    const texts = bearing(kept, ask.words, DOCUMENTS_MAX);
    kept.forEach((d, i) => add("document", of(d), d.title, `/docs/${d.id}`, [facts({ "Last changed": day(d.updated), Owner: d.owner }), texts[i]].filter(Boolean).join("\n")));
  });

  let size = 0;
  const fit = records.filter((r) => (size += r.title.length + r.of.length + r.text.length) <= RECORDS_MAX);
  if (fit.length < records.length) notRead.add("There was more on file than Spector could read at once. Name what you need for a closer look.");
  return { records: fit, notRead: [...notRead], clientIds: [...new Set([...scopes, ...brought].map((s) => s.clientId))], today };
}
