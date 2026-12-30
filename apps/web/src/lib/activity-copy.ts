import type { ActivityRow, MatterAccess } from "@spector/db";
import { ACCESS_WORDS } from "@/components/firm/access-label";
import { FACT_LABEL_WORDS, type FactLabel } from "@/lib/fact-sheet-copy";

function accessWord(value: unknown): string | null {
  return typeof value === "string" && value in ACCESS_WORDS ? ACCESS_WORDS[value as MatterAccess] : null;
}

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}

/** One line of a matter's activity. A person the reader can't see is "someone"; a missing value is left out. */
export function activityLine(a: ActivityRow): string {
  const actor = a.actorName.trim() || "Someone";
  const subject = a.subjectName?.trim() || "someone";
  const d = a.detail ?? {};
  switch (a.action) {
    case "matter_created": {
      const access = accessWord(d.access);
      return access ? `${actor} created this matter (${access})` : `${actor} created this matter`;
    }
    case "matter_access_changed": {
      const from = accessWord(d.from);
      const to = accessWord(d.to);
      return from && to ? `${actor} changed access from ${from} to ${to}` : `${actor} changed access`;
    }
    case "matter_team_added":
      return `${actor} added ${subject} to the team`;
    case "matter_team_removed":
      return d.joined_again === true
        ? `${subject} joined the firm again, and isn't on this matter's team until someone adds them`
        : `${actor} removed ${subject} from the team`;
    case "matter_team_role_changed":
      return d.to === "lead" ? `${actor} made ${subject} a lead` : `${actor} made ${subject} a team member`;
    case "check_filed": {
      const name = text(d.document_name);
      return name ? `${actor} filed the check “${name}”` : `${actor} filed a check`;
    }
    case "check_unfiled": {
      const name = text(d.document_name);
      return name ? `${actor} took the check “${name}” off this matter` : `${actor} took a check off this matter`;
    }
    case "matter_fact_added": {
      const label = text(d.label);
      return label ? `${actor} added “${label}” to the fact sheet` : `${actor} added a fact to the fact sheet`;
    }
    case "matter_fact_changed": {
      const label = text(d.label);
      return label ? `${actor} changed “${label}” on the fact sheet` : `${actor} changed a fact on the fact sheet`;
    }
    case "matter_fact_removed": {
      const label = text(d.label);
      return label ? `${actor} removed “${label}” from the fact sheet` : `${actor} removed a fact from the fact sheet`;
    }
    case "fact.classified": {
      const label = text(d.label);
      const as = FACT_LABEL_WORDS[text(d.classification) as FactLabel];
      const what = label ? `“${label}”` : "a fact";
      return as ? `${actor} marked ${what} ${as} on the fact sheet` : `${actor} changed the basis of ${what} on the fact sheet`;
    }
    case "fact.retired": {
      const label = text(d.label);
      return label ? `${actor} retired “${label}” from the fact sheet` : `${actor} retired a fact from the fact sheet`;
    }
    case "fact.restored": {
      const label = text(d.label);
      return label ? `${actor} restored “${label}” to the fact sheet` : `${actor} restored a fact to the fact sheet`;
    }
    case "fact.sourced": {
      const label = text(d.label);
      return `${actor} linked a source to ${label ? `“${label}”` : "a fact"} on the fact sheet`;
    }
    case "fact.unsourced": {
      const label = text(d.label);
      return `${actor} took the source off ${label ? `“${label}”` : "a fact"} on the fact sheet`;
    }
    case "matter.hold_placed":
      return `${actor} put this matter on legal hold`;
    case "matter.hold_released":
      return `${actor} released this matter's legal hold`;
    case "messages.exported":
      return `${actor} exported this matter's messages`;
    case "message.deleted":
      return `${actor} deleted a message in this matter's channel`;
    default:
      return `${actor} made a change`;
  }
}

const TIME = (timeZone?: string) =>
  new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", timeZone });

/** "Dec 6, 2026, 2:14 PM" (plain spaces: ICU puts a narrow one before PM). */
export function activityTime(iso: string, timeZone?: string): string {
  return TIME(timeZone).format(new Date(iso)).replace(/\s/g, " ");
}
