"use server";

import { z } from "zod";
import { filedUnread } from "@/server/portal/asks";
import { viewOnlyWords } from "@/server/crm/view-only";
import { tryAsViewer, type DbError } from "@/server/sql";
import { startMatterRecord } from "../matters/[id]/records/actions";

/*
 * M1 Slice 8: writing waiting items, promises and client updates. The database decides who may do what
 * (an attorney accepts a part and approves a held update) and which moves are allowed; these turn its
 * refusals into words. As with tasks, the page decides what to refresh.
 */

export type Done = { ok: true; id?: string } | { ok: false; message: string };

const GONE = "This was deleted, or you no longer have access to it.";
const INVALID = "That can't be saved. Check it and try again.";
const DAY = z.iso.date();

function refusal(error: DbError, failed: string): string {
  const words = viewOnlyWords(error);
  if (words) return words;
  if (error.code === "42501") {
    if (/attorney/i.test(error.message)) return error.message;
    return GONE;
  }
  // The triggers' own refusals are written for people ("A sent update can't be changed.").
  if (error.code === "23514" && /^[A-Z].*\.$/.test(error.message)) return error.message;
  if (error.code === "23503") return "Someone or something on this was removed. Check it and try again.";
  console.error("[spector] Could not save follow-through", error);
  return failed;
}

function firstIssue(err: z.ZodError): string {
  return err.issues[0]?.message ?? INVALID;
}

/* ───────────────────────────── waiting items ───────────────────────────── */

const ItemInput = z.object({
  matterId: z.uuid(),
  taskId: z.uuid().nullable().optional(),
  expectedResult: z.string().trim().min(1, "Say what you're waiting for.").max(300, "Keep it under 300 characters."),
  counterparty: z.string().trim().min(1, "Say who it's from.").max(200, "Keep it under 200 characters."),
  proofRequired: z.string().trim().max(500, "Keep it under 500 characters.").optional(),
  ownerId: z.uuid(),
  backupId: z.uuid().nullable().optional(),
  reviewOn: DAY,
  parts: z.array(z.string().trim().min(1).max(200, "Keep each part under 200 characters.")).max(20, "Up to 20 parts.").optional(),
});
export type WaitingItemInput = z.input<typeof ItemInput>;

/** Creates a waiting item with its parts; with no parts listed, the expected result is its one part. */
export async function createWaitingItem(input: WaitingItemInput): Promise<Done> {
  const parsed = ItemInput.safeParse(input);
  if (!parsed.success) return { ok: false, message: firstIssue(parsed.error) };
  const v = parsed.data;
  if (v.backupId && v.backupId === v.ownerId) return { ok: false, message: "The backup is someone other than the owner." };
  const labels = v.parts?.length ? v.parts : [v.expectedResult];
  const { data, error } = await tryAsViewer(async (q, viewer) => {
    const r = await q.query<{ id: string }>(
      `insert into public.waiting_items (workspace_id, matter_id, task_id, expected_result, counterparty, proof_required, owner_id, backup_id, review_on)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9) returning id`,
      [viewer.firm.id, v.matterId, v.taskId ?? null, v.expectedResult, v.counterparty, v.proofRequired || null, v.ownerId, v.backupId ?? null, v.reviewOn],
    );
    const id = r.rows[0]!.id;
    await q.query(
      `insert into public.waiting_item_parts (workspace_id, item_id, label, position)
       select $1, $2, label, ord from unnest($3::text[]) with ordinality as u(label, ord)`,
      [viewer.firm.id, id, labels],
    );
    return id;
  });
  if (error) return { ok: false, message: refusal(error, "Couldn't add the waiting item. Try again.") };
  return { ok: true, id: data };
}

/** Logs what came back for a part. It then waits for an attorney to accept it or send it back. */
export async function receivePart(partId: string, note: string): Promise<Done> {
  const parsed = z.object({ partId: z.uuid(), note: z.string().trim().max(1000, "Keep the note under 1,000 characters.") }).safeParse({ partId, note });
  if (!parsed.success) return { ok: false, message: firstIssue(parsed.error) };
  const { data, error } = await tryAsViewer(async (q) => {
    const r = await q.query("update public.waiting_item_parts set received_at = now(), received_note = $2 where id = $1 and received_at is null", [
      parsed.data.partId,
      parsed.data.note || null,
    ]);
    return r.affectedRows ?? 0;
  });
  if (error) return { ok: false, message: refusal(error, "Couldn't log what came back. Try again.") };
  if (!data) return { ok: false, message: "This part was already received, or you no longer have access to it." };
  return { ok: true };
}

/**
 * An attorney accepts a received part, or sends it back with a reason (it's outstanding again). What a client sent for it
 * in the portal is filed in the matter's Records as it's accepted, and then read there. `seen` is the last thing said on
 * that when the page was read: the database refuses a decision on what came in since.
 */
export async function reviewPart(partId: string, decision: "accepted" | "returned", note: string, seen: string | null = null): Promise<Done> {
  const parsed = z
    .object({
      partId: z.uuid(),
      decision: z.enum(["accepted", "returned"]),
      note: z.string().trim().max(1000, "Keep the note under 1,000 characters."),
      seen: z.uuid().nullable(),
    })
    .safeParse({ partId, decision, note, seen });
  if (!parsed.success) return { ok: false, message: firstIssue(parsed.error) };
  if (decision === "returned" && !parsed.data.note) return { ok: false, message: "Say why it's sent back." };
  const { data, error } = await tryAsViewer(async (q) => {
    await q.query("select set_config('spector.portal_seen', $1, true)", [seen ?? ""]);
    const r = await q.query("update public.waiting_item_parts set review = $2, review_note = $3 where id = $1", [parsed.data.partId, decision, parsed.data.note || null]);
    return r.affectedRows ?? 0;
  });
  if (error) return { ok: false, message: refusal(error, "Couldn't save the review. Try again.") };
  if (!data) return { ok: false, message: GONE };
  // It's accepted and filed either way: a file that can't be read says so in Records.
  if (decision === "accepted") await Promise.all((await filedUnread(parsed.data.partId)).map(startMatterRecord));
  return { ok: true };
}

/** Cancels a waiting item that's no longer needed. It moves to Closed. */
export async function cancelWaitingItem(itemId: string): Promise<Done> {
  if (!z.uuid().safeParse(itemId).success) return { ok: false, message: GONE };
  const { data, error } = await tryAsViewer(async (q) => {
    const r = await q.query("update public.waiting_items set cancelled_at = now() where id = $1 and cancelled_at is null and deleted_at is null", [itemId]);
    return r.affectedRows ?? 0;
  });
  if (error) return { ok: false, message: refusal(error, "Couldn't cancel it. Try again.") };
  if (!data) return { ok: false, message: GONE };
  return { ok: true };
}

/* ───────────────────────────── promises ───────────────────────────── */

const PromiseInput = z.object({
  clientId: z.uuid(),
  matterId: z.uuid().nullable(),
  words: z.string().trim().min(1, "Say what was promised.").max(500, "Keep it under 500 characters."),
  audienceId: z.uuid().nullable().optional(),
  dueOn: DAY,
  ownerId: z.uuid(),
  source: z.string().trim().max(200, "Keep it under 200 characters.").optional(),
});
export type PromiseInput = z.input<typeof PromiseInput>;

/** Records what the firm promised a client, and by when. */
export async function createPromise(input: PromiseInput): Promise<Done> {
  const parsed = PromiseInput.safeParse(input);
  if (!parsed.success) return { ok: false, message: firstIssue(parsed.error) };
  const v = parsed.data;
  const { data, error } = await tryAsViewer(async (q, viewer) => {
    const r = await q.query<{ id: string }>(
      `insert into public.client_promises (workspace_id, client_id, matter_id, words, audience_id, due_on, owner_id, source)
       values ($1, $2, $3, $4, $5, $6, $7, $8) returning id`,
      [viewer.firm.id, v.clientId, v.matterId, v.words, v.audienceId ?? null, v.dueOn, v.ownerId, v.source || null],
    );
    return r.rows[0]!.id;
  });
  if (error) return { ok: false, message: refusal(error, "Couldn't save the promise. Try again.") };
  return { ok: true, id: data };
}

/** Marks a promise kept (optionally by the delivered update that kept it), missed, or open again. */
export async function resolvePromise(promiseId: string, status: "open" | "kept" | "missed", keptUpdateId: string | null = null): Promise<Done> {
  const parsed = z.object({ id: z.uuid(), status: z.enum(["open", "kept", "missed"]), kept: z.uuid().nullable() }).safeParse({ id: promiseId, status, kept: keptUpdateId });
  if (!parsed.success) return { ok: false, message: GONE };
  const { data, error } = await tryAsViewer(async (q) => {
    const r = await q.query("update public.client_promises set status = $2, kept_update_id = $3 where id = $1 and deleted_at is null", [
      promiseId,
      status,
      status === "kept" ? keptUpdateId : null,
    ]);
    return r.affectedRows ?? 0;
  });
  if (error) return { ok: false, message: refusal(error, "Couldn't save the promise. Try again.") };
  if (!data) return { ok: false, message: GONE };
  return { ok: true };
}

/* ───────────────────────────── client updates ───────────────────────────── */

const UpdateInput = z.object({
  clientId: z.uuid(),
  matterId: z.uuid().nullable(),
  channel: z.enum(["email", "letter", "portal", "text", "other"]),
  body: z.string().trim().min(1, "Write what the client was told.").max(5000, "Keep it under 5,000 characters."),
  status: z.enum(["draft", "held", "sent"]),
});
export type UpdateInput = z.input<typeof UpdateInput>;

/** Writes a client update: a draft, held for an attorney's review, or already sent. */
export async function createUpdate(input: UpdateInput): Promise<Done> {
  const parsed = UpdateInput.safeParse(input);
  if (!parsed.success) return { ok: false, message: firstIssue(parsed.error) };
  const v = parsed.data;
  const { data, error } = await tryAsViewer(async (q, viewer) => {
    const r = await q.query<{ id: string }>(
      "insert into public.client_updates (workspace_id, client_id, matter_id, channel, body, status) values ($1, $2, $3, $4, $5, $6) returning id",
      [viewer.firm.id, v.clientId, v.matterId, v.channel, v.body, v.status],
    );
    return r.rows[0]!.id;
  });
  if (error) return { ok: false, message: refusal(error, "Couldn't save the update. Try again.") };
  return { ok: true, id: data };
}

/**
 * Moves an update: hold it for review, back to draft, approve and send, mark it sent, delivered (optionally
 * on an earlier date), or failed with a reason. The database refuses any other move.
 */
export async function moveUpdate(updateId: string, status: "draft" | "held" | "sent" | "delivered" | "failed", detail: { reason?: string; deliveredOn?: string } = {}): Promise<Done> {
  const parsed = z
    .object({
      id: z.uuid(),
      status: z.enum(["draft", "held", "sent", "delivered", "failed"]),
      reason: z.string().trim().max(500, "Keep the reason under 500 characters.").optional(),
      deliveredOn: z.iso.datetime({ offset: true }).optional(),
    })
    .safeParse({ id: updateId, status, ...detail });
  if (!parsed.success) return { ok: false, message: firstIssue(parsed.error) };
  if (status === "failed" && !parsed.data.reason) return { ok: false, message: "Say why it failed." };
  const { data, error } = await tryAsViewer(async (q) => {
    const r = await q.query(
      `update public.client_updates set status = $2,
         failed_reason = case when $2 = 'failed' then $3 else failed_reason end,
         delivered_at = case when $2 = 'delivered' then $4::timestamptz else delivered_at end
       where id = $1 and deleted_at is null`,
      [updateId, status, parsed.data.reason ?? null, parsed.data.deliveredOn ?? null],
    );
    return r.affectedRows ?? 0;
  });
  if (error) return { ok: false, message: refusal(error, "Couldn't save the update. Try again.") };
  if (!data) return { ok: false, message: GONE };
  return { ok: true };
}
