import type { RecordLink } from "../ai-records";

/*
 * The Spector brief on a client's or a matter's page (M1, Slice 6): what's next, what's waiting and on whom, and what
 * changed since the last contact, a sentence each, every one resting on the firm's records. The server makes it
 * (packages/brain/src/features/clients/brief.ts) when someone asks, only they see it, and it's kept nowhere.
 */

export const BRIEF_PARTS = ["next", "waiting", "changed"] as const;
export type BriefPart = (typeof BRIEF_PARTS)[number];
export const BRIEF_PART_TITLES: Record<BriefPart, string> = { next: "What's next", waiting: "Waiting", changed: "Since the last contact" };

/** The last time the firm is known to have reached the client: a call that connected, an update or a message that arrived. */
export interface LastContact {
  at: string;
  kind: "call" | "update" | "release";
}
export const LAST_CONTACT_WORDS: Record<LastContact["kind"], string> = { call: "a call", update: "an update", release: "a message" };

export interface BriefPoint {
  part: BriefPart;
  text: string;
  /** What it rests on: never none. */
  records: RecordLink[];
  /** Figures and quotations in it that aren't in those records: to check before using. */
  unsure: string[];
}

export type Brief =
  /** `dropped`: how many sentences were left out because they named no record. */
  | { status: "answered"; points: BriefPoint[]; dropped: number }
  /** There's too little on file to say anything of. */
  | { status: "nothing" }
  /** Something came back, and none of it pointed to a record. */
  | { status: "unbacked" }
  | { status: "refused" };

export interface BriefAnswer {
  brief: Brief;
  /** The day of the last contact, as the firm reads days, and what it was. Null when none is on file. */
  lastContact: { day: string; how: string } | null;
  /** What wasn't read, in sentences for the person. */
  notRead: string[];
}

/** The brief's parts that have something in them, in order. */
export const inBriefParts = (points: readonly BriefPoint[]): { part: BriefPart; points: BriefPoint[] }[] =>
  BRIEF_PARTS.flatMap((part) => {
    const its = points.filter((p) => p.part === part);
    return its.length ? [{ part, points: its }] : [];
  });
