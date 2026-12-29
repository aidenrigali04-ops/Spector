"use server";

import { BILLABLE_KINDS, isActivityCode, isTaskCode, MAX_CENTS } from "@spector/core";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { TimerState, WorkItem } from "@/lib/billing-time";
import { receiptProblem } from "@/lib/receipts";
import { receiptPath, removeReceipt, storeReceipt } from "@/server/billing/receipts";
import { timerOn, unbilledOn } from "@/server/billing/time";
import { onlyViews, viewOnly, viewOnlyWords } from "@/server/crm/view-only";
import { row, tryAsViewer, type DbError } from "@/server/sql";

/*
 * M5, Slice 2a: recording time and expenses, the timer, and rates. Each is one database function that checks who
 * asks; these turn its refusals into what the person reads.
 */

export type Done<T = object> = ({ ok: true } & T) | { ok: false; message: string; stale?: true };

const FAILED = "Something went wrong. Try again.";
const Id = z.uuid();
const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

function refusal(error: DbError, what: string): { ok: false; message: string; stale?: true } {
  const said = error.message ?? "";
  const looks = viewOnlyWords(error);
  if (looks) return { ok: false, message: looks };
  if (error.code === "SP409") return { ok: false, message: "This changed in another tab. Reload to see the latest.", stale: true };
  if (error.code === "23503") return { ok: false, message: "That matter or person wasn't found, or you can't record on it." };
  if (error.code === "42501") {
    if (/staff/.test(said)) return { ok: false, message: "Staff accounts don't record time." };
    if (/rates/.test(said)) return { ok: false, message: "Only an admin or the owner sets rates." };
    return { ok: false, message: "That's someone else's to change. Ask them or an admin." };
  }
  if (error.code === "23514") {
    if (/no such expense type/.test(said)) return { ok: false, message: "This expense type was removed. Choose another." };
    if (/on an invoice|was on an invoice/.test(said)) return { ok: false, message: "This is on an invoice. Remove it from the invoice first." };
    return { ok: false, message: "Something here isn't valid. Check the hours, the amount and the date." };
  }
  console.error(`[spector] Could not ${what}`, error.code, error.message);
  return { ok: false, message: FAILED };
}

const paths = () => {
  revalidatePath("/invoices/time");
  revalidatePath("/invoices/expenses");
};

const Entry = z.object({
  matterId: Id,
  timekeeperId: Id.nullable().optional(),
  workDate: Day,
  minutes: z.number().int().min(1).max(1440),
  narrative: z.string().max(2000),
  billable: z.enum(BILLABLE_KINDS),
  rateCents: z.number().int().min(0).max(99_999_999).nullable().optional(),
  /** Left out, the entry keeps the code it has; null is none. */
  taskCode: z.string().refine(isTaskCode).nullable().optional(),
  activityCode: z.string().refine(isActivityCode).nullable().optional(),
});
export type EntryInput = z.infer<typeof Entry>;

/** Records a time entry (id null) or edits one at the version it was read. */
export async function saveTimeEntry(id: string | null, version: number | null, input: EntryInput): Promise<Done<{ id: string; version: number }>> {
  const parsed = Entry.safeParse(input);
  if (!parsed.success || (id !== null && !Id.safeParse(id).success)) return { ok: false, message: "Check the matter, the hours and the date." };
  const e = parsed.data;
  const fields: Record<string, unknown> = {
    matter_id: e.matterId,
    work_date: e.workDate,
    minutes: e.minutes,
    narrative: e.narrative.trim(),
    billable: e.billable,
  };
  if (e.timekeeperId) fields.timekeeper_id = e.timekeeperId;
  if (e.rateCents !== undefined && e.rateCents !== null) fields.rate_cents = e.rateCents;
  if (e.taskCode !== undefined) fields.task_code = e.taskCode;
  if (e.activityCode !== undefined) fields.activity_code = e.activityCode;
  const { data, error } = await tryAsViewer((q) =>
    row<{ id: string; version: number }>(q, "select id::text as id, version from public.time_entry_save($1, $2, $3::jsonb)", [id, version, JSON.stringify(fields)]),
  );
  if (error) return refusal(error, "save a time entry");
  paths();
  return { ok: true, id: data!.id, version: data!.version };
}

export async function deleteTimeEntry(id: string): Promise<Done> {
  if (!Id.safeParse(id).success) return { ok: false, message: FAILED };
  const { error } = await tryAsViewer((q) => q.query("select public.time_entry_delete($1)", [id]));
  if (error) {
    if (/kept on its record/.test(error.message)) return { ok: false, message: "This was on an invoice that's now void, so it stays on the record. Mark it non-billable instead." };
    return refusal(error, "delete a time entry");
  }
  paths();
  return { ok: true };
}

const Expense = z.object({
  matterId: Id,
  incurredOn: Day,
  // One of the firm's, by its key: the database says whether it has it.
  expenseType: z.string().regex(/^[a-z][a-z0-9_]{0,39}$/),
  description: z.string().trim().min(1).max(2000),
  quantity: z.number().int().min(1).max(100000),
  unitCents: z.number().int().min(0).max(MAX_CENTS),
  billable: z.boolean(),
});
export type ExpenseInput = z.infer<typeof Expense>;

/**
 * Records or edits an expense; a receipt file (PDF or image, up to 4 MB) is stored with it. With no `input` only
 * the receipt is attached, which an expense already on an invoice still allows. A receipt comes through
 * /api/billing/expenses, since an action's request is cut off at 1 MB.
 */
export async function saveExpense(id: string | null, version: number | null, input: ExpenseInput | null, receipt: FormData | null): Promise<Done<{ id: string; version: number }>> {
  const parsed = input === null ? null : Expense.safeParse(input);
  if ((parsed !== null && !parsed.success) || (id !== null && !Id.safeParse(id).success)) return { ok: false, message: "Check the matter, the description and the amount." };
  const file = receipt?.get("receipt");
  const upload = file instanceof File && file.size > 0 ? file : null;
  if (parsed === null && (id === null || version === null || upload === null)) return { ok: false, message: "Choose a receipt to attach." };
  const problem = upload && receiptProblem(upload);
  if (problem) return { ok: false, message: problem };
  const x = parsed?.data;
  const fields = x
    ? {
        matter_id: x.matterId,
        incurred_on: x.incurredOn,
        expense_type: x.expenseType,
        description: x.description,
        quantity: x.quantity,
        unit_cents: x.unitCents,
        billable: x.billable,
      }
    : null;
  const { data, error } = await tryAsViewer(async (q, v) => {
    // The database checks who asks (and the version) before any file is stored: a receipt alone is an empty save first.
    const saved = (await row<{ id: string; version: number }>(q, "select id::text as id, version from public.expense_save($1, $2, $3::jsonb)", [id, version, JSON.stringify(fields ?? {})]))!;
    if (!upload) return saved;
    const path = receiptPath(v.firm.id, saved.id, upload.name, upload.type);
    await storeReceipt(path, Buffer.from(await upload.arrayBuffer()), upload.type);
    try {
      return (await row<{ id: string; version: number }>(q, "select id::text as id, version from public.expense_save($1, $2, $3::jsonb)", [saved.id, saved.version, JSON.stringify({ receipt_path: path })]))!;
    } catch (err) {
      await removeReceipt(path).catch(() => undefined);
      throw err;
    }
  });
  if (error) return refusal(error, "save an expense");
  paths();
  return { ok: true, id: data!.id, version: data!.version };
}

export async function deleteExpense(id: string): Promise<Done> {
  if (!Id.safeParse(id).success) return { ok: false, message: FAILED };
  const { error } = await tryAsViewer((q) => q.query("select public.expense_delete($1)", [id]));
  if (error) return refusal(error, "delete an expense");
  paths();
  return { ok: true };
}

/** The timer: start (on a matter; one running is saved first), pause, resume, note, stop (saves an entry), discard. */
export async function timerAction(
  action: "start" | "pause" | "resume" | "note" | "stop" | "discard",
  args: { matterId?: string; narrative?: string } = {},
): Promise<Done<{ timer: TimerState | null; savedMinutes?: number }>> {
  if (action === "start" && !Id.safeParse(args.matterId).success) return { ok: false, message: "Choose a matter." };
  const narrative = (args.narrative ?? "").slice(0, 2000);
  const { data, error } = await tryAsViewer(async (q) => {
    let savedMinutes: number | undefined;
    if (action === "start") await q.query("select public.timer_start($1, $2)", [args.matterId, narrative]);
    else if (action === "pause") await q.query("select public.timer_pause()");
    else if (action === "resume") await q.query("select public.timer_resume()");
    else if (action === "note") await q.query("select public.timer_note($1)", [narrative]);
    else if (action === "discard") await q.query("select public.timer_discard()");
    else savedMinutes = (await row<{ minutes: number | null }>(q, "select minutes from public.timer_stop($1)", [args.narrative ?? null]))?.minutes ?? undefined;
    return { timer: await timerOn(q), savedMinutes };
  });
  // Starting one saves the one that's running first, whichever matter that's on.
  if (error && onlyViews(error) && (action === "start" || action === "stop")) return { ok: false, message: await timerInTheWay(args.matterId) };
  if (error) return refusal(error, `${action} the timer`);
  if (action === "stop" || action === "start") paths();
  return { ok: true, ...data! };
}

/** Why no time was saved: the matter they chose is one they can only view, or the timer they left running is on one. */
async function timerInTheWay(chosen?: string): Promise<string> {
  if (chosen && (await viewOnly("matter", chosen))) return "You can view this matter, not log time on it.";
  return "Your timer is on a matter you can only view now, so its time can't be saved. Ask an admin to log it, then discard the timer.";
}

/** Sets a rate (admins and the owner): a timekeeper's default, or for a client or a matter, from a day. */
export async function setRate(input: { timekeeperId: string; clientId: string | null; matterId: string | null; rateCents: number; from: string }): Promise<Done> {
  const parsed = z
    .object({ timekeeperId: Id, clientId: Id.nullable(), matterId: Id.nullable(), rateCents: z.number().int().min(0).max(99_999_999), from: Day })
    .safeParse(input);
  if (!parsed.success) return { ok: false, message: "Check the timekeeper, the rate and the date." };
  const r = parsed.data;
  const { error } = await tryAsViewer((q, v) =>
    q.query("select public.billing_set_rate($1, $2, $3, $4, $5, $6)", [v.firm.id, r.timekeeperId, r.clientId, r.matterId, r.rateCents, r.from]),
  );
  if (error) return refusal(error, "set a rate");
  revalidatePath("/invoices/rates");
  return { ok: true };
}

export async function deleteRate(id: string): Promise<Done> {
  if (!Id.safeParse(id).success) return { ok: false, message: FAILED };
  const { error } = await tryAsViewer((q) => q.query("select public.billing_delete_rate($1)", [id]));
  if (error) return refusal(error, "delete a rate");
  revalidatePath("/invoices/rates");
  return { ok: true };
}

/** A matter's unbilled work, for "Add unbilled work" on a draft. */
export async function readUnbilledWork(matterId: string): Promise<Done<{ items: WorkItem[] }>> {
  if (!Id.safeParse(matterId).success) return { ok: false, message: FAILED };
  const { data, error } = await tryAsViewer((q, v) => unbilledOn(q, v.firm.id, matterId));
  if (error) return refusal(error, "read unbilled work");
  return { ok: true, items: data! };
}
