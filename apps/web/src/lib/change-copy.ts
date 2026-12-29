import type { ChangeProposal } from "@spector/core";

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

const DAY: Intl.DateTimeFormatOptions = { weekday: "short", month: "short", day: "numeric", year: "numeric" };
const TIME: Intl.DateTimeFormatOptions = { hour: "numeric", minute: "2-digit" };

/** "Tue, Dec 29, 2026, 2:00 PM to 2:30 PM EST", on the reader's clock (or `timeZone`), naming the zone. */
export function spanLine(span: { startsAt: string; endsAt: string }, timeZone?: string): string {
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
  if (p.kind === "edit_document") return `Suggest a change to ${name || "this document"}`;
  if (p.kind === "draft_message") return `Draft a message in the ${name || "firm"} channel`;
  if (p.kind === "set_field") return `Change ${p.label.toLowerCase()} of ${name || `this ${p.object}`}`;
  if (p.change.action === "rename") return `Rename ${name || "this agreement"}`;
  if (p.change.action === "set_variable") return `Change ${p.change.key} in ${name || "this agreement"}`;
  return `Add a passage to ${name || "this agreement"}`;
}

/** A card's before and after, as two labelled lines. */
export function changeLines(p: ChangeProposal, timeZone?: string): { label: string; text: string }[] {
  if (p.kind === "move_event") return [{ label: "From", text: spanLine(p.from, timeZone) }, { label: "To", text: spanLine(p.to, timeZone) }];
  if (p.kind === "draft_message") return [{ label: "Channel", text: quoted(p.title) }, { label: "Message", text: quoted(p.text, 1200) }];
  if (p.kind === "set_field") return [{ label: "Now", text: p.was ? quoted(p.was) : "(empty)" }, { label: "New", text: quoted(p.value) }];
  if (p.kind === "edit_document") return [{ label: "Now", text: quoted(p.find) }, { label: "Suggested", text: p.replace ? quoted(p.replace) : "(taken out)" }];
  const c = p.change;
  if (c.action === "rename") return [{ label: "Now", text: quoted(p.title) }, { label: "New", text: quoted(c.title) }];
  if (c.action === "set_variable") return [{ label: "Now", text: c.was ? quoted(c.was) : "(empty)" }, { label: "New", text: c.value ? quoted(c.value) : "(empty)" }];
  return [{ label: "After", text: c.after ? quoted(c.after, 120) : "the end of the agreement" }, { label: "Add", text: quoted(c.markup, 600) }];
}
