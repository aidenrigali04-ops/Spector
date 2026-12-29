import { formatMoney } from "@spector/core";
import { money } from "@spector/core/agreements";

/*
 * Closing a matter: what the database's checklist says (public.matter_closing), and how the page puts it in words.
 * Browser-safe.
 */

export const READ_CHECKS = ["tasks", "dates", "agreements", "discovery", "offers", "waiting", "releases", "cover", "hold", "billing"] as const;
export const ASKED_CHECKS = ["held_money", "closing_letter", "originals"] as const;
export type ReadCheck = (typeof READ_CHECKS)[number];
export type AskedCheck = (typeof ASKED_CHECKS)[number];
export type CheckKind = ReadCheck | AskedCheck;
/** clear: nothing's open. excepted: something is, and a lawyer said why it may stay so. done, not_needed: a person's answer. */
export type CheckState = "clear" | "open" | "excepted" | "done" | "not_needed";
export type CheckAnswer = "done" | "not_needed" | "exception";

export interface ClosingItem {
  /** Null for what nobody is left to settle: there's a label that says so, and nothing to open. */
  id: string | null;
  label: string;
  state: string | null;
  /** A moment, or a day on the calendar; either may be missing. */
  at: string | null;
  day: string | null;
  cents: number | null;
  /** Already left open, with a reason. */
  covered: boolean;
}

export interface ClosingCheck {
  kind: CheckKind;
  /** Only a person can answer it. */
  byHand: boolean;
  state: CheckState;
  /** How many are open, how many of those nobody has left open yet, and how many this reader can't open. Null when the check isn't theirs to see. */
  open: number | null;
  new: number | null;
  hidden: number | null;
  /** The database's mark for what's shown: leaving it open names it. */
  seen: string;
  /** Totals by what they are, over what this reader can open. Work not billed is only here. */
  groups: { state: string | null; n: number; cents: number | null; covered: boolean }[];
  /** All of what this reader can open, which is what a reason covers; what nobody has left open yet comes first. */
  items: ClosingItem[];
  answers: { answer: CheckAnswer; note: string | null; by: string | null; at: string }[];
  /** Who sees to it: the matter's lead, unless a lawyer gave it to someone. */
  owner: { id: string; name: string } | null;
}

export interface PastClosing {
  version: number;
  state: "closed" | "reopened";
  closedAt: string;
  closedBy: string | null;
  /** Null for a matter closed before it had a checklist. */
  outcome:
    | { kind: CheckKind; state: CheckState; open: number | null; left: string[]; answers: { answer: CheckAnswer; note: string | null; by: string | null; at: string }[] }[]
    | null;
  reopenedAt: string | null;
  reopenedBy: string | null;
  reopenReason: string | null;
}

const count = (n: number, one: string, many: string) => (n === 1 ? `1 ${one}` : `${n} ${many}`);

const READ: Record<Exclude<ReadCheck, "billing">, { none: string; some: (n: number) => string }> = {
  tasks: { none: "No open tasks", some: (n) => count(n, "open task", "open tasks") },
  dates: { none: "No dates or deadlines left", some: (n) => count(n, "date or deadline left", "dates or deadlines left") },
  agreements: { none: "No unsigned agreements", some: (n) => count(n, "unsigned agreement", "unsigned agreements") },
  discovery: { none: "No open discovery requests", some: (n) => count(n, "open discovery request", "open discovery requests") },
  offers: { none: "No open offers", some: (n) => count(n, "open offer", "open offers") },
  waiting: {
    none: "Nothing still asked for, promised or undelivered",
    some: (n) => count(n, "thing still asked for, promised or undelivered", "things still asked for, promised or undelivered"),
  },
  releases: { none: "No documents on their way out", some: (n) => count(n, "document on its way out", "documents on their way out") },
  cover: { none: "Nobody is covering it", some: (n) => count(n, "cover still running", "covers still running") },
  // A matter has one at a time.
  hold: { none: "No legal hold", some: () => "On legal hold" },
};
/** Letting a check stand: the button, and what's said after. A hold isn't something open that's left so. */
export const leaveWords = (kind: CheckKind) =>
  kind === "hold" ? { button: "Keep the hold", done: "The hold stays" } : { button: "Leave open", done: "Left open" };

const ASKED: Record<AskedCheck, { ask: string; help: string; doneButton: string; done: string; otherButton: string; other: string; why: string }> = {
  held_money: {
    ask: "Money held for this matter",
    help: "Spector doesn't keep trust balances yet, so check your trust account.",
    doneButton: "None is held",
    done: "No money is held",
    otherButton: "Some is held…",
    other: "Money is held",
    why: "Why the matter can close with it",
  },
  closing_letter: {
    ask: "Closing letter to the client",
    help: "Says the work is done, what they get back and how long you keep the file.",
    doneButton: "It's sent",
    done: "The closing letter is sent",
    otherButton: "Not needed…",
    other: "No closing letter",
    why: "Why it isn't needed",
  },
  originals: {
    ask: "The client's original documents",
    help: "Anything they gave you that you should hand back.",
    doneButton: "They're returned",
    done: "Originals are returned",
    otherButton: "Not needed…",
    other: "No originals to return",
    why: "Why it isn't needed",
  },
};
export const askedWords = (kind: AskedCheck) => ASKED[kind];
export const isAsked = (kind: CheckKind): kind is AskedCheck => (ASKED_CHECKS as readonly string[]).includes(kind);

/** "$450.00 to bill and $1,200.00 to collect": what's left of the money, or that something is when it isn't theirs to see. */
function billingTitle(check: Pick<ClosingCheck, "open" | "groups">): string {
  if (check.open === null) return "Billing isn't settled";
  const sum = (...states: string[]) => check.groups.filter((g) => states.includes(g.state ?? "")).reduce((t, g) => t + (g.cents ?? 0), 0);
  const has = (...states: string[]) => check.groups.some((g) => states.includes(g.state ?? ""));
  const parts = [
    has("unbilled_time", "unbilled_expense", "draft") ? `${formatMoney(sum("unbilled_time", "unbilled_expense", "draft"))} to bill` : null,
    has("unpaid") ? `${formatMoney(sum("unpaid"))} to collect` : null,
    has("client_credit") ? `${formatMoney(sum("client_credit"))} of the client's credit left` : null,
    has("dispute") ? `${formatMoney(sum("dispute"))} disputed` : null,
  ].filter((p): p is string => p !== null);
  // A colleague's timer is counted, never shown.
  return parts.length ? [parts.slice(0, -1).join(", "), parts.at(-1)].filter(Boolean).join(" and ") : "A timer is on";
}

/** A check in a few words, as it stands. */
export function checkTitle(check: Pick<ClosingCheck, "kind" | "state" | "open" | "groups">): string {
  if (isAsked(check.kind)) {
    const w = ASKED[check.kind];
    return check.state === "done" ? w.done : check.state === "not_needed" ? w.other : w.ask;
  }
  const left = check.state !== "excepted" ? "" : check.kind === "hold" ? ", left in place" : ", left open";
  if (check.kind === "billing") {
    if (check.state === "clear") return "Nothing to bill or collect";
    return `${billingTitle(check)}${check.open === null && left ? ", and left so" : left}`;
  }
  const w = READ[check.kind];
  return check.state === "clear" ? w.none : `${w.some(check.open ?? 0)}${left}`;
}

/** What a reason would cover, for a sentence: "Close with 2 open tasks?" What the reader can't open isn't theirs to leave. */
export function checkSubject(check: Pick<ClosingCheck, "kind" | "open" | "hidden" | "groups">): string {
  if (isAsked(check.kind)) return ASKED[check.kind].ask;
  if (check.kind === "hold") return "the legal hold in place";
  return check.kind === "billing" ? billingTitle(check) : READ[check.kind].some((check.open ?? 0) - (check.hidden ?? 0));
}

export interface ClosingLine {
  key: string;
  text: string;
  /** Where it's dealt with; null when nobody here can open it. */
  href: string | null;
  detail: string | null;
  /** Its day has passed. */
  late: boolean;
  covered: boolean;
}

const STATE_WORDS: Record<string, string> = {
  draft: "Draft",
  sent: "Out for signature",
  viewed: "Opened, not signed",
  empty: "No requests added yet",
  requested: "Not answered",
  partly_answered: "Partly answered",
  disputed: "Disputed",
  ours: "Our offer",
  theirs: "Their offer",
  open: "Waiting",
  partly: "Partly here",
  promise: "Promised to the client",
  held: "Held for review",
  changes: "Sent back for changes",
  awaiting_approval: "Waiting for approval",
  approved: "Approved, not sent",
  handed_off: "Sent, no receipt yet",
  failed: "Didn't go through",
  delivery_unknown: "Delivery not known",
};

/** The open items of a check, each with where to deal with it: everything a reason would cover. */
export function checkLines(check: ClosingCheck, matterId: string, { timeZone, now }: { timeZone: string; now: string }): ClosingLine[] {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(now));
  const dayOf = (i: ClosingItem) =>
    i.day ?? (i.at ? new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(i.at)) : null);
  const say = (day: string) =>
    new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric", ...(day.slice(0, 4) === today.slice(0, 4) ? {} : { year: "numeric" }) }).format(
      new Date(`${day}T00:00:00Z`),
    );
  const tab = (name: string) => `/matters/${matterId}?tab=${name}`;
  const line = (i: ClosingItem, href: string | null, detail: (string | null)[], late = false): ClosingLine => ({
    key: `${i.state ?? ""}:${i.id ?? check.items.indexOf(i)}`,
    text: i.label,
    href,
    detail: detail.filter(Boolean).join(" · ") || null,
    late,
    covered: i.covered,
  });

  if (check.kind === "billing") {
    const work = check.groups.flatMap((g): ClosingLine[] => {
      const all = { covered: g.covered, late: false };
      if (g.state === "unbilled_time") return [{ key: "time", text: count(g.n, "time entry not billed", "time entries not billed"), href: "/invoices/time", detail: formatMoney(g.cents ?? 0), ...all }];
      if (g.state === "unbilled_expense") return [{ key: "expense", text: count(g.n, "expense not billed", "expenses not billed"), href: "/invoices/expenses", detail: formatMoney(g.cents ?? 0), ...all }];
      if (g.state === "timer") return [{ key: "timer", text: "Your timer is on this matter", href: "/invoices/time", detail: null, ...all }];
      if (g.state === "former_timer") return [{ key: "former_timer", text: count(g.n, "timer of someone who can't open this matter any more", "timers of people who can't open this matter any more"), href: null, detail: null, ...all }];
      return [];
    });
    const invoices = check.items
      .filter((i) => i.state === "draft" || i.state === "unpaid")
      .map((i) => {
        const late = i.state === "unpaid" && i.day !== null && i.day < today;
        return line(i, `/invoices/${i.id}`, [i.state === "unpaid" ? "Not paid" : "Not sent", formatMoney(i.cents ?? 0), i.day && i.state === "unpaid" ? `${late ? "was due" : "due"} ${say(i.day)}` : null], late);
      });
    // Used on a later invoice, or refunded where it's listed.
    const credit = check.items.filter((i) => i.state === "client_credit").map((i) => line(i, "/invoices/payments", [`${formatMoney(i.cents ?? 0)} left`]));
    const disputes = check.items
      .filter((i) => i.state === "dispute")
      .map((i) => line(i, "/invoices/payments", [`${formatMoney(i.cents ?? 0)} disputed`, i.day ? `answer the client's bank by ${say(i.day)}` : "the client's bank is deciding"], i.day !== null && i.day < today));
    return [...work, ...invoices, ...credit, ...disputes];
  }

  return check.items.map((i) => {
    const day = dayOf(i);
    const late = day !== null && day < today;
    const due = day ? `${late ? "Was due" : "Due"} ${say(day)}` : null;
    const state = STATE_WORDS[i.state ?? ""] ?? null;
    if (!i.id) return line(i, null, []);
    switch (check.kind) {
      // Overview: Activities lists only the finished ones.
      case "tasks":
        return line(i, `/matters/${matterId}`, [due], late);
      case "dates":
        if (i.state === "order") return line(i, `/calendar/orders?matter=${matterId}`, ["Not approved yet"]);
        // Planned in Meetings, with nothing on the calendar.
        if (i.state === "session") return line(i, `/meetings/${i.id}`, [day ? `Meeting on ${say(day)}` : null]);
        if (i.state === "repeats") return line(i, `/calendar/event/${i.id}`, [day ? `Repeats until ${say(day)}` : "Repeats"]);
        return line(i, `/calendar/event/${i.id}`, [i.state === "deadline" ? due : day ? say(day) : null], i.state === "deadline" && late);
      case "agreements":
        return line(i, `/agreements/${i.id}`, [state]);
      case "discovery":
        return line(i, tab("discovery"), [state, due], late);
      case "offers":
        return line(i, tab("negotiations"), [state, i.cents === null ? null : money(i.cents), day ? `until ${say(day)}` : null]);
      case "waiting":
        return line(i, `/matters/${matterId}${i.state === "held" || i.state === "failed" ? "#client-updates" : ""}`, [state, due], late);
      case "releases":
        return line(i, `/matters/${matterId}/outbox`, [state]);
      // Released from the record's Actions menu.
      case "hold":
        return line(i, `/matters/${matterId}`, [day ? `since ${say(day)}` : null]);
      default:
        return line(i, "/settings/cover", [day ? `until ${say(day)}` : null]);
    }
  });
}

/** A matter's closing page: what's left before it closes, how it closed, and opening it again. */
export const closingHref = (matterId: string) => `/matters/${matterId}/closing`;

/**
 * Whether moving a matter to a stage closes it or opens it again, which has a page of its own. A matter that was
 * never open is turned down, or taken up again, by its stage alone.
 */
export function closesOrReopens(matter: { status: "intake" | "open" | "closed"; openedOn: string | null }, to: "active" | "open" | "closed"): boolean {
  if (to === "closed") return matter.status === "open" || (matter.status === "intake" && matter.openedOn !== null);
  return matter.status === "closed" && matter.openedOn !== null;
}

/** "3 things left", for the button that waits for them. */
export const leftText = (checks: Pick<ClosingCheck, "state">[]): string | null => {
  const n = checks.filter((c) => c.state === "open").length;
  return n ? count(n, "thing left", "things left") : null;
};
