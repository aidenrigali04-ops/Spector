import type { CalendarColor } from "@spector/core";
import { Flag, Gavel, Handshake, Mic, Plane, Users, type LucideIcon } from "lucide-react";
import type { CSSProperties } from "react";
import type { EventKind } from "@/server/calendar/week";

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
