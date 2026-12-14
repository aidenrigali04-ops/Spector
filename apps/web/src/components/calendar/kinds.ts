import { zonedParts, type CalendarColor } from "@spector/core";
import { Flag, Gavel, Handshake, Mic, Plane, Users, type LucideIcon } from "lucide-react";
import type { CSSProperties } from "react";
import type { EventKind, WeekEvent } from "@/server/calendar/week";

/** Each kind of event: what it's called and its icon, drawn in its calendar's colour. */
export const KIND: Record<EventKind, { label: string; icon: LucideIcon }> = {
  meeting: { label: "Meeting", icon: Users },
  hearing: { label: "Hearing", icon: Gavel },
  deposition: { label: "Deposition", icon: Mic },
  deadline: { label: "Deadline", icon: Flag },
  consultation: { label: "Consultation", icon: Handshake },
  out_of_office: { label: "Out of office", icon: Plane },
};

/** A calendar's colour as the --cal variable, which its events, busy blocks and checkbox read. */
export function calendarColor(color: CalendarColor): CSSProperties {
  return { "--cal": `var(--color-cal-${color})` } as CSSProperties;
}

export const COLOR_NAMES: Record<CalendarColor, string> = {
  blue: "Blue",
  teal: "Teal",
  green: "Green",
  amber: "Amber",
  red: "Red",
  pink: "Pink",
  violet: "Violet",
  slate: "Slate",
};

/** Whether a person may change an event: its organizer, or a deadline's responsible or backup attorney. */
export function canChange(event: Pick<WeekEvent, "kind" | "organizer" | "deadline">, viewerId: string): boolean {
  if (event.organizer.id === viewerId) return true;
  return event.kind === "deadline" && (event.deadline?.responsible.id === viewerId || event.deadline?.backup?.id === viewerId);
}

/** The day a deadline falls due, on the firm's calendar. */
export function deadlineDue(event: Pick<WeekEvent, "allDay" | "startDate" | "startsAt">, timeZone: string): string {
  return event.allDay ? event.startDate! : zonedParts(new Date(event.startsAt!), timeZone).date;
}
