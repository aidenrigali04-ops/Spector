"use server";

import { reminderAt, type Reminder } from "@spector/core";
import { z } from "zod";
import type { RecordRef } from "@/server/crm/timeline";
import { viewOnlyWords } from "@/server/crm/view-only";
import { tryAsViewer, type DbError } from "@/server/sql";

/*
 * Tasks on a client, a person or a matter, as HubSpot's: a title, when it's due and when to remind (both on
 * the firm's clocks), who does it, and the matter it's about. Anyone in the firm can create, change,
 * complete or delete one; roles arrive with firm setup. Completing a task puts it on the timeline,
 * where the database lists finished tasks. As with activities, the page decides what to refresh.
 */

export interface TaskInput {
  title: string;
  /** When it's due; null for no due date. */
  dueAt: string | null;
  /** Counted back from dueAt; ignored without one. */
  reminder: Reminder;
  assigneeId: string;
  /** The record it's on. An edit keeps the record it was made on. */
  target: RecordRef | null;
  /** The matter it's about; null for the record itself. Left out, an edit keeps it. */
  matterId?: string | null;
  notes?: string;
}

export type TaskField = "title" | "dueAt" | "notes";
export type TaskResult = { ok: true; id: string } | { ok: false; message: string; field?: TaskField };
export type Done = { ok: true } | { ok: false; message: string };

const Target = z.object({ object: z.enum(["client", "person", "matter"]), id: z.uuid() });

const Input = z.object({
  title: z.string().trim().min(1, "Give the task a title.").max(300, "Keep the title under 300 characters."),
  dueAt: z.iso.datetime({ offset: true }).nullable(),
  reminder: z.enum(["none", "at_due", "hour_before", "day_before"]),
  assigneeId: z.uuid(),
  target: Target.nullable(),
  matterId: z.uuid().nullable().optional(),
  notes: z.string().max(5000, "Keep the notes under 5,000 characters.").optional(),
});

const FIELDS = new Set<string>(["title", "dueAt", "notes"]);
const GONE = "This task was deleted, or you no longer have access to it.";

type Checked = { ok: true; value: z.output<typeof Input> } | { ok: false; message: string; field?: TaskField };

function check(input: TaskInput): Checked {
  const parsed = Input.safeParse(input);
  if (parsed.success) return { ok: true, value: parsed.data };
  const issue = parsed.error.issues[0]!;
  const field = String(issue.path[0]);
  return FIELDS.has(field) ? { ok: false, message: issue.message, field: field as TaskField } : { ok: false, message: "That can't be saved. Check it and try again." };
}

/** What the database keeps of a task's input, in the firm's time zone. */
function fields(v: z.output<typeof Input>, timeZone: string) {
  return {
    title: v.title,
    notes: v.notes?.trim() || null,
    due_at: v.dueAt,
    remind_at: v.dueAt ? reminderAt(v.dueAt, v.reminder, timeZone) : null,
    assignee_id: v.assigneeId,
  };
}

function refusal(error: DbError, failed: string): string {
  const words = viewOnlyWords(error);
  if (words) return words;
  // A colleague who left the firm, or a matter that's gone, fails the foreign keys.
  if (error.code === "23503") return "The colleague or matter on this task was removed. Check it and try again.";
  console.error("[spector] Could not save a task", error);
  return failed;
}

/** Creates a task on a client, a person or a matter (one on a matter is its client's too). */
export async function createTask(input: TaskInput): Promise<TaskResult> {
  const checked = check(input);
  if (!checked.ok) return checked;
  const v = checked.value;
  const target = v.target;
  if (!target) return { ok: false, message: "That can't be saved. Check it and try again." };
  const { data, error } = await tryAsViewer(async (q, viewer) => {
    const f = fields(v, viewer.firm.timezone);
    const r = await q.query<{ id: string }>(
      `insert into public.tasks (workspace_id, title, notes, due_at, remind_at, assignee_id, client_id, person_id, matter_id)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9) returning id`,
      [
        viewer.firm.id,
        f.title,
        f.notes,
        f.due_at,
        f.remind_at,
        f.assignee_id,
        target.object === "client" ? target.id : null,
        target.object === "person" ? target.id : null,
        target.object === "matter" ? target.id : (v.matterId ?? null),
      ],
    );
    return r.rows[0]!.id;
  });
  if (error) return { ok: false, message: refusal(error, "Couldn't create the task. Try again.") };
  return { ok: true, id: data };
}

/** Saves changes to a task: its title, due time, reminder, who does it, its matter and notes. */
export async function editTask(id: string, input: TaskInput): Promise<TaskResult> {
  const checked = check(input);
  if (!checked.ok) return checked;
  if (!z.uuid().safeParse(id).success) return { ok: false, message: GONE };
  const v = checked.value;
  const { data, error } = await tryAsViewer(async (q, viewer) => {
    const f = fields(v, viewer.firm.timezone);
    const setMatter = v.matterId !== undefined;
    const r = await q.query(
      `update public.tasks set title = $2, notes = $3, due_at = $4, remind_at = $5, assignee_id = $6
         ${setMatter ? ", matter_id = $7" : ""}
       where id = $1 and deleted_at is null`,
      [id, f.title, f.notes, f.due_at, f.remind_at, f.assignee_id, ...(setMatter ? [v.matterId ?? null] : [])],
    );
    return r.affectedRows ?? 0;
  });
  if (error) return { ok: false, message: refusal(error, "Couldn't save the task. Try again.") };
  if (!data) return { ok: false, message: GONE };
  return { ok: true, id };
}

/** Checks a task off, which logs it on the timeline, or reopens it. Already so is fine. */
export async function setTaskDone(id: string, done: boolean): Promise<Done> {
  if (!z.uuid().safeParse(id).success) return { ok: false, message: GONE };
  const { data, error } = await tryAsViewer(async (q) => {
    const r = await q.query(
      `update public.tasks set completed_at = ${done ? "now()" : "null"}
       where id = $1 and deleted_at is null and completed_at is ${done ? "null" : "not null"}`,
      [id],
    );
    if (r.affectedRows) return true;
    // Nothing changed: it was already so (a second tab, a double click), or it's gone.
    const now = await q.query<{ done: boolean }>("select completed_at is not null as done from public.tasks where id = $1 and deleted_at is null", [id]);
    return now.rows[0] !== undefined && now.rows[0].done === done;
  });
  if (error) {
    const words = viewOnlyWords(error);
    if (words) return { ok: false, message: words };
    console.error("[spector] Could not complete or reopen a task", error);
    return { ok: false, message: done ? "Couldn't complete the task. Try again." : "Couldn't reopen the task. Try again." };
  }
  return data ? { ok: true } : { ok: false, message: GONE };
}

/** Deletes a task. Undo restores it. */
export async function deleteTask(id: string): Promise<Done> {
  return setDeleted(id, true);
}

/** Brings back a deleted task. */
export async function restoreTask(id: string): Promise<Done> {
  return setDeleted(id, false);
}

async function setDeleted(id: string, deleted: boolean): Promise<Done> {
  if (!z.uuid().safeParse(id).success) return { ok: false, message: "That task can't be found." };
  const { data, error } = await tryAsViewer(async (q) => {
    const r = await q.query(
      `update public.tasks set deleted_at = ${deleted ? "now()" : "null"} where id = $1 and deleted_at is ${deleted ? "null" : "not null"}`,
      [id],
    );
    return r.affectedRows ?? 0;
  });
  if (error) {
    const words = viewOnlyWords(error);
    if (words) return { ok: false, message: words };
    console.error("[spector] Could not delete or restore a task", error);
    return { ok: false, message: deleted ? "Couldn't delete the task. Try again." : "Couldn't restore the task. Try again." };
  }
  if (!data) return { ok: false, message: deleted ? "It was already deleted, or you no longer have access to it." : "It was already restored." };
  return { ok: true };
}
