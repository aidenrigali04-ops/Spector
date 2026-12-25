import type { MessageRow } from "@spector/core/messages";
import { isDirectPlace, type Place } from "./use-messages";

/* What's made from a message somewhere else in Spector. */

/** A title from a message: its first line, up to 300 characters. */
export function titleFrom(text: string): string {
  const line = text.trim().split("\n")[0]!.trim();
  return line.length > 300 ? `${line.slice(0, 299)}…` : line;
}

/**
 * Calendar's new event for a message, with the way back to it. None for a direct message. Its words and its channel's
 * name go along only when whoever sees the event could read the message too: in a public channel, or on its matter.
 */
export function newEventFrom(m: MessageRow, where: Place | undefined): string | null {
  if (!where || isDirectPlace(where)) return null;
  const open = where.kind === "general" || where.kind === "open" || Boolean(where.matterId);
  const link = `${location.origin}/messages/${m.channelId}?m=${m.id}`;
  return `/calendar/event/new?${new URLSearchParams({
    ...(open && { title: titleFrom(m.bodyText) }),
    description: `From a message${open ? ` in ${where.title}` : ""}: ${link}`,
    ...(where.matterId && { matter: where.matterId }),
  })}`;
}
