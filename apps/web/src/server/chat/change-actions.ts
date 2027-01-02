"use server";

import { randomUUID } from "node:crypto";
import { z } from "zod";
import { addDays, ChangeProposal, REQUIRED_MESSAGE, zonedTime } from "@spector/core";
import { DOC_SCHEMA, newSuggestionId, suggestReplace } from "@spector/core/docs";
import { createEvent, deleteEvent } from "@/app/(paper)/(app)/calendar/actions";
import { saveProperty } from "@/app/(paper)/(app)/clients/property-actions";
import { createTask, deleteTask } from "@/app/(paper)/(app)/clients/task-actions";
import { deleteTimeEntry, saveTimeEntry } from "@/app/(paper)/(app)/invoices/time/actions";
import { runAgreementAction } from "@/server/agreements/run";
import { MatterMove, moveMatterAsViewer } from "@/server/crm/matter-move";
import { getDocumentOn } from "@/server/docs/queries";
import { saveDraft } from "@/server/messages/actions";
import { openDirect } from "@/server/messages/people-actions";
import { saveDocumentText } from "@/server/docs/save";
import { asViewer, rows } from "@/server/sql";
import { getViewer } from "@/server/viewer";

/*
 * What a change card's Confirm does for a document and an agreement (chat actions, slice 2). Each runs as the
 * signed-in member through the section's own code, so its permissions and checks apply: a document edit is saved
 * into the document as a suggestion (nothing is changed outright), and an agreement change is one of the
 * agreement's own actions on a draft. An event's move goes through the calendar's action from the card itself.
 */

export type ChangeResult = { ok: true; href: string } | { ok: false; message: string };

const DOC_GONE = "That document can't be found.";
const DOC_FAILED = "Couldn't add the suggestion. Try again.";

/** Writes the edit into the document as a suggestion by the member, for whoever edits it to accept or reject. */
export async function confirmDocumentEdit(raw: unknown): Promise<ChangeResult> {
  const parsed = ChangeProposal.safeParse(raw);
  if (!parsed.success || parsed.data.kind !== "edit_document") return { ok: false, message: DOC_FAILED };
  const p = parsed.data;
  const viewer = await getViewer();
  const doc = await asViewer((q, v) => getDocumentOn(q, v, p.documentId));
  if (!doc || doc.removed) return { ok: false, message: DOC_GONE };
  if (doc.role !== "editor") return { ok: false, message: "You can read this document but not edit it." };
  const content = suggestReplace(doc.content, p.find, p.replace, { id: newSuggestionId(), by: viewer.id, name: viewer.name }, p.everywhere === true);
  if (!content) return { ok: false, message: "Those words aren't in the document as they were. Open it to make the change." };
  const saved = await saveDocumentText(doc.id, { schema: DOC_SCHEMA, revision: doc.revision, attempt: randomUUID(), content }, { userId: viewer.id });
  if ("revision" in saved) return { ok: true, href: `/docs/${doc.id}` };
  if ("locked" in saved) return { ok: false, message: `${saved.locked.holder_name ?? "Someone"} is editing this document. Try again when they're done.` };
  if ("stale" in saved) return { ok: false, message: "The document just changed. Try again." };
  if ("removed" in saved) return { ok: false, message: DOC_GONE };
  if ("error" in saved && saved.error === "read_only") return { ok: false, message: "This document can't be edited right now." };
  if ("error" in saved && saved.error === "missing") return { ok: false, message: DOC_GONE };
  return { ok: false, message: DOC_FAILED };
}

/** Makes the change to the draft agreement, as the member. */
export async function confirmAgreementChange(raw: unknown, back = false): Promise<ChangeResult> {
  const parsed = ChangeProposal.safeParse(raw);
  if (!parsed.success || parsed.data.kind !== "change_agreement") return { ok: false, message: "Couldn't change the agreement. Try again." };
  const { agreementId, change, title } = parsed.data;
  const run = (name: Parameters<typeof runAgreementAction>[0], input: Record<string, unknown>) => runAgreementAction(name, { agreement_id: agreementId, ...input }, "chat");
  let result: Awaited<ReturnType<typeof run>>;
  if (back) {
    // Taken back through the same actions: the title it had, the value it held (only while it still reads as the card
    // set it), the words it said (only while the new words are there once). A passage added, or words taken out, isn't.
    if (change.action === "rename") result = await run("rename_agreement", { title });
    else if (change.action === "set_variable") result = await run("set_agreement_variables", { values: { [change.key]: change.was ?? "" }, expected: { [change.key]: change.value } });
    else if (change.action === "replace_text" && change.replace.trim() !== "") result = await run("replace_agreement_text", { find: change.replace, replace: change.find });
    else return { ok: false, message: "That can't be taken back from here. Open the agreement to change it." };
  } else {
    result =
      change.action === "rename"
        ? await run("rename_agreement", { title: change.title })
        : change.action === "set_variable"
          ? await run("set_agreement_variables", { values: { [change.key]: change.value } })
          : change.action === "replace_text"
            ? await run("replace_agreement_text", { find: change.find, replace: change.replace })
            : await run("add_agreement_text", { markup: change.markup, ...(change.after ? { after: change.after } : {}) });
  }
  return result.ok ? { ok: true, href: `/agreements/${agreementId}` } : { ok: false, message: result.message };
}

/**
 * Sets the field of the client or the matter, as the member, through the record's own save: it goes through only
 * while the field still holds what the card showed. `back` puts back what it held, on the same terms.
 */
/** A matter's stage isn't a property: it moves through its pipeline, which checks what the stage needs. */
const STAGE = "stage";
async function moveStage(id: string, from: string | null, to: string | null): Promise<ChangeResult> {
  // Not the matter page's own action: that one reads the page again, which would put the stored chat in place of this card and its Undo (seen live, 2026-12-31).
  const input = MatterMove.safeParse({ id, stageId: to, expectedStageId: from });
  if (!input.success) return { ok: false, message: "Couldn't move the matter. Try again." };
  const moved = await moveMatterAsViewer(input.data);
  if (moved.ok) return { ok: true, href: `/matters/${id}` };
  switch (moved.reason) {
    case "view_only":
      return { ok: false, message: "This matter is shared with you to view, so you can't move it." };
    case "closing":
    case "reopening":
      return { ok: false, message: "A matter closes and opens again on its own page. Open the matter to do that." };
    case "changed":
      return { ok: false, message: `The matter was moved${moved.by ? ` by ${moved.by}` : ""} since Spector read it. Open the matter to see it.` };
    case "not_ready":
      return { ok: false, message: `It can't open yet: it waits for ${moved.blockers.map((b) => (b === "conflicts" ? "cleared conflicts" : "a signed engagement")).join(" and ")}.` };
    case "required":
      return { ok: false, message: `That stage needs more first. ${moved.missing.map((m) => REQUIRED_MESSAGE[m]).join(" ")} Open the matter to fill it in.` };
    default:
      return { ok: false, message: "Couldn't move the matter. Try again." };
  }
}

export async function confirmFieldChange(raw: unknown, back = false): Promise<ChangeResult> {
  const parsed = ChangeProposal.safeParse(raw);
  if (!parsed.success || parsed.data.kind !== "set_field") return { ok: false, message: "Couldn't change the record. Try again." };
  const p = parsed.data;
  if (p.object === "matter" && p.property === STAGE) return moveStage(p.recordId, back ? p.value : p.was, back ? p.was : p.value);
  const saved = await saveProperty({ object: p.object, id: p.recordId, property: p.property, expected: back ? p.value : p.was, value: back ? p.was : p.value });
  if (saved.ok) return { ok: true, href: `/${p.object === "client" ? "clients" : "matters"}/${p.recordId}` };
  if (saved.reason === "changed") return { ok: false, message: `${p.label} was changed${saved.by ? ` by ${saved.by}` : ""} since Spector read it. Open the record to see it.` };
  return { ok: false, message: saved.message };
}

/** The member's own unsent draft in a channel (not in a thread), or null. Their own row, by row-level security. */
const draftIn = (channelId: string): Promise<string | null> =>
  asViewer(async (q) => {
    const [d] = await rows<{ text: string }>(q, "select text from public.message_drafts where channel_id = $1 and user_id = (select auth.uid()) and thread_parent_id is null", [channelId]);
    return d?.text ?? null;
  });

/**
 * Saves the message as the member's unsent draft in the channel, through the messages' own save; nothing is posted.
 * A draft the member already has there is never replaced. `back` removes the draft, while it is still as it was saved.
 */
export async function confirmMessageDraft(raw: unknown, back = false): Promise<ChangeResult> {
  const parsed = ChangeProposal.safeParse(raw);
  if (!parsed.success || parsed.data.kind !== "draft_message") return { ok: false, message: "Couldn't save the draft. Try again." };
  const p = parsed.data;
  // A direct message is opened here, on the member's yes: the same one every time for the same colleague.
  const opened = p.channelId ?? (p.to ? await openDirect([p.to]).then((r) => (r.ok ? r.data : null)) : null);
  if (!opened) return { ok: false, message: "Couldn't open that conversation. Open Messages and write it there." };
  const href = `/messages/${opened}`;
  const now = await draftIn(opened);
  if (back) {
    if (now === null) return { ok: true, href };
    if (now !== p.text) return { ok: false, message: "The draft was edited since. Open the channel to change or remove it." };
    await saveDraft(opened, { text: "", mentions: [] });
    return (await draftIn(opened)) === null ? { ok: true, href } : { ok: false, message: "Couldn't remove the draft. Open the channel to remove it." };
  }
  if (now !== null && now !== p.text) return { ok: false, message: "You already have an unsent draft in that channel. Send or clear it first." };
  await saveDraft(opened, { text: p.text, mentions: [] });
  // The save says nothing when it is refused: the draft is read back.
  return (await draftIn(opened)) === p.text ? { ok: true, href } : { ok: false, message: "Couldn't save the draft. That channel may not be open to you." };
}

/** A task's due time when only its day is chosen, on the firm's clocks, as everywhere tasks are made. */
const DUE_TIME = "09:00";
const Id = z.string().uuid();
const NOT_MADE = "Couldn't make that. Check the card and try again.";

/** What a card made, and when it was last changed: once somebody has changed it since, Undo leaves it. */
export interface Made {
  id: string;
  as: string;
}
export type MadeResult = { ok: true; href: string; made: Made } | { ok: false; message: string };
type NewKind = "add_task" | "add_event" | "log_time" | "start_agreement";
const TABLE: Record<NewKind, string> = { add_task: "tasks", add_event: "events", log_time: "time_entries", start_agreement: "agreements" };
/** When it was last changed. Null when it's gone, or isn't theirs to see. */
const lastChanged = (kind: NewKind, id: string): Promise<string | null> =>
  asViewer(async (q) => (await rows<{ at: string }>(q, `select updated_at::text as at from public.${TABLE[kind]} where id = $1${kind === "log_time" ? "" : " and deleted_at is null"}`, [id]))[0]?.at ?? null);

/**
 * Makes what a card proposes (a task, an event, a time entry, a draft agreement) as the signed-in member, through that
 * product's own action, so its checks and permissions apply. `made` is what `undoNew` takes back.
 */
export async function confirmNew(raw: unknown): Promise<MadeResult> {
  const parsed = ChangeProposal.safeParse(raw);
  if (!parsed.success) return { ok: false, message: NOT_MADE };
  const p = parsed.data;
  const made = async (r: { ok: true; id: string } | { ok: false; message: string }, href: (id: string) => string): Promise<MadeResult> =>
    r.ok ? { ok: true, href: href(r.id), made: { id: r.id, as: (await lastChanged(p.kind as NewKind, r.id)) ?? "" } } : { ok: false, message: r.message };
  if (p.kind === "add_task") {
    const { timezone } = (await getViewer()).firm;
    const target = p.on.matterId ? { object: "matter" as const, id: p.on.matterId } : { object: "client" as const, id: p.on.clientId };
    const r = await createTask({ title: p.title, dueAt: p.day ? zonedTime(p.day, p.time ?? DUE_TIME, timezone) : null, reminder: p.day && p.remind ? "at_due" : "none", assigneeId: p.assignee.id, target, notes: p.notes });
    return made(r, () => (p.on.matterId ? `/matters/${p.on.matterId}` : `/clients/${p.on.clientId}`));
  }
  if (p.kind === "add_event") {
    if (!p.day) return { ok: false, message: "Choose the day." };
    const { timezone } = (await getViewer()).firm;
    const when = p.time ? { allDay: false, startsAt: zonedTime(p.day, p.time.from, timezone), endsAt: zonedTime(p.day, p.time.to, timezone) } : { allDay: true, startDate: p.day, endDate: addDays(p.day, 1) };
    const r = await createEvent({ kind: p.type, title: p.title, ...when, timeZone: timezone, ...(p.on.matterId ? { matterId: p.on.matterId } : { clientId: p.on.clientId }), description: p.notes });
    return made(r, (id) => `/calendar/event/${id}`);
  }
  if (p.kind === "log_time") {
    if (!p.on.matterId || !p.minutes) return { ok: false, message: "Say how long it took." };
    const r = await saveTimeEntry(null, null, { matterId: p.on.matterId, workDate: p.day, minutes: p.minutes, narrative: p.title, billable: "billable" });
    return made(r, () => `/invoices/time?week=${p.day}`);
  }
  if (p.kind === "start_agreement") {
    const r = await runAgreementAction("create_agreement", { template_id: p.template?.id ?? null, client_id: p.on.clientId, matter_id: p.on.matterId, title: p.title }, "chat");
    if (!r.ok) return { ok: false, message: r.message };
    const { agreement_id: id } = r.data as { agreement_id: string };
    return made({ ok: true, id }, () => `/agreements/${id}`);
  }
  return { ok: false, message: NOT_MADE };
}

const CHANGED_SINCE: Record<NewKind, string> = {
  add_task: "The task has been changed since. Open it to delete it.",
  add_event: "The event has been changed since. Open it to delete it.",
  log_time: "The time entry has been changed since. Open your time to delete it.",
  start_agreement: "The agreement has been changed since. Open it to delete it.",
};

/** Takes back what a card made, through the same product's own delete, while it's still as it was made. */
export async function undoNew(kind: NewKind, { id, as }: Made): Promise<{ ok: true } | { ok: false; message: string }> {
  if (!Object.hasOwn(TABLE, kind) || !Id.safeParse(id).success) return { ok: false, message: NOT_MADE };
  const now = await lastChanged(kind, id);
  if (now !== null && now !== as) return { ok: false, message: CHANGED_SINCE[kind] };
  const r =
    kind === "add_task"
      ? await deleteTask(id)
      : kind === "add_event"
        ? await deleteEvent(id)
        : kind === "log_time"
          ? await deleteTimeEntry(id)
          : kind === "start_agreement"
            ? await runAgreementAction("delete_agreement", { agreement_id: id }, "chat")
            : { ok: false as const, message: NOT_MADE };
  return r.ok ? { ok: true } : { ok: false, message: r.message };
}
