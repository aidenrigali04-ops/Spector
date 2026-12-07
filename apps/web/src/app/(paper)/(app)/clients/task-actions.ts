"use server";

import { reminderAt, type Reminder } from "@spector/core";
import { z } from "zod";
import type { RecordRef } from "@/server/crm/timeline";
import { createSupabase } from "@/server/supabase";
import { getViewer } from "@/server/viewer";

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

function refusal(error: { code?: string }, failed: string): string {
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
  if (!v.target) return { ok: false, message: "That can't be saved. Check it and try again." };
  const [viewer, supabase] = await Promise.all([getViewer(), createSupabase()]);
  const { data, error } = await supabase
    .from("tasks")
    .insert({
      workspace_id: viewer.firm.id,
      ...fields(v, viewer.firm.timezone),
      client_id: v.target.object === "client" ? v.target.id : null,
      person_id: v.target.object === "person" ? v.target.id : null,
      matter_id: v.target.object === "matter" ? v.target.id : (v.matterId ?? null),
    })
    .select("id")
    .single();
  if (error) return { ok: false, message: refusal(error, "Couldn't create the task. Try again.") };
  return { ok: true, id: data.id };
}

/** Saves changes to a task: its title, due time, reminder, who does it, its matter and notes. */
export async function editTask(id: string, input: TaskInput): Promise<TaskResult> {
  const checked = check(input);
  if (!checked.ok) return checked;
  if (!z.uuid().safeParse(id).success) return { ok: false, message: GONE };
  const v = checked.value;
  const [viewer, supabase] = await Promise.all([getViewer(), createSupabase()]);
  const { data, error } = await supabase
    .from("tasks")
    .update({ ...fields(v, viewer.firm.timezone), ...(v.matterId !== undefined ? { matter_id: v.matterId } : {}) })
    .eq("id", id)
    .is("deleted_at", null)
    .select("id");
  if (error) return { ok: false, message: refusal(error, "Couldn't save the task. Try again.") };
  if (!data.length) return { ok: false, message: GONE };
  return { ok: true, id };
}

/** Checks a task off, which logs it on the timeline, or reopens it. Already so is fine. */
export async function setTaskDone(id: string, done: boolean): Promise<Done> {
  if (!z.uuid().safeParse(id).success) return { ok: false, message: GONE };
  const supabase = await createSupabase();
  const query = supabase
    .from("tasks")
    .update({ completed_at: done ? new Date().toISOString() : null })
    .eq("id", id)
    .is("deleted_at", null);
  const { data, error } = await (done ? query.is("completed_at", null) : query.not("completed_at", "is", null)).select("id");
  if (error) {
    console.error("[spector] Could not complete or reopen a task", error);
    return { ok: false, message: done ? "Couldn't complete the task. Try again." : "Couldn't reopen the task. Try again." };
  }
  if (data.length) return { ok: true };
  // Nothing changed: it was already so (a second tab, a double click), or it's gone.
  const now = await supabase.from("tasks").select("completed_at").eq("id", id).is("deleted_at", null).maybeSingle();
  return now.data && (now.data.completed_at !== null) === done ? { ok: true } : { ok: false, message: GONE };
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
  const supabase = await createSupabase();
  const query = supabase
    .from("tasks")
    .update({ deleted_at: deleted ? new Date().toISOString() : null })
    .eq("id", id);
  const { data, error } = await (deleted ? query.is("deleted_at", null) : query.not("deleted_at", "is", null)).select("id");
  if (error) {
    console.error("[spector] Could not delete or restore a task", error);
    return { ok: false, message: deleted ? "Couldn't delete the task. Try again." : "Couldn't restore the task. Try again." };
  }
  if (!data.length) return { ok: false, message: deleted ? "It was already deleted, or you no longer have access to it." : "It was already restored." };
  return { ok: true };
}
