import "server-only";
import { checkDisputeFile, DISPUTE_ANSWER_MAX, DISPUTE_FILES_BYTES, DISPUTE_FILES_TOO_BIG } from "@spector/core";
import type { Queryable } from "@spector/db";
import type { InvoiceDispute } from "@/lib/billing-pay";
import { firmDbFromEnv } from "@/lib/db";
import { row, rows, tryAsViewer, type DbError } from "@/server/sql";
import { readInvoiceOn } from "./invoice";
import { storedInvoicePdf } from "./pdf";
import { privateFiles } from "./private-files";
import { paymentProvider } from "./provider";

/*
 * Disputes on the server (M5, slice 4d): read as the member, who sees those on invoices they see; answered as the member,
 * with the files stored beside the answer; and worked as the server, which hands answers to the processor and lets the
 * bank decide on the firm's billing clock.
 */

type Env = Record<string, string | undefined>;

/** Whether the live database has disputes yet: a deploy's code is on for a few minutes before its migration. */
export async function hasDisputes(q: Queryable): Promise<boolean> {
  return (await row<{ on: boolean }>(q, `select to_regclass('public.payment_disputes') is not null as "on"`))?.on === true;
}

/** An invoice's disputes, oldest first. */
export async function readInvoiceDisputesOn(q: Queryable, invoiceId: string): Promise<InvoiceDispute[]> {
  if (!(await hasDisputes(q))) return [];
  return rows<InvoiceDispute>(
    q,
    `select d.id::text as id, d.payment_id::text as "paymentId", d.status, d.reason, d.amount_cents::float8 as "amountCents", d.credit_cents::float8 as "creditCents", d.fee_cents::float8 as "feeCents",
            d.opened_on::text as "openedOn", d.respond_by::text as "respondBy", d.decides_on::text as "decidesOn", d.closed_on::text as "closedOn", d.answer,
            (d.responded_at at time zone coalesce(w.timezone, 'UTC'))::date::text as "respondedOn",
            (select coalesce(nullif(pr.display_name, ''), pr.email) from public.profiles pr where pr.id = d.responded_by) as "respondedByName",
            d.accepted_at is not null as accepted,
            coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'name', f.name, 'sizeBytes', f.size_bytes) order by f.position)
                      from public.payment_dispute_files f where f.dispute_id = d.id), '[]'::jsonb) as files
       from public.payment_disputes d join public.workspaces w on w.id = d.workspace_id
      where d.invoice_id = $1 order by d.created_at, d.id`,
    [invoiceId],
  );
}

const EXT: Record<string, string> = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png" };
const evidence = privateFiles("dispute-evidence", Object.values(EXT));

/** A file that went to the bank, for whoever sees its dispute. */
export async function readDisputeFileOn(q: Queryable, fileId: string): Promise<{ name: string; type: string; bytes: Buffer } | null> {
  if (!(await hasDisputes(q))) return null;
  const found = await row<{ path: string; name: string; type: string }>(q, "select path, name, content_type as type from public.payment_dispute_files where id = $1", [fileId]);
  const bytes = found ? await evidence.read(found.path) : null;
  return found && bytes ? { name: found.name, type: found.type, bytes } : null;
}

export interface DisputeAnswer {
  text: string;
  files: { name: string; type: string; bytes: Buffer }[];
  /** Send the invoice's own PDF too. */
  withInvoice: boolean;
}

export type DisputeAnswered = { ok: true; invoiceId: string } | { ok: false; message: string };

const GONE = "This dispute is gone, or you no longer have access to its invoice.";

export function disputeRefusal(error: DbError, what: string): { ok: false; message: string } {
  const said = error.message ?? "";
  if (error.code === "23503") return { ok: false, message: GONE };
  if (error.code === "SP403") return { ok: false, message: "Only the matter's lead attorney, an admin or the owner can answer a dispute." };
  if (error.code === "SP409") return { ok: false, message: "This dispute has already been answered. Reload to see it." };
  if (error.code === "23514" && /time to answer/.test(said)) return { ok: false, message: "The bank's time for an answer has passed. Reload to see the dispute as it stands." };
  if (error.code === "23514" && /4 MB/.test(said)) return { ok: false, message: DISPUTE_FILES_TOO_BIG };
  if (error.code === "23514" && /up to 5 files/.test(said)) return { ok: false, message: "The bank takes up to 5 files." };
  console.error(`[spector] Could not ${what}`, error.code, said);
  return { ok: false, message: "Something went wrong. Try again." };
}

/**
 * Sends the bank the firm's one answer. The database takes the answer first (it checks who asks, the time left and the
 * files), then the files are stored; if one can't be, nothing is answered. The processor has it next: if that fails, the
 * next billing run hands it over.
 */
export async function answerDispute(disputeId: string, answer: DisputeAnswer, env: Env = process.env): Promise<DisputeAnswered> {
  // A form sends each line break as two characters, and the box counted one.
  const text = answer.text.replace(/\r\n?/g, "\n").trim();
  if (text === "" || text.length > DISPUTE_ANSWER_MAX) return { ok: false, message: "Write what the bank should know, in up to 5,000 characters." };
  for (const [i, f] of answer.files.entries()) {
    const problem = checkDisputeFile({ type: f.type, size: f.bytes.length }, answer.files.slice(0, i).map((o) => ({ size: o.bytes.length })));
    if (problem) return { ok: false, message: `${f.name}: ${problem}` };
  }
  const stored: string[] = [];
  const { data, error } = await tryAsViewer(async (q, v) => {
    const found = (await hasDisputes(q))
      ? await row<{ invoiceId: string }>(q, `select invoice_id::text as "invoiceId" from public.payment_disputes where id = $1`, [disputeId])
      : null;
    if (!found) return { problem: GONE };
    const files = [...answer.files];
    if (answer.withInvoice) {
      const invoice = await readInvoiceOn(q, v.firm.id, found.invoiceId);
      if (!invoice) return { problem: GONE };
      const pdf = { name: `Invoice ${invoice.number}.pdf`, type: "application/pdf", bytes: await storedInvoicePdf(q, v.firm.id, invoice, env) };
      const problem = checkDisputeFile({ type: pdf.type, size: pdf.bytes.length }, files.map((f) => ({ size: f.bytes.length })));
      if (problem) return { problem: `With the invoice's PDF, that's too much. ${problem}` };
      files.unshift(pdf);
    }
    const at = Date.now();
    const placed = files.map((f, i) => ({ ...f, path: `${v.firm.id}/${disputeId}/${at}-${i + 1}.${EXT[f.type]}` }));
    await row(q, "select 1 as one from public.dispute_respond($1, $2, $3::jsonb)", [
      disputeId,
      text,
      JSON.stringify(placed.map((f) => ({ path: f.path, name: f.name, content_type: f.type, size_bytes: f.bytes.length }))),
    ]);
    for (const f of placed) {
      stored.push(f.path);
      await evidence.store(f.path, f.bytes, f.type, env);
    }
    return { invoiceId: found.invoiceId, firmId: v.firm.id };
  });
  if (error) {
    await Promise.all(stored.map((path) => evidence.remove(path, env).catch(() => undefined)));
    return disputeRefusal(error, "answer a dispute");
  }
  if ("problem" in data) return { ok: false, message: data.problem! };
  await handOver(data.firmId, env);
  return { ok: true, invoiceId: data.invoiceId };
}

/** Lets the client's bank keep the money. */
export async function acceptDisputeOn(disputeId: string, env: Env = process.env): Promise<DisputeAnswered> {
  const { data, error } = await tryAsViewer(async (q, v) => ({
    firmId: v.firm.id,
    ...(await row<{ invoiceId: string }>(q, `select d.invoice_id::text as "invoiceId" from public.dispute_accept($1) d`, [disputeId]))!,
  }));
  if (error) return disputeRefusal(error, "accept a dispute");
  await handOver(data.firmId, env);
  return { ok: true, invoiceId: data.invoiceId };
}

/** What the firm said is written down; if the processor can't be told now, the next billing run tells it. */
async function handOver(firmId: string, env: Env): Promise<void> {
  try {
    await workDisputes(firmId, env);
  } catch (err) {
    console.error("[spector] A dispute was answered but the processor wasn't told yet", err);
  }
}

/**
 * Works the disputes that are due, for one firm or all: hands over what the firm answered, closes those it accepted or
 * ran out of time on, and asks for the bank's decision when its day has come. Returns how many moved on.
 */
export async function workDisputes(firmId: string | null, env: Env = process.env): Promise<number> {
  const db = await firmDbFromEnv(env);
  if (!db) throw new Error("There is no firm database (set SPECTOR_DATABASE_URL).");
  const due = await db.asServer(async (q) =>
    (await hasDisputes(q)) ? rows<{ id: string; step: "submit" | "lose" | "decide"; answer: string | null }>(q, "select w.provider_id as id, w.step, w.answer from public.disputes_to_work($1) w", [firmId]) : [],
  );
  const provider = paymentProvider(env);
  let worked = 0;
  for (const d of due) {
    // One the processor refuses doesn't hold up the rest; it is tried again on the next run.
    try {
      if (d.step === "submit") await provider.submitEvidence(d.id);
      else if (d.step === "lose") await provider.closeDispute(d.id);
      else await provider.decideDispute(d.id, d.answer);
      worked++;
    } catch (error) {
      console.error("[spector] A dispute could not be moved on", error);
    }
  }
  return worked;
}

/** The most a request with an answer and its files may hold: the bank's limit, and room for the form around them. */
export const MAX_ANSWER_BYTES = DISPUTE_FILES_BYTES + 128 * 1024;
