import "server-only";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Queryable } from "@spector/db";
import { billingEmail, retainerEmail, type BillingEmailKind, type EmailLetterhead, type EmailRecipient, type RetainerEmailKind } from "@/lib/billing-email";
import { drawnLogo, logoSize, type Letterhead } from "@/lib/billing-letterhead";
import { firmDbFromEnv } from "@/lib/db";
import { siteUrl } from "@/lib/env";
import { localDataDir, localDbOn } from "@/lib/local-db";
import { row, rows } from "@/server/sql";
import { readCreditNotesOn } from "./credit-notes";
import { readInvoiceOn } from "./invoice";
import { drawnLogoBytes, letterheadOn } from "./letterhead";
import { payLinkHash, payLinkToken, retainerLinkToken } from "./pay-link";
import { storedCreditNotePdf, storedInvoicePdf } from "./pdf";

/*
 * Sending billing's email (M5, slice 3b). A member queues an email (`invoice_send`), the scheduled job queues
 * reminders, and a payment queues its receipt; this takes what is queued, writes each one (the words, the pay link,
 * the PDF) and hands it to the mail server. The database keeps who and what, never the words or the link.
 *
 * Where mail goes: to the SMTP server in `SPECTOR_SMTP_URL`, from `SPECTOR_EMAIL_FROM`. On this computer's local
 * database, with neither set, each email is written to `<data dir>/sent-email` and nothing leaves the machine.
 * Hosted with neither set, email is off: nothing is queued, and the screens say so.
 */

type Env = Record<string, string | undefined>;

export interface OutgoingEmail {
  from: { name: string; address: string };
  to: { name: string; address: string }[];
  cc: { name: string; address: string }[];
  replyTo: string | null;
  subject: string;
  text: string;
  html: string;
  /** One with a `cid` is a picture in the email, not a file beside it. */
  attachments: { filename: string; content: Buffer; contentType: string; cid?: string }[];
}

/** A local email as kept on disk: the PDF's bytes are counted, not kept. */
export interface LocalEmail extends Omit<OutgoingEmail, "attachments"> {
  id: string;
  kind: BillingEmailKind | RetainerEmailKind;
  at: string;
  attachments: { filename: string; bytes: number; cid?: string }[];
}

const ADDRESS = /^[^@\s<>"]+@[^@\s<>"]+\.[^@\s<>"]+$/;

function smtp(env: Env): { url: string; from: string } | null {
  const url = env.SPECTOR_SMTP_URL?.trim();
  const from = env.SPECTOR_EMAIL_FROM?.trim();
  if (!url || !from || !/^smtps?:\/\//.test(url) || !ADDRESS.test(from)) return null;
  return { url, from };
}

/** Whether billing can send email here: a mail server is set, or this is the local database (mail stays on disk). */
export const emailOn = (env: Env = process.env) => (smtp(env) !== null && Boolean(siteUrl(env))) || localDbOn(env);

const localDir = (env: Env) => join(localDataDir(env), "sent-email");

/** The emails written on this computer, oldest first. Empty anywhere else. */
export function readLocalEmails(env: Env = process.env): LocalEmail[] {
  if (!localDbOn(env)) return [];
  let names: string[];
  try {
    names = readdirSync(localDir(env)).filter((n) => n.endsWith(".json"));
  } catch {
    return [];
  }
  return names
    .map((n) => JSON.parse(readFileSync(join(localDir(env), n), "utf8")) as LocalEmail)
    .sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id));
}

async function hand(mail: OutgoingEmail, id: string, kind: LocalEmail["kind"], env: Env): Promise<void> {
  const server = smtp(env);
  if (server) {
    const { createTransport } = await import("nodemailer");
    // Short waits: a mail server that hangs fails this try, long before the claim on the row lapses.
    const transport = createTransport({ url: server.url, connectionTimeout: 15_000, greetingTimeout: 15_000, socketTimeout: 30_000 });
    try {
      await transport.sendMail({
        from: { name: mail.from.name, address: server.from },
        to: mail.to,
        cc: mail.cc.length ? mail.cc : undefined,
        replyTo: mail.replyTo ?? undefined,
        subject: mail.subject,
        text: mail.text,
        html: mail.html,
        attachments: mail.attachments,
      });
    } finally {
      transport.close();
    }
    return;
  }
  if (!localDbOn(env)) throw new Error("no mail server is set");
  mkdirSync(localDir(env), { recursive: true });
  const kept: LocalEmail = { ...mail, id, kind, at: new Date().toISOString(), attachments: mail.attachments.map((a) => ({ filename: a.filename, bytes: a.content.length, ...(a.cid ? { cid: a.cid } : {}) })) };
  writeFileSync(join(localDir(env), `${kept.at.replace(/[:.]/g, "-")}-${id}.json`), JSON.stringify(kept, null, 2));
}

/** One email to send: about an invoice, or about a retainer request. */
type Claimed = ClaimedFor & ({ kind: BillingEmailKind; invoiceId: string } | { kind: RetainerEmailKind; retainerId: string });

interface ClaimedFor {
  id: string;
  firmId: string;
  reminderOffset: number | null;
  amountCents: number | null;
  to: EmailRecipient[];
  cc: EmailRecipient[];
  note: string | null;
  requestedBy: string | null;
  paymentId: string | null;
  creditNoteId: string | null;
  refundId: string | null;
}

/** Where the pay page lives: the site's address, or this computer's on a local database. */
function baseUrl(env: Env): string | null {
  return siteUrl(env) ?? (localDbOn(env) ? `http://localhost:${env.PORT?.trim() || "3000"}` : null);
}

const METHODS: Record<string, string> = { card: "Card", bank_transfer: "Bank transfer", check: "Check", wire: "Wire", cash: "Cash", trust_transfer: "Transfer from trust", other: "Other" };
const paidBy = (method: string, last4: string | null) => (method === "card" && last4 ? `Card ending ${last4}` : (METHODS[method] ?? null));

const named = (r: EmailRecipient) => ({ name: r.name.replace(/[\r\n"<>]/g, " ").trim(), address: r.email });

const aboutRetainer = (c: Claimed): c is Extract<Claimed, { retainerId: string }> => c.kind === "retainer" || c.kind === "retainer_receipt";

/** The address a reply goes to: whoever asked for this email or, for one nobody asked for, whoever last sent one about the same thing. */
async function replyTo(q: Queryable, about: "invoice_id" | "retainer_id", id: string, requestedBy: string | null): Promise<string | null> {
  const sender = await row<{ email: string | null }>(
    q,
    `select p.email from public.profiles p
     where p.id = coalesce($1::uuid, (select o.requested_by from public.email_outbox o
                                      where o.${about} = $2 and o.requested_by is not null order by o.created_at desc limit 1))`,
    [requestedBy, id],
  );
  return sender?.email && ADDRESS.test(sender.email) ? sender.email : null;
}

const fromFirm = (firmName: string, letterhead: Letterhead | null, env: Env) => ({
  name: (letterhead?.senderName ?? firmName).replace(/[\r\n"<>]/g, " ").trim(),
  address: smtp(env)?.from ?? "billing@spector.local",
});

/** The firm's one address for replies, when its brand has one. */
const firmReplyTo = (letterhead: Letterhead | null) => (letterhead?.replyTo && ADDRESS.test(letterhead.replyTo) ? letterhead.replyTo : null);

const LOGO_CID = "letterhead@spector";

/** The firm's letterhead for one email: what is written, and the logo that goes in it. */
async function emailLetterhead(q: Queryable, letterhead: Letterhead | null): Promise<{ letterhead: EmailLetterhead | null; picture: OutgoingEmail["attachments"] }> {
  if (!letterhead) return { letterhead: null, picture: [] };
  const logo = drawnLogo(letterhead);
  const content = await drawnLogoBytes(q, letterhead);
  const { color, contact } = letterhead;
  if (!logo || !content) return { letterhead: { color, contact }, picture: [] };
  const { width, height } = logoSize(logo, 200, 48);
  return {
    letterhead: { color, contact, picture: { src: `cid:${LOGO_CID}`, width: width && Math.round(width), height: Math.round(height) } },
    picture: [{ filename: "logo.png", content, contentType: "image/png", cid: LOGO_CID }],
  };
}

/** Writes an email about a retainer request as it stands now, with the link it is paid from. */
async function writeRetainer(q: Queryable, c: Extract<Claimed, { retainerId: string }>, env: Env): Promise<OutgoingEmail> {
  const r = await row<{ firmName: string; matterName: string; amountCents: number; leftCents: number; dueOn: string; note: string | null; open: boolean; askedBy: string | null }>(
    q,
    `select w.name as "firmName", m.name as "matterName", r.amount_cents::float8 as "amountCents", private.retainer_left_cents(r.id)::float8 as "leftCents",
            r.due_on::text as "dueOn", r.note, r.status = 'open' as "open", r.created_by::text as "askedBy"
     from public.retainer_requests r join public.matters m on m.id = r.matter_id join public.workspaces w on w.id = r.workspace_id where r.id = $1`,
    [c.retainerId],
  );
  if (!r) throw new Error("the request is gone");
  const brand = await letterheadOn(q, c.firmId);
  const { letterhead, picture } = await emailLetterhead(q, brand);
  let payUrl: string | null = null;
  if (r.open && r.leftCents > 0) {
    const base = baseUrl(env);
    if (!base) throw new Error("the site's address is not set");
    const token = retainerLinkToken(c.retainerId, env);
    await q.query("select public.retainer_pay_link_register($1, $2)", [c.retainerId, payLinkHash(token)]);
    payUrl = `${base.replace(/\/$/, "")}/pay/${token}`;
  }
  const payment = c.paymentId
    ? await row<{ on: string; method: string; last4: string | null }>(
        q,
        `select p.received_on::text as "on", p.method::text as method, p.card_last4 as last4 from public.payments p where p.retainer_id = $1 and p.id = $2`,
        [c.retainerId, c.paymentId],
      )
    : null;
  return {
    from: fromFirm(r.firmName, brand, env),
    to: c.to.map(named),
    cc: c.cc.map(named),
    replyTo: firmReplyTo(brand) ?? (await replyTo(q, "retainer_id", c.retainerId, c.requestedBy)) ?? (await replyTo(q, "retainer_id", c.retainerId, r.askedBy)),
    ...retainerEmail({
      kind: c.kind,
      firmName: r.firmName,
      letterhead,
      matterName: r.matterName,
      amountCents: r.amountCents,
      leftCents: r.leftCents,
      dueOn: r.dueOn,
      to: c.to,
      payUrl,
      note: r.note,
      paidCents: c.amountCents,
      paidOn: payment?.on ?? null,
      paidBy: payment ? paidBy(payment.method, payment.last4) : null,
    }),
    attachments: picture,
  };
}

/** Writes one claimed email about an invoice as it stands now, with its pay link and its PDF. */
async function write(q: Queryable, c: Claimed, env: Env): Promise<OutgoingEmail> {
  if (aboutRetainer(c)) return writeRetainer(q, c, env);
  const invoice = await readInvoiceOn(q, c.firmId, c.invoiceId);
  if (!invoice || !invoice.number) throw new Error("the invoice is gone");
  const base = baseUrl(env);
  let payUrl: string | null = null;
  if (invoice.status === "open" && invoice.amountDueCents > 0) {
    if (!base) throw new Error("the site's address is not set");
    const token = payLinkToken(invoice.id, env);
    await q.query("select public.invoice_pay_link_ensure($1, $2)", [invoice.id, payLinkHash(token)]);
    payUrl = `${base.replace(/\/$/, "")}/pay/${token}`;
  }
  // A receipt says when and how its payment was made.
  const payment =
    c.kind === "receipt" && c.paymentId
      ? await row<{ on: string; method: string; last4: string | null }>(
          q,
          `select p.received_on::text as "on", p.method::text as method, p.card_last4 as last4 from public.payments p
           where p.invoice_id = $1 and p.id = $2`,
          [invoice.id, c.paymentId],
        )
      : null;
  // A reminder is worded for the day it goes, which can be days after its step came up.
  const days =
    c.kind === "reminder" && invoice.dueOn
      ? ((await row<{ d: number }>(q, "select (private.billing_today($1) - $2::date)::int as d", [c.firmId, invoice.dueOn]))?.d ?? null)
      : null;
  const credit = c.kind === "credit_note" ? ((await readCreditNotesOn(q, invoice.id)).find((n) => n.id === c.creditNoteId) ?? null) : null;
  if (c.kind === "credit_note" && !credit) throw new Error("the credit note is gone");
  const refund =
    c.kind === "refund" && c.refundId
      ? await row<{ method: string; last4: string | null; arrives: string | null; credit: string | null }>(
          q,
          `select r.method::text as method, p.card_last4 as last4, r.settles_on::text as arrives, n.number as credit
             from public.refunds r join public.payments p on p.id = r.payment_id left join public.credit_notes n on n.id = r.credit_note_id
            where r.invoice_id = $1 and r.id = $2`,
          [invoice.id, c.refundId],
        )
      : null;
  if (c.kind === "refund" && !refund) throw new Error("the refund is gone");
  const processing = credit || refund ? await row<{ c: number }>(q, "select private.invoice_in_flight_cents($1)::float8 as c", [invoice.id]) : null;
  const withPdf = c.kind !== "receipt" && c.kind !== "refund";
  const pdf = credit ? await storedCreditNotePdf(q, c.firmId, invoice, credit, env) : withPdf ? await storedInvoicePdf(q, c.firmId, invoice, env) : null;
  const brand = invoice.firm.letterhead ?? null;
  const { letterhead, picture } = await emailLetterhead(q, brand);
  const words = billingEmail({
    kind: c.kind,
    firmName: invoice.firm.name,
    letterhead,
    number: invoice.number,
    matterName: invoice.matterName,
    totalCents: invoice.totalCents,
    amountDueCents: invoice.amountDueCents,
    invoiceVoid: invoice.status === "void",
    creditedCents: invoice.creditedCents,
    clientCreditCents: invoice.clientCreditCents,
    dueOn: invoice.dueOn,
    replacesNumber: invoice.revisionOf?.number ?? null,
    creditNumber: credit?.number ?? refund?.credit ?? null,
    creditNote: credit?.note ?? null,
    keptCents: credit ? credit.keptCents + credit.creditBackCents : 0,
    processingCents: Number(processing?.c ?? 0),
    refundTo: refund ? (refund.method === "bank_transfer" ? "Your bank account" : paidBy(refund.method, refund.last4)) : null,
    // A day belongs to a bank transfer; a card's waits only where the bank is refusing it.
    refundArrivesOn: refund?.method === "bank_transfer" ? refund.arrives : null,
    to: c.to,
    payUrl,
    note: c.note,
    reminderOffset: c.kind === "reminder" ? (days ?? c.reminderOffset) : null,
    amountCents: c.amountCents,
    paidOn: payment?.on ?? null,
    paidBy: payment ? paidBy(payment.method, payment.last4) : null,
    pdfAttached: withPdf,
  });
  return {
    from: fromFirm(invoice.firm.name, brand, env),
    to: c.to.map(named),
    cc: c.cc.map(named),
    replyTo: firmReplyTo(brand) ?? (await replyTo(q, "invoice_id", invoice.id, c.requestedBy)),
    ...words,
    attachments: pdf ? [...picture, { filename: `${credit ? "Credit note" : "Invoice"} ${(credit?.number ?? invoice.number).replace(/[^A-Za-z0-9-]/g, "-")}.pdf`, content: pdf, contentType: "application/pdf" }] : picture,
  };
}

/** Why an email wasn't sent, in a few words safe to keep: never the mail server's address or its reply in full. */
function reason(error: unknown): string {
  const e = error as { code?: unknown; responseCode?: unknown; message?: unknown };
  if (typeof e.responseCode === "number") return `The mail server answered ${e.responseCode}`;
  if (typeof e.code === "string" && /^[A-Z_]{3,30}$/.test(e.code)) return `The mail server could not be reached (${e.code})`;
  const said = typeof e.message === "string" ? e.message : "";
  return /^(the invoice is gone|the credit note is gone|the refund is gone|the request is gone|the site's address is not set|no mail server is set)$/.test(said) ? said : "The email could not be sent";
}

/**
 * Sends what is queued and due, for one firm or all of them: up to twenty emails a run. One that fails is tried
 * again later by the database's count; it never holds up the rest. With email off, nothing is taken.
 */
export async function deliverDueEmail(firmId: string | null, env: Env = process.env): Promise<{ sent: number; failed: number }> {
  if (!emailOn(env)) return { sent: 0, failed: 0 };
  const db = await firmDbFromEnv(env);
  if (!db) throw new Error("There is no firm database (set SPECTOR_DATABASE_URL).");
  let sent = 0;
  let failed = 0;
  // One at a time: a row is claimed only when it is about to be sent, so a slow run never holds the rest.
  for (let n = 0; n < 20; n++) {
    const [c] = await db.asServer((q) =>
      rows<Claimed>(
        q,
        `select o.id::text as id, o.workspace_id::text as "firmId", o.invoice_id::text as "invoiceId", to_jsonb(o) ->> 'retainer_id' as "retainerId", o.kind, o.reminder_offset as "reminderOffset",
                o.amount_cents::float8 as "amountCents", o.to_recipients as "to", o.cc_recipients as cc, o.note, o.requested_by::text as "requestedBy",
                o.payment_id::text as "paymentId", to_jsonb(o) ->> 'credit_note_id' as "creditNoteId",
                to_jsonb(o) ->> 'refund_id' as "refundId"
         from public.email_outbox_claim(1, $1) o`,
        [firmId],
      ),
    );
    if (!c) break;
    let error: string | null = null;
    try {
      const mail = await db.asServer((q) => write(q, c, env));
      await hand(mail, c.id, c.kind, env);
    } catch (err) {
      error = reason(err);
      console.error("[spector] A billing email was not sent:", error);
    }
    try {
      await db.asServer((q) => q.query("select public.email_outbox_finish($1, $2, $3)", [c.id, error === null, error]));
    } catch (err) {
      // The row stays as sending and is taken up again in ten minutes; the rest still go.
      console.error("[spector] A billing email's outcome was not recorded", err);
    }
    if (error === null) sent++;
    else failed++;
  }
  return { sent, failed };
}

/** The scheduled job's part: queue the reminders that are due, then send what is queued. */
export async function runBillingEmail(firmId: string | null, env: Env = process.env): Promise<{ queued: number; sent: number; failed: number }> {
  if (!emailOn(env)) return { queued: 0, sent: 0, failed: 0 };
  const db = await firmDbFromEnv(env);
  if (!db) throw new Error("There is no firm database (set SPECTOR_DATABASE_URL).");
  const queued = (await db.asServer((q) => row<{ n: number }>(q, "select public.invoice_reminders_queue($1) as n", [firmId])))?.n ?? 0;
  return { queued: Number(queued), ...(await deliverDueEmail(firmId, env)) };
}

export interface InvoiceEmailRow {
  id: string;
  kind: BillingEmailKind;
  status: "queued" | "sending" | "sent" | "failed" | "skipped";
  createdAt: string;
}

/** An invoice's emails as the member sees them, newest first. */
export async function readInvoiceEmailsOn(q: Queryable, invoiceId: string): Promise<InvoiceEmailRow[]> {
  const found = await rows<InvoiceEmailRow>(
    q,
    `select o.id::text as id, o.kind, o.status, o.created_at as "createdAt" from public.email_outbox o where o.invoice_id = $1 order by o.created_at desc, o.id limit 50`,
    [invoiceId],
  );
  return found.map((e) => ({ ...e, createdAt: new Date(e.createdAt).toISOString() }));
}

export interface ReminderSettings {
  on: boolean;
  offsets: number[];
}

export async function readReminderSettingsOn(q: Queryable, firmId: string): Promise<ReminderSettings> {
  const s = await row<{ on: boolean; offsets: number[] }>(q, `select b.reminders_on as "on", b.reminder_offsets as offsets from public.billing_settings b where b.workspace_id = $1`, [firmId]);
  return { on: s?.on ?? false, offsets: (s?.offsets ?? []).map(Number) };
}
