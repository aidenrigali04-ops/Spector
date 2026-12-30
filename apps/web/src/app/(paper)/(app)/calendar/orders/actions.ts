"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { type DbError, rows, tryAsViewer } from "@/server/sql";

/*
 * Amended scheduling orders (M2, Slice 7b): prepare one, approve it, or reject it. The database checks who may and
 * applies an approved order in one transaction; these say its refusals in the person's words.
 */

export type OrderResult = { ok: true; id: string } | { ok: false; message: string };
export type DecideResult = { ok: true } | { ok: false; message: string };

const DATE = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
/** The document a date was read from. The database checks the words are on that page. */
const SOURCE = z.object({ file: z.uuid(), page: z.number().int().min(1), sentence: z.string().min(1).max(1000) }).strict();
const PrepareBody = z.object({
  matterId: z.uuid(),
  title: z.string().max(300),
  orderDate: DATE,
  amends: z.string().max(300).nullable(),
  kind: z.enum(["supersedes", "adds"]),
  changes: z
    .array(z.union([z.object({ event: z.uuid(), date: DATE, source: SOURCE.optional() }), z.object({ title: z.string().max(300), date: DATE, source: SOURCE.optional() })]))
    .max(200),
});

/** Prepares an order on a matter: the events that move to new dates, and the deadlines it adds. */
export async function prepareScheduleChange(raw: unknown): Promise<OrderResult> {
  const body = PrepareBody.safeParse(raw);
  if (!body.success) return { ok: false, message: "Check the order: each change needs a date, and names stay under 300 characters." };
  const { matterId, title, orderDate, amends, kind, changes } = body.data;
  const { data, error } = await tryAsViewer((q) =>
    rows<{ id: string }>(q, "select public.prepare_schedule_change($1, $2, $3::date, $4, $5, $6::jsonb) as id", [
      matterId,
      title,
      orderDate,
      amends,
      kind,
      JSON.stringify(changes),
    ]),
  );
  if (error) return failed(error, "prepare an order", "That matter can't be found.");
  refresh();
  return { ok: true, id: data[0]!.id };
}

const ID = z.uuid();

/** Approves a pending order: every change applies, or none does. */
export async function applyScheduleChange(id: string): Promise<DecideResult> {
  if (!ID.safeParse(id).success) return { ok: false, message: GONE };
  const { error } = await tryAsViewer((q) => q.query("select public.apply_schedule_change($1)", [id]));
  if (error) return failed(error, "apply an order", GONE);
  refresh();
  return { ok: true };
}

/** Rejects a pending order, with an optional reason. Nothing on the calendar changes. */
export async function rejectScheduleChange(id: string, reason?: string): Promise<DecideResult> {
  if (!ID.safeParse(id).success || (reason !== undefined && (typeof reason !== "string" || reason.length > 500))) return { ok: false, message: GONE };
  const { error } = await tryAsViewer((q) => q.query("select public.reject_schedule_change($1, $2)", [id, reason?.trim() || null]));
  if (error) return failed(error, "reject an order", GONE);
  refresh();
  return { ok: true };
}

const GONE = "That order can't be found.";

function failed(error: DbError, what: string, gone: string): { ok: false; message: string } {
  // The database's own sentences say what's wrong and who may.
  if (["23514", "42501", "40001", "55000"].includes(error.code ?? "")) return { ok: false, message: error.message };
  if (error.code === "P0002") return { ok: false, message: gone };
  console.error(`[spector] Couldn't ${what}`, error);
  return { ok: false, message: "Something went wrong. Try again." };
}
