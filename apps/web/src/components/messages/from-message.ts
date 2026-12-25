import type { MessageRow } from "@spector/core/messages";
import type { Place } from "./use-messages";

/* What's made from a message somewhere else in Spector. */

/** A title from a message: its first line, up to 300 characters. */
export function titleFrom(text: string): string {
  const line = text.trim().split("\n")[0]!.trim();
  return line.length > 300 ? `${line.slice(0, 299)}…` : line;
}

/**
 * Calendar's new event for a message in a channel, with the way back to it. Its words and its channel's name go along
 * only when whoever sees the event could read the message too: in a public channel, or on its matter. For the browser:
 * the way back has the site's address in it.
 */
export function newEventFrom(m: MessageRow, where: Place): string {
  const open = where.kind === "general" || where.kind === "open" || Boolean(where.matterId);
  const link = `${location.origin}/messages/${m.channelId}?m=${m.id}`;
  return `/calendar/event/new?${new URLSearchParams({
    ...(open && { title: titleFrom(m.bodyText) }),
    description: `From a message${open ? ` in ${where.title}` : ""}: ${link}`,
    ...(where.matterId && { matter: where.matterId }),
  })}`;
}
