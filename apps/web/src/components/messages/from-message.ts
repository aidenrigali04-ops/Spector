import { addDays } from "@spector/core";
import { bodyText, isValidBody, type MessageRow } from "@spector/core/messages";
import type { Place } from "./use-messages";

/* What's made from a message somewhere else in Spector. */

/**
 * A title from a message: its first line, up to 300 characters. Whoever reads it may not be able to open the records
 * the message names, so they're left out ("…"), but for the matter it's made on.
 */
export function titleFrom(m: Pick<MessageRow, "body" | "records">, matterId?: string | null): string {
  if (!isValidBody(m.body)) return "";
  const named = (m.records ?? []).filter((r) => r.kind === "matter" && r.id === matterId);
  const line = bodyText(m.body, named, "…").trim().split("\n")[0]!.trim();
  return line === "…" ? "" : line.length > 300 ? `${line.slice(0, 299)}…` : line;
}

/**
 * Calendar's new event for a message in a channel, with the way back to it. Its words and its channel's name go along
 * only when whoever sees the event could read the message too: in a public channel, or on its matter. For the browser:
 * the way back has the site's address in it. `deadline`: what Spector found it to be, with its day when the message has one.
 */
export function newEventFrom(m: MessageRow, where: Place, deadline?: { title: string | null; day: string | null }): string {
  const open = where.kind === "general" || where.kind === "open" || Boolean(where.matterId);
  // On its channel's matter, or the only one it names. Only those who may open that see the event.
  const named = new Set((open && m.records?.filter((r) => r.kind === "matter").map((r) => r.id)) || []);
  const matter = where.matterId ?? (named.size === 1 ? [...named][0]! : null);
  const link = `${location.origin}/messages/${m.channelId}?m=${m.id}`;
  return `/calendar/event/new?${new URLSearchParams({
    ...(open && { title: deadline?.title ?? titleFrom(m, matter) }),
    description: `From a message${open ? ` in ${where.title}` : ""}: ${link}`,
    ...(matter && { matter }),
    ...(deadline && { kind: "deadline" }),
    ...(deadline?.day && { allDay: "true", start: deadline.day, end: addDays(deadline.day, 1) }),
  })}`;
}
