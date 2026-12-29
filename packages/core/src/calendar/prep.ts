import type { RecordLink } from "../ai-records";

/*
 * The prep brief of a hearing, a deposition or a meeting (Calendar's AI, part 4): what's at stake, what's still open and
 * what to have in hand, each point resting on the firm's records. The server makes it (packages/brain/src/features/
 * calendar/prep.ts) when someone asks, only they see it, and it's kept nowhere.
 */

export const PREP_PARTS = ["stake", "issues", "bring"] as const;
export type PrepPart = (typeof PREP_PARTS)[number];
export const PREP_PART_TITLES: Record<PrepPart, string> = { stake: "What's at stake", issues: "Still open", bring: "Have with you" };

export interface PrepPoint {
  part: PrepPart;
  text: string;
  /** What it rests on: never none. */
  records: RecordLink[];
  /** Figures, days and quotations in it that aren't in those records: to check before using. */
  unsure: string[];
}

export type Prep =
  /** `dropped`: how many points were left out because they named no record. */
  | { status: "answered"; points: PrepPoint[]; dropped: number }
  /** There's too little on file to prepare from. */
  | { status: "nothing" }
  /** Something came back, and none of it pointed to a record. */
  | { status: "unbacked" }
  | { status: "refused" };

export interface PrepAnswer {
  prep: Prep;
  /** The last time the firm is known to have reached the client, found by code. Null when none is on file. */
  lastContact: { day: string; how: string; href: string } | null;
  /** What wasn't read, in sentences for the person. */
  notRead: string[];
}

/** The parts that have something in them, in order. */
export const inPrepParts = (points: readonly PrepPoint[]): { part: PrepPart; points: PrepPoint[] }[] =>
  PREP_PARTS.flatMap((part) => {
    const its = points.filter((p) => p.part === part);
    return its.length ? [{ part, points: its }] : [];
  });

/** The kinds of event someone prepares for. */
export const PREPARED_KINDS = ["meeting", "hearing", "deposition", "consultation"] as const;
export type PreparedKind = (typeof PREPARED_KINDS)[number];
export const isPrepared = (kind: string): kind is PreparedKind => (PREPARED_KINDS as readonly string[]).includes(kind);

/** Whether an event is still to come or going on. An all-day one's end is the day after its last. */
export const notOver = (event: { allDay: boolean; endsAt: string | null; endDate: string | null }, now: Date, today: string): boolean =>
  event.allDay ? (event.endDate ?? "") > today : Date.parse(event.endsAt ?? "") > now.getTime();
