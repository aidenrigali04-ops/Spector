/* The document desk (the Agreements home): what a card calls an agreement, and the one line saying where it stands. */
import { ago, until } from "./format";
import { signedCount, type AgreementStatus, type RecipientRole, type RecipientStatus } from "./status";

/** As much of a listed agreement as its card reads. */
export interface DeskAgreement {
  title: string;
  status: AgreementStatus;
  client_name: string;
  matter_title: string | null;
  owner_id: string;
  owner_name: string | null;
  expires_at: string | null;
  completed_at: string | null;
  recipients: { name: string; email: string; role: RecipientRole; status: RecipientStatus; signing_order: number }[];
  last_event_kind: string | null;
  last_event_at: string | null;
  last_activity_at: string;
  my_turn: boolean;
  approval_hold: "mine" | "pending" | "changes" | null;
}

export type DeskTone = "neutral" | "blue" | "ok" | "warn" | "danger" | "muted";

/** The first name of a person's name. */
const first = (name: string) => name.trim().split(/\s+/)[0] ?? name;

/** "just now" and "yesterday" inside a line; a date keeps its capital. */
const inLine = (when: string) => when.replace(/^(Just now|Yesterday)$/, (w) => w.toLowerCase());

/** Days, in milliseconds, from which an agreement out for signature says when it expires. */
const EXPIRES_SOON = 3 * 24 * 3600 * 1000;

/** Out for signature, and its last day is near (or past, until the sweep marks it). */
export function expiresSoon(a: Pick<DeskAgreement, "status" | "expires_at">, now: Date): boolean {
  if ((a.status !== "sent" && a.status !== "viewed") || !a.expires_at) return false;
  return new Date(a.expires_at).getTime() - now.getTime() <= EXPIRES_SOON;
}

/**
 * A card's name for an agreement: its title, less the matter or client it ends with ("Engagement letter · Lease
 * renewal", as a new one is named), which the card says on its own line.
 */
export function deskTitle(a: Pick<DeskAgreement, "title" | "client_name" | "matter_title">): string {
  for (const tail of [a.matter_title, a.client_name]) {
    const end = tail ? ` · ${tail}` : null;
    if (end && a.title.endsWith(end) && a.title.length > end.length) return a.title.slice(0, -end.length).trim();
  }
  return a.title;
}

/** Where an agreement stands, in the fewest words that tell the reader whether to open it. */
export function deskState(a: DeskAgreement, reader: { id: string }, now: Date, timeZone = "UTC"): { text: string; tone: DeskTone } {
  const since = (kind: string, word: string) =>
    a.last_event_kind === kind && a.last_event_at ? `${word} ${inLine(ago(a.last_event_at, now, timeZone))}` : word;
  switch (a.status) {
    case "draft": {
      if (a.approval_hold === "mine") return { text: "Waiting on your approval", tone: "warn" };
      if (a.approval_hold === "pending") return { text: "Waiting for approval", tone: "blue" };
      if (a.approval_hold === "changes") return { text: "Changes asked for", tone: "warn" };
      const when = inLine(ago(a.last_activity_at, now, timeZone));
      return { text: `Draft · ${a.owner_id !== reader.id && a.owner_name ? `${first(a.owner_name)}, ` : ""}${when}`, tone: "neutral" };
    }
    case "sent":
    case "viewed": {
      if (expiresSoon(a, now)) {
        const left = new Date(a.expires_at!).getTime() - now.getTime();
        return { text: left <= 0 ? "Expires now" : `Expires ${until(a.expires_at!, now, timeZone)}`, tone: "warn" };
      }
      if (a.my_turn) return { text: "Your turn", tone: "blue" };
      const { signed, of } = signedCount(a.recipients);
      if (signed > 0) return { text: `${signed} of ${of} signed`, tone: "blue" };
      if (a.status === "viewed") return { text: since("viewed", "Viewed"), tone: "blue" };
      // One after another, the rest have been sent nothing yet: it's with whoever is first.
      const acting = a.recipients.filter((r) => r.role !== "cc");
      const holding = acting.filter((r) => r.status !== "pending");
      if (holding.length === 1 && acting.length > 1) return { text: `Waiting on ${first(holding[0]!.name)}`, tone: "blue" };
      return { text: "Sent · not opened", tone: "blue" };
    }
    case "completed":
      return { text: a.completed_at ? `Signed ${inLine(ago(a.completed_at, now, timeZone))}` : "Signed", tone: "ok" };
    case "declined":
      return { text: since("declined", "Declined"), tone: "danger" };
    case "expired":
      return { text: a.expires_at ? `Expired ${inLine(ago(a.expires_at, now, timeZone))}` : "Expired", tone: "warn" };
    case "voided":
      return { text: since("voided", "Voided"), tone: "muted" };
  }
}

/**
 * Why an agreement out for signature waits on the reader, and what follows: "Sign first, then it goes to Marcus
 * Hale", "Sign it: you're the last one". The words are the desk's; whether it's their turn is the database's rule.
 */
export function turnText(a: Pick<DeskAgreement, "recipients">, readerEmail: string): string {
  const acting = a.recipients.filter((r) => r.role !== "cc");
  const mine = acting.find((r) => r.email.toLowerCase() === readerEmail.toLowerCase() && r.status !== "signed" && r.status !== "approved");
  const word = mine?.role === "approver" ? "Approve" : "Sign";
  const open = acting.filter((r) => r !== mine && r.status !== "signed" && r.status !== "approved");
  // Those whose link opens once the reader has: the next in signing order, all of them when they share a place.
  const after = open.filter((r) => mine && r.status === "pending" && r.signing_order > mine.signing_order);
  const place = Math.min(...after.map((r) => r.signing_order));
  const next = after.filter((r) => r.signing_order === place).map((r) => r.name);
  if (next.length > 0) {
    const to = next.length > 2 ? `${next.length} others` : next.join(" and ");
    // Others ahead of them still have theirs to do: it goes on once everyone has.
    const ahead = open.filter((r) => r.signing_order < place).length;
    if (ahead > 0) return `${word} it: it goes to ${to} once you ${ahead === 1 ? "both" : "all"} have`;
    return `${word} it, then it goes to ${to}`;
  }
  if (open.length === 0) return acting.length > 1 ? `${word} it: you're the last one` : `${word} it`;
  return `${word} it: it's your turn`;
}
