import "server-only";
import { billingAsk, DISPLAY_STATUS_LABELS, fold, formatMoney, type AskedOf, type AskedPeriod, type BillingAsk, type DisplayStatus } from "@spector/core";
import type { Queryable } from "@spector/db";
import { formatDay } from "@/lib/billing";
import { ORDINARY } from "@/server/composer/ordinary";
import { row, rows } from "@/server/sql";
import { matterBudgetOn } from "./budget";
import { awaitingApprovalOn, seesBillingOn } from "./invoices";
import { recordBillingOn } from "./record";
import { readRetainersOn } from "./retainers";
import { billingTodayOn } from "./time";

/*
 * Billing questions asked in the chat, answered from Invoicing (M5, Slice 6g). Core's `billingAsk` decides what's asked,
 * from the words alone; here the name in them is found and the answer is read and written, by code. No model is asked.
 *
 * Read as the person asking: someone who doesn't see billing gets no answer from here, and every figure is of the
 * matters they can open. A client who said no to AI use is left out of every list across the firm, and a question about
 * one isn't answered here. `read` is every client and matter the figures are of, for the chat to record first.
 */

export interface BillingRow {
  label: string;
  detail: string;
  amount: string;
  href: string;
}
export interface BillingReply {
  kind: "answer";
  text: string;
  /** The firm's day it was read. */
  on: string;
  rows: BillingRow[];
  /** The page with all of it. */
  more: { label: string; href: string } | null;
  read: { clients: string[]; matters: string[] };
}
/** `which`: the words fit more than one client or matter, or the chat isn't filed on one. */
export type BillingReplied = BillingReply | { kind: "which"; question: string };

export const BILLING_ROWS_MAX = 5;

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
const list = (names: readonly string[]) => (names.length < 3 ? names.join(" or ") : `${names.slice(0, -1).join(", ")} or ${names.at(-1)}`);
const say = (...sentences: (string | false | null | undefined)[]) => sentences.filter(Boolean).join(" ");
const unique = (ids: readonly (string | null)[]) => [...new Set(ids.filter((id): id is string => id !== null))];

/* ───────────────────────────── whom it's about ───────────────────────────── */

type Scope = { kind: "client" | "matter"; id: string; name: string; clientId: string };
type Named = { clientId: string; clientName: string; matterId: string | null; matterName: string | null; number: string | null };

/** Said beside a name, and no part of it. */
const BESIDE = new Set(["the", "a", "an", "our", "matter", "case", "client", "file", "account"]);
const wordsOf = (s: string) => fold(s).replace(/'s\b/g, "").match(/[\p{L}\p{N}]+/gu) ?? [];
/** What a company's name ends with, and people leave out. */
const COMPANY = new Set(["inc", "llc", "llp", "lp", "ltd", "corp", "corporation", "co", "company", "plc", "pc"]);

/** Whether each word said is a word of the name, or starts one when it's long enough to be told by. */
function says(said: readonly string[], name: string): boolean {
  const words = wordsOf(name);
  return said.length > 0 && said.every((w) => words.some((n) => n === w || (w.length >= 4 && n.startsWith(w))));
}
/** "The contract" isn't a matter called "Contract dispute": everyday words are a name only when they're the whole of it. */
const toldApart = (said: readonly string[], name: string) => said.some((w) => !ORDINARY.has(w)) || wordsOf(name).filter((w) => !COMPANY.has(w)).every((w) => said.includes(w));

async function namedOn(q: Queryable, firmId: string, of: { name: string; on: string | null }): Promise<Scope[]> {
  const spoken = wordsOf(of.name);
  const said = spoken.filter((w) => !BESIDE.has(w));
  const on = of.on === null ? null : wordsOf(of.on).filter((w) => !BESIDE.has(w));
  if (said.length === 0 || on?.length === 0) return [];
  const every = [...said, ...(on ?? [])].map((w) => `%${w}%`);
  const found = await rows<Named>(
    q,
    `select c.id::text as "clientId", c.name as "clientName", null as "matterId", null as "matterName", null as number
     from public.clients c where c.workspace_id = $1 and c.deleted_at is null and private.fold(c.name) like all($2::text[])
     union all
     select c.id::text, c.name, m.id::text, m.name, m.number
     from public.matters m join public.clients c on c.id = m.client_id
     where m.workspace_id = $1 and m.deleted_at is null and c.deleted_at is null and private.fold(concat_ws(' ', m.name, m.number, c.name)) like all($2::text[])
     limit 200`,
    [firmId, every],
  );
  const matter = (n: Named): Scope => ({ kind: "matter", id: n.matterId!, name: n.matterName!, clientId: n.clientId });
  const matters = found.filter((n) => n.matterId !== null);
  // "On the contract" is no matter called "Contract dispute" either.
  if (on) return only(matters.filter((n) => says(said, n.clientName) && says(on, `${n.matterName} ${n.number ?? ""}`) && toldApart(on, ownName(n))).map(matter), on);
  const asMatter = spoken.some((w) => w === "matter" || w === "case");
  const clients = found.filter((n) => n.matterId === null && says(said, n.clientName) && toldApart(said, n.clientName)).map((n): Scope => ({ kind: "client", id: n.clientId, name: n.clientName, clientId: n.clientId }));
  if (clients.length > 0 && !asMatter) return only(clients, said);
  // "The Bellhaven contract dispute" has the client's name in it, and its own as well.
  const own = matters.filter((n) => {
    const rest = said.filter((w) => !says([w], n.clientName));
    const its = rest.length > 0 ? rest : said;
    return says(its, `${n.matterName} ${n.number ?? ""}`) && (asMatter || toldApart(its, ownName(n)));
  });
  return own.length > 0 ? only(own.map(matter), said) : only(clients, said);
}
/** A matter's name without its client's: "contract dispute", of "Bellhaven contract dispute". */
const ownName = (n: Named) => wordsOf(n.matterName!).filter((w) => !says([w], n.clientName)).join(" ") || n.matterName!;

/** Whether the words also name somebody on the other side of one of the firm's matters. */
async function namesTheOtherSide(q: Queryable, firmId: string, of: { name: string }): Promise<boolean> {
  const said = wordsOf(of.name).filter((w) => !BESIDE.has(w));
  if (said.length === 0) return false;
  const found = await rows<{ name: string; company: string | null }>(
    q,
    `select concat_ws(' ', p.first_name, p.last_name) as name, p.company
     from public.people p where p.workspace_id = $1 and p.deleted_at is null and private.fold(concat_ws(' ', p.first_name, p.last_name, p.company)) like all($2::text[])
       and exists (select 1 from public.matter_parties mp where mp.person_id = p.id and mp.removed_at is null and mp.role in ('adverse_party', 'opposing_counsel')) limit 50`,
    [firmId, said.map((w) => `%${w}%`)],
  );
  return found.some((p) => says(said, p.name) || (p.company !== null && says(said, p.company)));
}
/** The one whose whole name was said, when several hold the words. */
function only(found: Scope[], said: readonly string[]): Scope[] {
  const whole = found.filter((s) => wordsOf(s.name).filter((w) => !COMPANY.has(w)).every((w) => said.includes(w)));
  return whole.length === 1 ? whole : found;
}

/* ───────────────────────────── the answers ───────────────────────────── */

type Reader = { firmId: string; today: string; declined: ReadonlySet<string> };
type Said = Omit<BillingReply, "kind" | "on"> | null;
const mine = (s: Scope, alias: string) => `${alias}.${s.kind === "client" ? "client_id" : "matter_id"} = $2`;
const invoicesHref = (s: Scope | null, tab: "outstanding" | "past_due" | "all") => `/invoices?${s ? `${s.kind}=${s.id}&` : ""}tab=${tab}`;
const readOf = (s: Scope, matters: readonly (string | null)[]) => ({ clients: s.kind === "client" ? [s.id] : [], matters: unique([s.kind === "matter" ? s.id : null, ...matters]) });
const DECLINED_OUT = "Clients who declined AI use aren't counted here.";

interface OpenInvoice {
  id: string;
  number: string | null;
  clientName: string;
  matterName: string;
  dueCents: number;
  dueOn: string | null;
  late: number;
}
const OPEN_INVOICE = `v.id::text as id, v.number, v.client_name as "clientName", v.matter_name as "matterName", v.amount_due_cents::float8 as "dueCents", v.due_on::text as "dueOn", v.days_past_due::int as late`;
const openRow = (i: OpenInvoice, of: string): BillingRow => ({
  label: i.number ?? "Invoice",
  detail: [of, i.dueOn && (i.late > 0 ? `${plural(i.late, "day")} past due` : `due ${formatDay(i.dueOn)}`)].filter(Boolean).join(" · "),
  amount: formatMoney(i.dueCents),
  href: `/invoices/${i.id}`,
});

/** Money in, less what has gone back of it. A payment into trust never counts: it's still the client's. */
const NET = `(p.amount_cents - coalesce((to_jsonb(p) ->> 'refunded_cents')::bigint, 0) - coalesce((to_jsonb(p) ->> 'disputed_cents')::bigint, 0))`;
interface Payment {
  invoiceId: string;
  number: string | null;
  clientName: string;
  cents: number;
  on: string;
}
const lastPaymentOn = (q: Queryable, firmId: string, s: Scope) =>
  row<Payment>(
    q,
    `select i.id::text as "invoiceId", i.number, '' as "clientName", ${NET}::float8 as cents, p.received_on::text as "on"
     from public.payments p join public.invoices i on i.id = p.invoice_id
     where p.workspace_id = $1 and ${mine(s, "i")} and p.status = 'succeeded' and p.destination = 'operating' and ${NET} > 0
     order by p.received_on desc, p.created_at desc limit 1`,
    [firmId, s.id],
  );

async function owed(q: Queryable, r: Reader, s: Scope): Promise<Said> {
  const billing = await recordBillingOn(q, r.firmId, s.kind, s.id);
  if (!billing) return null;
  const open = await rows<OpenInvoice>(q, `select ${OPEN_INVOICE} from public.invoice_index v where v.workspace_id = $1 and ${mine(s, "v")} and v.status = 'open' order by v.due_on, v.number`, [r.firmId, s.id]);
  const all = await rows<{ matterId: string; drafts: number }>(q, `select v.matter_id::text as "matterId", count(*) filter (where v.status = 'draft')::int as drafts from public.invoice_index v where v.workspace_id = $1 and ${mine(s, "v")} group by 1`, [r.firmId, s.id]);
  const coming = await row<{ cents: number }>(
    q,
    `select coalesce(sum(p.amount_cents), 0)::float8 as cents from public.payments p join public.invoices i on i.id = p.invoice_id where p.workspace_id = $1 and ${mine(s, "i")} and p.status = 'processing'`,
    [r.firmId, s.id],
  );
  const last = await lastPaymentOn(q, r.firmId, s);
  const drafts = all.reduce((n, a) => n + a.drafts, 0);
  const due = billing.dueCents;
  const it = s.kind === "client" ? s.name : `On ${s.name}, the client`;
  return {
    text: say(
      due > 0 ? `${it} owes ${formatMoney(due)} on ${plural(open.length, "invoice")}.` : `${it} owes nothing on invoices that have gone out.`,
      billing.overdueCents > 0 ? `${billing.overdueCents === due ? "All" : formatMoney(billing.overdueCents)} of it is past due.` : due > 0 && "None of it is past due.",
      (coming?.cents ?? 0) > 0 && `${formatMoney(coming!.cents)} is on its way and isn't counted as paid yet.`,
      last && `The last payment was ${formatMoney(last.cents)} on ${formatDay(last.on)}.`,
      billing.creditCents > 0 && `There is ${formatMoney(billing.creditCents)} of credit to use.`,
      drafts > 0 && `${plural(drafts, "draft isn't", "drafts aren't")} counted.`,
    ),
    rows: open.slice(0, BILLING_ROWS_MAX).map((i) => openRow(i, i.matterName)),
    more: { label: "See all invoices", href: invoicesHref(s, "all") },
    read: readOf(s, all.map((a) => a.matterId)),
  };
}

async function owing(q: Queryable, r: Reader, ask: Extract<BillingAsk, { kind: "owing" }>): Promise<Said> {
  const which = ask.pastDue ? "v.display_status = 'past_due'" : "v.status = 'open'";
  const all = await rows<{ id: string; name: string; count: number; cents: number; late: number; matters: string[] }>(
    q,
    `select v.client_id::text as id, v.client_name as name, count(*)::int as count, sum(v.amount_due_cents)::float8 as cents,
            coalesce(sum(v.amount_due_cents) filter (where v.display_status = 'past_due'), 0)::float8 as late, array_agg(distinct v.matter_id::text) as matters
     from public.invoice_index v where v.workspace_id = $1 and ${which} and v.amount_due_cents > 0 group by 1, 2 order by 4 desc, 2`,
    [r.firmId],
  );
  const clients = all.filter((c) => !r.declined.has(c.id));
  const total = (of: "count" | "cents" | "late") => clients.reduce((n, c) => n + c[of], 0);
  const out = clients.length < all.length && DECLINED_OUT;
  const read = { clients: [], matters: unique(clients.flatMap((c) => c.matters)) };
  const more = { label: ask.pastDue ? "See past due invoices" : "See open invoices", href: invoicesHref(null, ask.pastDue ? "past_due" : "outstanding") };
  if (clients.length === 0) return { text: say(ask.pastDue ? "Nothing is past due." : "Nobody owes anything on invoices that have gone out.", out), rows: [], more, read };
  const oldest =
    ask.by === "invoice"
      ? await rows<OpenInvoice>(
          q,
          `select ${OPEN_INVOICE} from public.invoice_index v where v.workspace_id = $1 and ${which} and v.amount_due_cents > 0 and v.client_id <> all($2::uuid[]) order by v.due_on, v.number limit ${BILLING_ROWS_MAX}`,
          [r.firmId, [...r.declined]],
        )
      : [];
  const [many, who] = [plural(total("count"), "invoice"), plural(clients.length, "client")];
  return {
    text: say(
      ask.pastDue ? `${formatMoney(total("cents"))} is past due, on ${many} to ${who}.` : `${who} ${clients.length === 1 ? "owes" : "owe"} ${formatMoney(total("cents"))} on ${many}.`,
      !ask.pastDue && (total("late") > 0 ? `${formatMoney(total("late"))} of it is past due.` : "None of it is past due."),
      ask.by === "client" ? clients.length > 1 && `${clients[0]!.name} owes the most.` : total("count") > 1 && "The oldest come first.",
      out,
    ),
    rows:
      ask.by === "invoice"
        ? oldest.map((i) => openRow(i, i.clientName))
        : clients.slice(0, BILLING_ROWS_MAX).map((c) => ({ label: c.name, detail: plural(c.count, "invoice"), amount: formatMoney(c.cents), href: `/invoices?client=${c.id}&tab=${ask.pastDue ? "past_due" : "outstanding"}` })),
    more,
    read,
  };
}

async function unbilled(q: Queryable, r: Reader, s: Scope | null): Promise<Said> {
  const matters = await rows<{ id: string; name: string; clientId: string; clientName: string; viewOnly: boolean; times: number; expenses: number; cents: number; since: string | null }>(
    q,
    `select m.id::text as id, m.name, c.id::text as "clientId", c.name as "clientName", private.views_matter_only(m.id) as "viewOnly",
            count(w.id) filter (where w.kind = 'time')::int as times, count(w.id) filter (where w.kind = 'expense')::int as expenses,
            coalesce(sum(w.amount_cents), 0)::float8 as cents, min(w.day)::text as since
     from public.matters m join public.clients c on c.id = m.client_id and c.deleted_at is null
     left join private.run_work($1, $2::date) w on w.matter_id = m.id
     where m.workspace_id = $1 and m.deleted_at is null and ($3::uuid is null or ${s?.kind === "client" ? "m.client_id" : "m.id"} = $3::uuid)
     group by m.id, m.name, c.id, c.name order by 8 desc, m.name`,
    [r.firmId, r.today, s?.id ?? null],
  );
  const mineToSee = matters.filter((m) => !r.declined.has(m.clientId) && !m.viewOnly);
  const work = mineToSee.filter((m) => m.times + m.expenses > 0);
  const sum = (of: "times" | "expenses" | "cents") => work.reduce((n, m) => n + m[of], 0);
  const viewOnly = s !== null && matters.some((m) => m.viewOnly);
  if (s !== null && mineToSee.length === 0 && viewOnly) return null;
  const since = work.map((m) => m.since!).sort()[0];
  const parts = [sum("times") > 0 && plural(sum("times"), "time entry", "time entries"), sum("expenses") > 0 && plural(sum("expenses"), "expense")].filter(Boolean).join(" and ");
  const of = s ? (s.kind === "client" ? ` for ${s.name}` : ` on ${s.name}`) : "";
  return {
    text: say(
      work.length === 0 ? `There's no work to bill${of}.` : `${formatMoney(sum("cents"))} of work isn't billed yet${of}: ${parts}, the oldest from ${formatDay(since!)}.`,
      "Time on a flat fee isn't counted.",
      viewOnly && "Matters you can only view aren't counted.",
      s === null && matters.some((m) => r.declined.has(m.clientId) && m.times + m.expenses > 0) && DECLINED_OUT,
    ),
    rows: (s?.kind === "matter" ? [] : work.slice(0, BILLING_ROWS_MAX)).map((m) => ({
      label: m.name,
      detail: s ? `since ${formatDay(m.since!)}` : `${m.clientName} · since ${formatDay(m.since!)}`,
      amount: formatMoney(m.cents),
      href: `/invoices/new?matter=${m.id}`,
    })),
    more: { label: "See time and expenses", href: "/invoices/time" },
    read: s ? readOf(s, work.map((m) => m.id)) : { clients: [], matters: work.map((m) => m.id) },
  };
}

async function received(q: Queryable, r: Reader, s: Scope | null, period: AskedPeriod | null): Promise<Said> {
  const found = await rows<Payment & { clientId: string; matterId: string; destination: string }>(
    q,
    `select i.id::text as "invoiceId", i.number, c.name as "clientName", ${NET}::float8 as cents, p.received_on::text as "on", c.id::text as "clientId", coalesce(i.matter_id, t.matter_id)::text as "matterId", p.destination
     from public.payments p left join public.invoices i on i.id = p.invoice_id
     left join (select x.id, x.matter_id, m.client_id from public.retainer_requests x join public.matters m on m.id = x.matter_id) t on t.id = p.retainer_id
     join public.clients c on c.id = coalesce(i.client_id, t.client_id)
     where p.workspace_id = $1 and p.status = 'succeeded' and ${NET} > 0 and ($2::uuid is null or ${s?.kind === "client" ? "c.id" : "coalesce(i.matter_id, t.matter_id)"} = $2::uuid)
       and ($3::date is null or p.received_on between $3::date and $4::date)
     order by p.received_on desc, p.created_at desc`,
    [r.firmId, s?.id ?? null, period?.from ?? null, period?.to ?? null],
  );
  const counted = found.filter((p) => !r.declined.has(p.clientId));
  const fees = counted.filter((p) => p.destination === "operating");
  const cents = (of: readonly { cents: number }[]) => of.reduce((n, p) => n + p.cents, 0);
  const trust = cents(counted.filter((p) => p.destination !== "operating"));
  const when = period ? ` ${period.label}` : "";
  const who = s ? (s.kind === "client" ? ` from ${s.name}` : ` on ${s.name}`) : "";
  return {
    text: say(
      fees.length === 0 ? `Nothing came in${who}${when}.` : `${formatMoney(cents(fees))} came in${who}${when}, in ${plural(fees.length, "payment")}.`,
      trust > 0 && `Another ${formatMoney(trust)} was paid into trust, which isn't counted.`,
      s === null && counted.length < found.length && DECLINED_OUT,
    ),
    rows: fees.slice(0, BILLING_ROWS_MAX).map((p) => ({ label: formatDay(p.on), detail: [s?.kind === "client" ? null : p.clientName, p.number].filter(Boolean).join(" · "), amount: formatMoney(p.cents), href: `/invoices/${p.invoiceId}` })),
    more: { label: "See payments", href: "/invoices/payments" },
    read: s ? readOf(s, counted.map((p) => p.matterId)) : { clients: [], matters: unique(counted.map((p) => p.matterId)) },
  };
}

async function lastPayment(q: Queryable, r: Reader, s: Scope): Promise<Said> {
  const last = await lastPaymentOn(q, r.firmId, s);
  const by = s.kind === "client" ? s.name : `The client on ${s.name}`;
  return {
    text: last ? `${by} last paid on ${formatDay(last.on)}: ${formatMoney(last.cents)} on invoice ${last.number ?? ""}.` : `${by} hasn't paid an invoice yet.`,
    rows: [],
    more: last ? { label: `Open ${last.number ?? "the invoice"}`, href: `/invoices/${last.invoiceId}` } : { label: "See all invoices", href: invoicesHref(s, "all") },
    read: readOf(s, (await rows<{ id: string }>(q, `select distinct v.matter_id::text as id from public.invoice_index v where v.workspace_id = $1 and ${mine(s, "v")}`, [r.firmId, s.id])).map((m) => m.id)),
  };
}

async function invoice(q: Queryable, r: Reader, number: string): Promise<Said> {
  const i = await row<OpenInvoice & { clientId: string; matterId: string; status: DisplayStatus; total: number; paid: number; issuedOn: string | null }>(
    q,
    `select ${OPEN_INVOICE}, v.client_id::text as "clientId", v.matter_id::text as "matterId", v.display_status as status, v.total_cents::float8 as total,
            (v.amount_paid_cents + v.client_credit_cents)::float8 as paid, v.issued_on::text as "issuedOn"
     from public.invoice_index v where v.workspace_id = $1 and upper(v.number) = $2`,
    [r.firmId, number],
  );
  // One they can't see is as absent as one that isn't there, and a client's no isn't told apart from either.
  if (!i || r.declined.has(i.clientId)) return { text: `There's no invoice ${number} that you can open.`, rows: [], more: { label: "See all invoices", href: "/invoices?tab=all" }, read: { clients: [], matters: [] } };
  const open = i.dueCents > 0 && ["open", "past_due", "partially_paid"].includes(i.status);
  return {
    text: say(
      `Invoice ${i.number} to ${i.clientName}, for ${i.matterName}, is ${DISPLAY_STATUS_LABELS[i.status].toLowerCase()}.`,
      open ? `${formatMoney(i.dueCents)} of ${formatMoney(i.total)} is left to pay.` : `It was for ${formatMoney(i.total)}.`,
      open && i.dueOn && (i.late > 0 ? `It was due ${formatDay(i.dueOn)}, ${plural(i.late, "day")} ago.` : `It's due ${formatDay(i.dueOn)}.`),
      i.paid > 0 && `${formatMoney(i.paid)} has been paid.`,
    ),
    rows: [],
    more: { label: `Open ${i.number}`, href: `/invoices/${i.id}` },
    read: { clients: [], matters: [i.matterId] },
  };
}

async function budget(q: Queryable, s: Scope): Promise<Said> {
  if (s.kind !== "matter") return null;
  const b = await matterBudgetOn(q, s.id);
  if (!b) return null;
  const left = b.budgetCents === null ? 0 : b.budgetCents - b.usedCents;
  return {
    text:
      b.budgetCents === null
        ? `${s.name} has no fee budget. ${formatMoney(b.usedCents)} of fees are on it so far.`
        : say(
            `${s.name} has a fee budget of ${formatMoney(b.budgetCents)}.`,
            left >= 0 ? `${formatMoney(b.usedCents)} of it is used and ${formatMoney(left)} is left.` : `${formatMoney(b.usedCents)} of fees are on it, ${formatMoney(-left)} over.`,
            "That counts fees billed, on drafts and not billed yet.",
          ),
    rows: [],
    more: { label: `Open ${s.name}`, href: `/matters/${s.id}` },
    read: { clients: [], matters: [s.id] },
  };
}

async function retainer(q: Queryable, r: Reader, s: Scope | null): Promise<Said> {
  const all = (await readRetainersOn(q, r.firmId)).rows.filter((x) => !s || (s.kind === "client" ? x.clientId : x.matterId) === s.id);
  const asked = all.filter((x) => !r.declined.has(x.clientId) && (s ? x.status !== "canceled" : x.status === "open"));
  const more = { label: "See retainers", href: "/invoices/retainers" };
  const read = s ? readOf(s, asked.map((x) => x.matterId)) : { clients: [], matters: unique(asked.map((x) => x.matterId)) };
  const of = s ? (s.kind === "client" ? ` from ${s.name}` : ` on ${s.name}`) : "";
  if (asked.length === 0) return { text: s ? `No retainer has been asked for${of}.` : "No retainer request is open.", rows: [], more, read };
  const sum = (key: "amountCents" | "receivedCents" | "processingCents") => asked.reduce((n, x) => n + x[key], 0);
  return {
    text: say(
      `${plural(asked.length, s ? "retainer was" : "retainer request is", s ? "retainers were" : "retainer requests are")} ${s ? `asked for${of}` : "open"}, for ${formatMoney(sum("amountCents"))}.`,
      sum("receivedCents") === 0 ? "None of it has been paid." : sum("receivedCents") >= sum("amountCents") ? "All of it has been paid." : `${formatMoney(sum("receivedCents"))} of it has been paid.`,
      sum("processingCents") > 0 && `${formatMoney(sum("processingCents"))} is on its way.`,
    ),
    rows: asked.slice(0, BILLING_ROWS_MAX).map((x) => ({
      label: x.matterName,
      detail: [s ? null : x.clientName, x.state === "late" ? `was due ${formatDay(x.dueOn)}` : x.status === "open" ? `due ${formatDay(x.dueOn)}` : "paid"].filter(Boolean).join(" · "),
      amount: formatMoney(x.amountCents),
      href: `/invoices/retainers/${x.id}`,
    })),
    more,
    read,
  };
}

async function approval(q: Queryable, r: Reader): Promise<Said> {
  const waiting = await awaitingApprovalOn(q, r.firmId);
  const of = await rows<{ id: string; clientId: string; matterId: string }>(q, `select i.id::text as id, i.client_id::text as "clientId", i.matter_id::text as "matterId" from public.invoices i where i.id = any($1::uuid[])`, [waiting.map((w) => w.id)]);
  const counted = waiting.filter((w) => !r.declined.has(of.find((o) => o.id === w.id)?.clientId ?? ""));
  const more = { label: "See drafts", href: "/invoices?tab=draft" };
  return {
    text: say(counted.length === 0 ? "No draft is waiting for your approval." : `${plural(counted.length, "draft is", "drafts are")} waiting for your approval, for ${formatMoney(counted.reduce((n, w) => n + w.totalCents, 0))}.`, counted.length < waiting.length && DECLINED_OUT),
    rows: counted.slice(0, BILLING_ROWS_MAX).map((w) => ({ label: w.label, detail: w.requestedByName ? `asked by ${w.requestedByName}` : "", amount: formatMoney(w.totalCents), href: `/invoices/${w.id}` })),
    more,
    read: { clients: [], matters: unique(counted.map((w) => of.find((o) => o.id === w.id)?.matterId ?? null)) },
  };
}

/* ───────────────────────────── a question ───────────────────────────── */

export interface BillingAsked {
  question: string;
  /** What the chat is filed on. */
  clientId: string | null;
  matterId: string | null;
}

/** The answer to a billing question, or null when it isn't one, or isn't this person's to ask. */
export async function answerBillingOn(q: Queryable, firmId: string, asked: BillingAsked): Promise<BillingReplied | null> {
  // The words first: most of what the chat is asked is about no bill, and costs nothing here. The day only names a period.
  if (!billingAsk(asked.question, "2000-01-01") || !(await seesBillingOn(q, firmId))) return null;
  const today = await billingTodayOn(q, firmId);
  const ask = billingAsk(asked.question, today)!;
  const no = await rows<{ id: string }>(q, "select id::text as id from public.clients where workspace_id = $1 and ai_consent is false", [firmId]);
  const r: Reader = { firmId, today, declined: new Set(no.map((c) => c.id)) };

  let scope: Scope | null = null;
  if ("of" in ask && ask.of !== null) {
    const found = await scopeOf(q, firmId, ask.of, asked);
    if (found === null) return null;
    if (!Array.isArray(found)) return found;
    // A budget is a matter's: a client's name stands for its matter when it has one.
    const about = ask.kind === "budget" ? (await Promise.all(found.map((s) => (s.kind === "matter" ? [s] : mattersOf(q, firmId, s))))).flat() : found;
    if (about.some((s) => r.declined.has(s.clientId))) return null;
    if (about.length === 0) return null;
    if (about.length > 1) return { kind: "which", question: `Which one do you mean: ${list(about.slice(0, 4).map((s) => s.name))}${about.length > 4 ? ", or another" : ""}? Ask again with the whole name.` };
    scope = about[0]!;
  }
  const said = await answerOf(q, r, ask, scope);
  return said && { kind: "answer", on: today, ...said };
}

function answerOf(q: Queryable, r: Reader, ask: BillingAsk, scope: Scope | null): Promise<Said> {
  switch (ask.kind) {
    case "owed":
      return owed(q, r, scope!);
    case "owing":
      return owing(q, r, ask);
    case "unbilled":
      return unbilled(q, r, scope);
    case "received":
      return received(q, r, scope, ask.period);
    case "last_payment":
      return lastPayment(q, r, scope!);
    case "invoice":
      return invoice(q, r, ask.number);
    case "budget":
      return budget(q, scope!);
    case "retainer":
      return retainer(q, r, scope);
    case "approval":
      return approval(q, r);
  }
}

const mattersOf = (q: Queryable, firmId: string, s: Scope): Promise<Scope[]> =>
  rows<{ id: string; name: string }>(q, "select id::text as id, name from public.matters where workspace_id = $1 and client_id = $2 and deleted_at is null and status::text <> 'closed' order by name limit 20", [firmId, s.id]).then((all) =>
    all.map((m) => ({ kind: "matter" as const, id: m.id, name: m.name, clientId: s.clientId })),
  );

async function scopeOf(q: Queryable, firmId: string, of: AskedOf, asked: BillingAsked): Promise<Scope[] | null | { kind: "which"; question: string }> {
  if (typeof of !== "string") {
    const found = await namedOn(q, firmId, of);
    return found.length > 0 && !(await namesTheOtherSide(q, firmId, of)) ? found : null;
  }
  const own = await row<Named>(
    q,
    `select c.id::text as "clientId", c.name as "clientName", m.id::text as "matterId", m.name as "matterName", m.number
     from public.clients c left join public.matters m on m.client_id = c.id and m.id = $3::uuid and m.deleted_at is null
     where c.workspace_id = $1 and c.deleted_at is null and (m.id is not null or ($3::uuid is null and c.id = $2::uuid))`,
    [firmId, asked.clientId, asked.matterId],
  );
  if (!own) return { kind: "which", question: "Which client or matter do you mean? Ask again with its name." };
  return [own.matterId !== null && of === "own_matter" ? { kind: "matter", id: own.matterId, name: own.matterName!, clientId: own.clientId } : { kind: "client", id: own.clientId, name: own.clientName, clientId: own.clientId }];
}
