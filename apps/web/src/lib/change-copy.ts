import { formatHours, type ChangeProposal } from "@spector/core";
import { editLines } from "@spector/core/docs";
import { formatDay } from "./billing";

/** The words of a change card (chat actions, slice 2). Browser-safe. */
export const CHANGES_HEADING = "Confirm this change";
export const CHANGE_NOTE = "Nothing changes until you confirm.";
/** The reply, in place of a question back, when a card under it already offers the change asked for. */
export const CHANGE_OFFERED_COPY = "The change is on the card below. Nothing changes until you confirm it.";
/** Under a reply in a reopened chat, where its card was: cards are never stored. */
export const CHANGE_CARD_GONE_COPY = "A card offered a change here. Cards are not kept when a chat is reopened. If you did not confirm it, ask again.";
export const CONFIRM_CHANGE_COPY = "Confirm";
export const DISMISS_CHANGE_COPY = "Dismiss";
export const UNDO_CHANGE_COPY = "Undo";
export const CHANGE_DONE_COPY = "Moved.";
export const CHANGE_UNDONE_COPY = "Moved back.";
export const CHANGE_FAILED_COPY = "Couldn't move the event. Try again.";
export const CANCELLED_COPY = "Cancelled. It stays in the calendar's trash for 30 days.";
export const CANCEL_UNDONE_COPY = "Back on the calendar.";
export const CANCEL_FAILED_COPY = "Couldn't cancel the event. Try again.";
export const CANCEL_NOTE = "It leaves the calendar and can be brought back from the calendar's trash for 30 days.";

const DAY: Intl.DateTimeFormatOptions = { weekday: "short", month: "short", day: "numeric", year: "numeric" };
const TIME: Intl.DateTimeFormatOptions = { hour: "numeric", minute: "2-digit" };

/** "Tue, Dec 29, 2026, 2:00 PM to 2:30 PM EST", on the reader's clock (or `timeZone`), naming the zone. */
export function spanLine(span: { startsAt: string; endsAt: string } | { startDate: string; endDate: string }, timeZone?: string): string {
  if ("startDate" in span) {
    // An all-day event: its days as the calendar holds them, the end not included.
    const day = new Intl.DateTimeFormat("en-US", { ...DAY, timeZone: "UTC" });
    const first = new Date(`${span.startDate}T00:00:00Z`);
    const last = new Date(Date.parse(`${span.endDate}T00:00:00Z`) - 86_400_000);
    return last.getTime() <= first.getTime() ? `${day.format(first)}, all day` : `${day.format(first)} to ${day.format(last)}, all day`;
  }
  const zone = timeZone ? { timeZone } : {};
  const start = new Date(span.startsAt);
  const end = new Date(span.endsAt);
  const day = new Intl.DateTimeFormat("en-US", { ...DAY, ...zone });
  const sameDay = day.format(start) === day.format(end);
  const from = new Intl.DateTimeFormat("en-US", { ...DAY, ...TIME, ...zone }).format(start);
  const to = new Intl.DateTimeFormat("en-US", { ...(sameDay ? {} : DAY), ...TIME, ...zone, timeZoneName: "short" }).format(end);
  return `${from} to ${to}`;
}

export const SUGGESTED_COPY = "Added as a suggestion.";
export const AGREEMENT_CHANGED_COPY = "Changed.";
export const OPEN_DOCUMENT_COPY = "Open the document to accept or reject it";
export const OPEN_AGREEMENT_COPY = "Open the agreement";
export const FIELD_CHANGED_COPY = "Changed.";
export const FIELD_UNDONE_COPY = "Changed back.";
export const OPEN_CLIENT_COPY = "Open the client";
export const DRAFT_SAVED_COPY = "Saved as your draft.";
export const DRAFT_REMOVED_COPY = "Draft removed.";
export const OPEN_CHANNEL_COPY = "Open the channel to send it";
export const DRAFT_NOTE = "It goes in as your unsent draft in the firm's channel. Nothing is posted until you send it.";
/** What was made of each new thing, and where it opens. */
export const MADE_COPY = {
  add_task: { done: "Task made.", undone: "Task deleted.", open: "Open the tasks" },
  add_event: { done: "On the calendar.", undone: "Taken off the calendar.", open: "Open the event" },
  log_time: { done: "Time logged.", undone: "Time entry deleted.", open: "Open your time" },
  start_agreement: { done: "Agreement started, as a draft.", undone: "Draft deleted.", open: "Open the agreement" },
} as const;
export const MADE_FAILED_COPY = "Spector couldn't tell whether that was made. Look there before you try again.";
export const OPEN_MATTER_COPY = "Open the matter";
export const EDIT_NOTE = "It goes in as a suggestion: nothing in the document changes until someone accepts it there.";

/** Text as a card quotes it: on one line, cut with … when it is long. */
export function quoted(text: string, max = 280): string {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length > max ? `${line.slice(0, max - 1).trimEnd()}…` : line;
}

/** What a card says it will do: "Move Call with Tim Reyes", "Suggest a change to Engagement letter". */
export function changeTitle(p: ChangeProposal): string {
  const name = p.title.trim();
  if (p.kind === "move_event") return `Move ${name || "this event"}`;
  if (p.kind === "cancel_event") return `Cancel ${name || "this event"}`;
  if (p.kind === "edit_document") return `Suggest a change to ${name || "this document"}`;
  if (p.kind === "draft_message") return p.to ? `Draft a direct message to ${name || "a colleague"}` : `Draft a message in the ${name || "firm"} channel`;
  if (p.kind === "set_field" && p.property === "stage") return `Move ${name || "this matter"} to another stage`;
  if (p.kind === "set_field") return `Change ${p.label.toLowerCase()} of ${name || `this ${p.object}`}`;
  if (p.kind === "add_task") return `Make a task on ${p.on.name}`;
  if (p.kind === "add_event") return `Put a ${p.type} on the calendar for ${p.on.name}`;
  if (p.kind === "log_time") return `Log time on ${p.on.name}`;
  if (p.kind === "start_agreement") return `Start an agreement for ${p.on.name}`;
  if (p.change.action === "rename") return `Rename ${name || "this agreement"}`;
  if (p.change.action === "set_variable") return `Change ${p.change.key} in ${name || "this agreement"}`;
  if (p.change.action === "replace_text") return `${p.change.replace === "" ? "Take words out of" : "Change the words of"} ${name || "this agreement"}`;
  return `Add a passage to ${name || "this agreement"}`;
}

/** "Jan 8, 2027, 2:00 PM to 3:00 PM": the firm's clock, as it was said. */
const clockTime = (time: string) => `${Number(time.slice(0, 2)) % 12 || 12}:${time.slice(3)} ${Number(time.slice(0, 2)) < 12 ? "AM" : "PM"}`;
const onDay = (day: string | null, time: { from: string; to: string } | null = null) => (day ? `${formatDay(day)}${time ? `, ${clockTime(time.from)} to ${clockTime(time.to)}` : ""}` : "No date");

/** What a card for something new still needs before it can be confirmed; null when it has it all. */
export function changeWaits(p: ChangeProposal): string | null {
  if ((p.kind === "add_task" || p.kind === "add_event" || p.kind === "start_agreement") && !p.title.trim()) return "Give it a title.";
  if (p.kind === "add_event" && !p.day) return "Choose the day.";
  if (p.kind === "add_event" && p.time?.from === "23:59") return "11:59 PM is the end of the day. Clear the start to put it on all day.";
  if (p.kind === "add_event" && p.time && p.time.to <= p.time.from) return "It ends before it starts.";
  if (p.kind === "log_time" && !p.minutes) return "Say how long it took.";
  if (p.kind === "draft_message" && !p.text.trim()) return "Write the message.";
  return null;
}

/** What a card changes, as labelled lines: its before and after, or what's new. */
export function changeLines(p: ChangeProposal, timeZone?: string): { label: string; text: string }[] {
  if (p.kind === "move_event")
    return [{ label: "From", text: spanLine(p.from, timeZone) }, { label: "To", text: spanLine(p.to, timeZone) }, ...(p.at ? [{ label: "Repeats", text: `${p.repeats ?? "Yes"}. Only this one moves.` }] : [])];
  if (p.kind === "cancel_event") return [{ label: "When", text: spanLine(p.when, timeZone) }, ...(p.at ? [{ label: "Repeats", text: `${p.repeats ?? "Yes"}. Only this one is cancelled.` }] : [])];
  if (p.kind === "draft_message") return [{ label: p.to ? "To" : "Channel", text: quoted(p.title) }, { label: "Message", text: quoted(p.text, 1200) }];
  if (p.kind === "set_field") {
    const was = p.shown ? p.shown.was : p.was;
    return [{ label: "Now", text: was ? quoted(was) : "(empty)" }, { label: "New", text: quoted(p.shown?.value ?? p.value) }];
  }
  if (p.kind === "edit_document") {
    // One word or term changed in each place it stands: the places are counted, not listed.
    if (p.everywhere) return [{ label: "Now", text: `${quoted(p.find, 200)}${p.places ? `, in ${p.places} places` : ", everywhere"}` }, { label: "Suggested", text: p.replace ? quoted(p.replace, 200) : "(taken out)" }];
    // An edit of several paragraphs: each paragraph's words on a line of their own, the old over the new.
    const lines = editLines(p.find, p.replace) ?? [{ find: p.find, replace: p.replace }];
    const each = (text: (l: { find: string; replace: string }) => string) => lines.map((l) => quoted(text(l), Math.max(80, Math.floor(280 / lines.length)))).join("\n");
    return [{ label: "Now", text: each((l) => l.find) }, { label: "Suggested", text: p.replace ? each((l) => l.replace || "(taken out)") : "(taken out)" }];
  }
  if (p.kind === "add_task") return [{ label: "Task", text: quoted(p.title) }, { label: "For", text: p.assignee.name }, { label: "Due", text: `${onDay(p.day)}${p.day && p.time ? `, ${clockTime(p.time)}` : ""}${p.day && p.remind ? ", with a reminder" : ""}` }];
  if (p.kind === "add_event") return [{ label: "Title", text: quoted(p.title) }, { label: "When", text: onDay(p.day, p.time) }];
  if (p.kind === "log_time") return [{ label: "Time", text: p.minutes ? `${formatHours(p.minutes)} h, ${onDay(p.day)}` : onDay(p.day) }, { label: "Work", text: p.title ? quoted(p.title, 600) : "(nothing written)" }];
  if (p.kind === "start_agreement") return [{ label: "Title", text: quoted(p.title) }, { label: "From", text: p.template?.name ?? "Blank" }];
  const c = p.change;
  if (c.action === "rename") return [{ label: "Now", text: quoted(p.title) }, { label: "New", text: quoted(c.title) }];
  if (c.action === "set_variable") return [{ label: "Now", text: c.was ? quoted(c.was) : "(empty)" }, { label: "New", text: c.value ? quoted(c.value) : "(empty)" }];
  if (c.action === "replace_text") return [{ label: "Now", text: quoted(c.find, 600) }, { label: "New", text: c.replace === "" ? "(taken out)" : quoted(c.replace, 600) }];
  return [{ label: "After", text: c.after ? quoted(c.after, 120) : "the end of the agreement" }, { label: "Add", text: quoted(c.markup, 600) }];
}
