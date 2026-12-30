import "server-only";
import { onPayingLate, paymentLines, type ReminderInput } from "@spector/brain";
import { formatMoney, paymentMethodLabel, type ReminderFact } from "@spector/core";
import { noteBlocks, noteLines } from "@spector/core/meetings";
import type { Queryable } from "@spector/db";
import type { InvoiceDetail } from "@/lib/billing";
import type { InvoicePayment, InvoiceRefund } from "@/lib/billing-pay";
import { row, rows } from "@/server/sql";
import type { Viewer } from "@/server/viewer";
import { readCreditNotesOn } from "./credit-notes";
import { namesAnotherClient } from "./day-words";
import { readInvoiceOn } from "./invoice";
import { readInvoicePaymentsOn, readInvoiceRefundsOn } from "./payments";
import { signedAgreementsOn } from "./terms";

/*
 * What the note on a past-due invoice's email may be written from (M5, Slice 6f; the feature is
 * packages/brain/src/features/invoices/reminder.ts), read as the person asking and put in words here: how the invoice
 * stands, the money that came or is on its way, the emails that went, what was said about paying it, and what the signed
 * agreement says of paying late.
 *
 * A client reads what's written from these, so nothing's here that isn't between them and the firm: never a note marked
 * as an offer, medical or strategy, a private event's meeting or a private note, a call or a meeting with anyone outside
 * the firm and the client, or a line that names another client.
 */

/** Why there's no note to draft. */
export type NoReminder = "not_due" | "on_its_way" | "held" | "view_only";

/** A fact, and the meeting it was said in: someone in it may have said no to AI use, which only the server can read. */
export type FoundFact = ReminderFact & { meeting?: string };

export interface ReminderFound {
  matterId: string;
  clientId: string;
  not: NoReminder | null;
  input: Omit<ReminderInput, "facts" | "context" | "signal"> & { facts: FoundFact[] };
}

/** The most lines of what was said, and passages of the agreement, that are given: the newest, and the first. */
const SAID_MAX = 24;
const TERMS_MAX = 6;
const EMAILS_MAX = 6;
const LINE_MAX = 600;

const longDay = (day: string) => new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" }).format(new Date(`${day}T00:00:00Z`));
const flat = (s: string) => s.replace(/\s+/g, " ").trim();

function invoiceFact(i: InvoiceDetail): FoundFact {
  const late = i.daysPastDue === 1 ? "1 day" : `${i.daysPastDue} days`;
  return {
    kind: "invoice",
    label: `Invoice ${i.number}`,
    href: `/invoices/${i.id}`,
    text: `Issued ${longDay(i.issuedOn!)} for ${formatMoney(i.totalCents)}, and due ${longDay(i.dueOn!)}. ${formatMoney(i.amountDueCents)} is still due. It is ${late} past due.`,
  };
}

const BY: Partial<Record<InvoicePayment["method"], string>> = { card: "by card", bank_transfer: "by bank transfer", check: "by check", wire: "by wire", cash: "in cash" };

function moneyFacts(invoice: InvoiceDetail, payments: readonly InvoicePayment[], refunds: readonly InvoiceRefund[]): FoundFact[] {
  const href = `/invoices/${invoice.id}`;
  const paid = payments.flatMap((p): FoundFact[] => {
    const on = longDay(p.receivedOn);
    const amount = formatMoney(p.amountCents);
    const method = paymentMethodLabel(p.method);
    if (p.status === "succeeded")
      return [
        p.method === "trust_transfer"
          ? { kind: "payment", label: `Transfer from trust on ${on}`, href, text: `${amount} was paid on ${on} from the money the firm holds in trust for the client.` }
          : { kind: "payment", label: `Payment on ${on}`, href, text: `The client paid ${amount}${BY[p.method] ? ` ${BY[p.method]}` : ""}, and it was received on ${on}.` },
      ];
    if (p.status === "processing") return [{ kind: "payment", label: `${method} on ${on}`, href, text: `A ${method.toLowerCase()} of ${amount} is on its way.${p.settlesOn ? ` It should arrive on ${longDay(p.settlesOn)}.` : ""}` }];
    // One that was started and never finished is no news to them.
    if (p.status === "failed") return [{ kind: "payment", label: `${method} on ${on}`, href, text: `A payment of ${amount}${BY[p.method] ? ` ${BY[p.method]}` : ""} on ${on} did not go through.` }];
    return [];
  });
  const back = refunds.flatMap((r): FoundFact[] =>
    r.status === "failed" ? [] : [{ kind: "payment", label: `Refund on ${longDay(r.refundedOn)}`, href, text: `The firm refunded ${formatMoney(r.amountCents)} to the client on ${longDay(r.refundedOn)}${r.status === "pending" ? ", and it is on its way" : ""}.` }],
  );
  const credit: FoundFact[] = invoice.clientCreditCents > 0 ? [{ kind: "payment", label: "Client credit", href, text: `${formatMoney(invoice.clientCreditCents)} of the credit the client had with the firm was applied to this invoice.` }] : [];
  return [...paid, ...back, ...credit];
}

async function emailFacts(q: Queryable, invoiceId: string, zone: string): Promise<FoundFact[]> {
  const sent = await rows<{ kind: "invoice" | "reminder"; on: string }>(
    q,
    `select o.kind, (o.sent_at at time zone $2)::date::text as "on" from public.email_outbox o
     where o.invoice_id = $1 and o.kind in ('invoice', 'reminder') and o.status = 'sent' and o.sent_at is not null order by o.sent_at desc, o.id limit ${EMAILS_MAX}`,
    [invoiceId, zone],
  );
  return sent.reverse().map((e) => ({ kind: "email", label: `Email on ${longDay(e.on)}`, href: `/invoices/${invoiceId}`, text: e.kind === "invoice" ? "The invoice was emailed to the client." : "A payment reminder was emailed to the client." }));
}

interface Person {
  first: string;
  full: string;
}
const names = (line: string, name: string) => name.length > 1 && new RegExp(`(?<![\\p{L}\\p{N}])${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}])`, "u").test(line);
/** Who said it: whoever the call was with or, when that isn't on file, the one person at the client the line names. */
const whoSaid = (line: string, among: readonly Person[], otherwise: string | null) => {
  const named = among.filter((p) => names(line, p.full) || names(line, p.first));
  return named.length === 1 ? named[0]!.full : otherwise;
};

interface Said {
  kind: "Call" | "Meeting" | "Note";
  on: string;
  at: string;
  lines: string[];
  with: string | null;
  href: string;
  meeting?: string;
}

/** What was said about paying since the invoice was issued: on its matter, and with the client on no matter in particular. */
async function saidFacts(q: Queryable, invoice: InvoiceDetail, firmId: string, zone: string): Promise<FoundFact[]> {
  const about = [firmId, invoice.matterId, invoice.clientId, invoice.issuedOn, zone];
  const people = await rows<Person>(q, `select p.first_name as first, concat_ws(' ', p.first_name, p.last_name) as "full" from public.people p where p.client_id = $1 and p.deleted_at is null limit 200`, [invoice.clientId]);
  // A pinned note says how things are, and not what was said. A call that nobody took says nothing.
  const logged = await rows<{ id: string; kind: "call" | "meeting" | "note"; on: string; at: string; body: string; with: string | null; matterId: string | null }>(
    q,
    `select a.id::text as id, a.kind::text as kind, (a.occurred_at at time zone $5)::date::text as "on", a.occurred_at::text as at, a.body, a.matter_id::text as "matterId",
            nullif(concat_ws(' ', p.first_name, p.last_name), '') as "with"
     from public.activities a left join public.people p on p.id = a.person_id
     where a.workspace_id = $1 and a.deleted_at is null and a.marked is null and a.kind in ('call', 'meeting', 'note') and (a.outcome is null or a.outcome = 'connected')
       and a.occurred_at <= now() and (a.occurred_at at time zone $5)::date >= $4::date
       and (a.matter_id = $2 or (a.matter_id is null and coalesce(a.client_id, p.client_id) = $3))
       and (a.person_id is null or p.client_id = $3)
       and not exists (select 1 from public.record_pins pin where pin.activity_id = a.id)
     order by a.occurred_at desc, a.id limit 100`,
    about,
  );
  const met = await rows<{ id: string; on: string; at: string; guests: string | null; notes: { body: string; doc: object | null }[] }>(
    q,
    `select s.id::text as id, (s.starts_at at time zone $5)::date::text as "on", s.starts_at::text as at,
            (select string_agg(mp.guest_name, ' and ' order by mp.added_at, mp.id) from public.meeting_participants mp where mp.session_id = s.id and mp.guest_name is not null) as guests,
            coalesce((select json_agg(json_build_object('body', n.body, 'doc', n.doc) order by n.created_at, n.id) from public.meeting_notes n where n.session_id = s.id and n.visibility = 'matter'), '[]') as notes
     from public.meeting_sessions s left join public.events e on e.id = s.event_id
     where s.workspace_id = $1 and s.state <> 'canceled' and s.starts_at <= now() and (s.starts_at at time zone $5)::date >= $4::date
       and (s.matter_id = $2 or (s.matter_id is null and s.client_id = $3))
       and (s.event_id is null or e.visibility = 'default')
       and not exists (select 1 from public.meeting_participants mp where mp.session_id = s.id and mp.guest_name is not null and mp.role is distinct from 'client'
                       and not exists (select 1 from public.people p where p.client_id = $3 and p.deleted_at is null
                                       and (lower(p.email) = lower(mp.guest_email) or lower(concat_ws(' ', p.first_name, p.last_name)) = lower(btrim(mp.guest_name)))))
     order by s.starts_at desc, s.id limit 30`,
    about,
  );
  const all: Said[] = [
    ...logged.map((a): Said => ({ kind: a.kind === "call" ? "Call" : a.kind === "meeting" ? "Meeting" : "Note", on: a.on, at: a.at, lines: paymentLines(a.body), with: a.with, href: a.matterId ? `/matters/${a.matterId}` : `/clients/${invoice.clientId}` })),
    ...met.map((m): Said => {
      const stands = m.notes.flatMap((n) => noteLines(noteBlocks(n)).filter((l) => !l.crossed).map((l) => l.stands ?? l.text));
      return { kind: "Meeting", on: m.on, at: m.at, lines: paymentLines(stands.join("\n")), with: m.guests, href: `/meetings/${m.id}`, meeting: m.id };
    }),
  ].toSorted((a, b) => Date.parse(b.at) - Date.parse(a.at));
  const lines = all
    .flatMap((s) => s.lines.map((line): FoundFact => ({ kind: "said", label: `${s.kind} on ${longDay(s.on)}`, text: flat(line), who: whoSaid(line, people, s.with), href: s.href, ...(s.meeting ? { meeting: s.meeting } : {}) })))
    // One cut short could lose its "if".
    .filter((f) => f.text.length <= LINE_MAX);
  if (!lines.length) return [];
  const another = await namesAnotherClient(q, firmId, invoice.matterId, lines.map((f) => f.text));
  return lines
    .filter((_, i) => !another[i])
    .slice(0, SAID_MAX)
    .reverse();
}

/** Null when it isn't an invoice the reader can see, or it's still a draft. */
export async function reminderOn(q: Queryable, viewer: Viewer, invoiceId: string): Promise<ReminderFound | null> {
  const invoice = await readInvoiceOn(q, viewer.firm.id, invoiceId);
  if (!invoice?.number || !invoice.issuedOn) return null;
  const { matterId, clientId } = invoice;
  const zone = viewer.firm.timezone;
  const today = (await row<{ d: string; held: boolean; looks: boolean }>(q, `select private.billing_today($1)::text as d, private.reminders_paused($2) as held, private.views_matter_only($3) as looks`, [viewer.firm.id, invoiceId, matterId]))!;
  const input: ReminderFound["input"] = {
    to: invoice.recipients.filter((r) => r.kind === "to").map((r) => flat(r.name)).filter(Boolean),
    client: invoice.clientName,
    from: { name: viewer.name, firm: viewer.firm.name },
    invoice: { number: invoice.number, matter: invoice.matterName },
    today: new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: "UTC" }).format(new Date(`${today.d}T00:00:00Z`)),
    facts: [],
  };
  const no = (not: NoReminder): ReminderFound => ({ matterId, clientId, not, input });
  if (today.looks) return no("view_only");
  if (invoice.status !== "open" || invoice.amountDueCents <= 0 || !invoice.dueOn || invoice.daysPastDue <= 0) return no("not_due");
  if (today.held) return no("held");
  const payments = await readInvoicePaymentsOn(q, invoiceId);
  if (payments.reduce((n, p) => n + (p.status === "processing" ? p.amountCents : 0), 0) >= invoice.amountDueCents) return no("on_its_way");

  const credited = (await readCreditNotesOn(q, invoiceId)).filter((n) => n.status === "issued");
  const { agreements } = await signedAgreementsOn(q, viewer, { workspaceId: viewer.firm.id, matterId, clientId });
  input.facts = [
    invoiceFact(invoice),
    ...moneyFacts(invoice, payments, (await readInvoiceRefundsOn(q, invoiceId)) ?? []),
    ...credited.map((n): FoundFact => ({ kind: "payment", label: `Credit note ${n.number}`, href: `/invoices/${invoiceId}`, text: `A credit note of ${longDay(n.issuedOn)} took ${formatMoney(n.totalCents)} off this invoice.` })),
    ...(await emailFacts(q, invoiceId, zone)),
    ...(await saidFacts(q, invoice, viewer.firm.id, zone)),
    ...agreements
      .flatMap((a) => a.passages.filter((p) => p.kind === "text" && onPayingLate(p.text)).map((p): FoundFact => ({ kind: "terms", label: flat(a.title), href: `/agreements/${a.id}`, text: flat(p.text) })))
      .slice(0, TERMS_MAX),
  ];
  return { matterId, clientId, not: null, input };
}
