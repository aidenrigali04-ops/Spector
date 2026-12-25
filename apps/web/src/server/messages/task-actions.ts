"use server";

import type { MessageRow } from "@spector/core/messages";
import type { Queryable } from "@spector/db";
import { call, row, tryAsViewer } from "@/server/sql";
import { taskOptions, type TaskOptions } from "./tasks";
import { asLoaded, asResult, GONE, isId, postOnce, readRow, refusal, type Result } from "./write";

/*
 * Tasks from messages. A person makes the task and picks who does it; the database links it to the message, once, with
 * the version of the message they were looking at (`seen`: when it was edited, or else posted).
 */

export interface NewTask {
  /** Made by the browser, so a task asked for twice is made once. */
  id: string;
  title: string;
  ownerId: string;
  dueAt: string | null;
}

export async function loadTaskOptions(messageId: string): Promise<Result<TaskOptions>> {
  return asLoaded(() => taskOptions(messageId), "Couldn't load the firm's people and tasks.");
}

const link = (q: Queryable, messageId: string, taskId: string, seen: string) => q.query("select public.message_link_task($1, $2, $3::timestamptz)", [messageId, taskId, seen]);

/** Makes a task from a message, on the client or matter its channel is about. Made and linked together, or neither. */
export async function makeTask(messageId: string, seen: string, task: NewTask): Promise<Result<MessageRow>> {
  const title = typeof task?.title === "string" ? task.title.trim() : "";
  if (!title) return { ok: false, error: "Give the task a title." };
  if (title.length > 300) return { ok: false, error: "Keep the title under 300 characters." };
  if (!isId(messageId) || Number.isNaN(Date.parse(seen))) return { ok: false, error: GONE };
  if (!isId(task.id) || !isId(task.ownerId) || (task.dueAt !== null && Number.isNaN(Date.parse(task.dueAt)))) return { ok: false, error: "That task can't be made. Check it and try again." };
  const r = await tryAsViewer(async (q, viewer) => {
    const on = await row<{ client: string | null; matter: string | null }>(
      q,
      `select c.client_id as client, c.matter_id as matter from public.channel_messages m join public.channels c on c.id = m.channel_id
       where m.id = $1 and m.workspace_id = $2`,
      [messageId, viewer.firm.id],
    );
    if (!on) throw Object.assign(new Error(GONE), { code: "42501" });
    await q.query(
      // Asked again after an answer that was lost, it's as they have it now.
      `insert into public.tasks (id, workspace_id, title, due_at, assignee_id, client_id, matter_id) values ($1, $2, $3, $4, $5, $6, $7)
       on conflict (id) do update set title = excluded.title, due_at = excluded.due_at, assignee_id = excluded.assignee_id where tasks.created_by = $8`,
      [task.id, viewer.firm.id, title, task.dueAt, task.ownerId, on.client, on.matter, viewer.id],
    );
    await link(q, messageId, task.id, seen);
    return readRow(q, messageId);
  });
  // Whoever it was for has left the firm since the list was read.
  if (r.error?.code === "23503") return { ok: false, error: "That person isn't in the firm anymore. Pick someone else." };
  return r.error ? { ok: false, error: refusal(r.error) } : { ok: true, data: r.data };
}

/** Links a task that's already there. Linking it again changes nothing. */
export async function linkTask(messageId: string, seen: string, taskId: string): Promise<Result<MessageRow>> {
  if (!isId(messageId) || !isId(taskId) || Number.isNaN(Date.parse(seen))) return { ok: false, error: GONE };
  return asResult(async (q) => {
    await link(q, messageId, taskId, seen);
    return readRow(q, messageId);
  });
}

/** Tells the message's thread about its task: a reference, never its details. Refused if a reader couldn't open the task. */
export async function shareTask(messageId: string, taskId: string, clientMsgId: string): Promise<Result<MessageRow>> {
  if (!isId(messageId) || !isId(taskId) || !isId(clientMsgId)) return { ok: false, error: GONE };
  return postOnce(async (q) => readRow(q, await call<string>(q, "(public.message_share_task($1, $2, $3)).id", [messageId, taskId, clientMsgId])));
}
