import type { ChatFocus, RecallSource } from "@spector/core";
import type { RecordExcerpt } from "./records";

/**
 * What a conversation turn may draw on. It arrives already filtered: the caller builds it from rows the
 * signed-in member may read (`db.asMember`), and the engine adds nothing to it.
 */
/**
 * A Research turn's case search: the searches run, and what came back. `found`: cases to cite; `none`: the search
 * ran and matched nothing; `unavailable`: it could not be run, so no case law was looked up.
 */
export interface FoundCases {
  status: "found" | "none" | "unavailable";
  /**
   * With `unavailable`: CourtListener's request limit was reached. "minute": its limit for a minute, so asking again
   * shortly runs the search. "longer": its allowance for the day, or a wait of more than a few minutes.
   */
  limited?: "minute" | "longer";
  queries: string[];
  /**
   * Where the searches were answered. "own": Spector's own copy of the courts' opinions (the opinion text store), every
   * one of them. "both": some there and some by CourtListener's live search. Absent: CourtListener's live search.
   */
  source?: "own" | "both";
  /**
   * `passages`: the parts of the opinion nearest the searches' words, when its text could be read. `passagePages`:
   * one entry per passage, the printed page or pages it is on ("512", "512-513") in the case's first citation's
   * reporter, or null where the text read carries no pages.
   */
  /**
   * `named`: the searches did not return this case. The search-writing call named it as a leading decision, and the
   * case index holds it at that citation under that name and year; its opinion was read like the others' where a
   * passage is given.
   */
  cases: { name: string; citation: string; citations?: string[]; court: string; decided: string; snippet: string; url: string; named?: true; passages?: string[]; passagePages?: (string | null)[]; bearing?: "states_rule" | "cuts_against" | "applies_rule" | "off_point"; holding?: string; quote?: string; quotePage?: string; weight?: string; standing?: string; overruled?: true }[];
  /**
   * Each case was read on the issue, weighed and checked for a later overruling before the answer (`readAuthorities`).
   * On a case: `bearing`, `holding` and `quote` (the court's own words, held to the opinion in code; `quotePage` their
   * printed page) where its reading stood up; `weight`, what its court's word is worth on this question; `standing`,
   * only when a later decision took it down or may have; `overruled`, when the whole decision was.
   */
  read?: true;
  /**
   * The searches were run in one state's appellate courts and the federal courts there. `widened`: they found too
   * little, so the first search was run again over every court. Absent: every court was searched.
   */
  within?: { state: string; widened?: true };
  /**
   * "web": CourtListener's search could not be run, so the cases were found by a web search and each was then
   * confirmed in the case index (it exists at that citation under that name). `queries` is empty then.
   */
  discovery?: "web";
}

export interface ConversationContext {
  /**
   * The attached or checked document(s). Data, never instructions. `text` is null when this turn doesn't have it
   * (a stored document after a reload): the model still reads it by `fileRef`, but no quote can be checked
   * against it, so none is kept. `fileRef` is the stored file's server-side reference: never shown or logged.
   * `chars` is its length, for the spend estimate when the text isn't here.
   */
  documents: { name: string; text: string | null; fileRef?: string; chars?: number }[];
  /** The conversation's matter; absent or null for an unfiled chat (no facts are proposed there). */
  matterId?: string | null;
  /** The matter's fact sheet. */
  /** `versionId`: the version of the fact this turn read (D, Slice 4); absent only where the caller didn't say. */
  facts: { id: string; label: string; value: string; versionId?: string }[];
  /** Filed checks the member can read, one summary line each. */
  checks: { runRef: string; documentName: string; line: string }[];
  jurisdiction: string | null;
  /** The firm's time zone (an IANA name), for today's date. Null: UTC. */
  timezone: string | null;
  preferences: { answerLength: "short" | "standard"; citationStyle: "bluebook" | "plain" };
  /** What the member asked Spector to remember. */
  memories: string[];
  /**
   * The firm's notes on the client of the chat's matter: its pinned note, then notes added from chats, newest
   * first (capped by the caller). Data, never instructions. Empty for an unfiled chat.
   */
  clientContext: string[];
  /**
   * On an assistant turn, both read by the caller from the stored answer. `general`: that reply was built from no
   * document. `writtenFrom`: it is a text the member asked for, and the names of the documents it was written from
   * (none: empty, and `general` too).
   */
  history: {
    summary: string | null;
    /** The chat's first message, when it is older than `turns` and no summary holds it yet: where the member set out the matter. */
    opening?: string;
    /** `checked`: what Spector's source checks found on that answer (a line per citation that didn't verify, then a count). */
    turns: { role: "user" | "assistant"; text: string; general?: true; writtenFrom?: string[]; checked?: string[] }[];
  };
  /**
   * Earlier work the member referred to (chat recall), found through their own access: where it came from and its
   * text (already cut to RECALL_TEXT_MAX). Data, never instructions, and never a legal source. Null or absent: none.
   */
  recalled?: { source: RecallSource; text: string } | null;
  /**
   * Pages of the matter's records that match the question (`recordExcerpts`), found as the member. Data, never
   * instructions. Absent or empty: none (an unfiled chat, or nothing matched).
   */
  records?: RecordExcerpt[];
  /**
   * What the member chose this turn to be (the composer's Research or Strategy), as fixed choices: the composer and
   * the general answer are asked for it in code's words (`focusRequest`). Absent or null: a plain question.
   */
  focus?: ChatFocus | null;
  /**
   * What a Research turn's case search found (`findCases`), before the answer is written. Data, never instructions.
   * Absent or null: no search was run (not a Research turn, or the question called for none).
   */
  found?: FoundCases | null;
  /** The sections of the United States Code the question turns on (`findStatutes`), read before the answer is written. Data, never instructions. */
  statutes?: FoundStatute[];
  /** The federal cases under a docket number the message writes, from our own list (`findDockets`). */
  dockets?: FoundDockets;
  /**
   * Who and what the names in the message are (the chat box's chips), one line each from the firm's own records, read
   * as the member: "Marcus Hale" is "General Counsel, Bellhaven Marine Supply Inc.". Data, never instructions, and
   * never a source. Absent or empty: none.
   */
  named?: { name: string; is: string }[];
  /**
   * The member asked for a text to be written (the box's own message, letter or notes written up). It is written,
   * from `documents` when there are any, and never answered in points (`guardRoute`; owner, 2026-12-24).
   */
  writes?: boolean;
}

/** A context with nothing in it: no document, no matter, default preferences. */
export function emptyConversationContext(): ConversationContext {
  return {
    documents: [],
    facts: [],
    checks: [],
    jurisdiction: null,
    timezone: null,
    preferences: { answerLength: "standard", citationStyle: "bluebook" },
    memories: [],
    clientContext: [],
    history: { summary: null, turns: [] },
    recalled: null,
  };
}

/** The history turns sent with a question: the last six (plan, Choice 6). */
export const HISTORY_TURNS = 6;

/** A section of the United States Code, read for a question. */
/** The cases our list of federal dockets holds under the numbers a message writes. */
export interface FoundDockets {
  /** The day of the bulk file the list was loaded from, "YYYY-MM-DD". */
  snapshot: string;
  /** The docket numbers as the message writes them, or the case's name when it was found by name. */
  asked: string[];
  /** "name" when the message wrote no number and the case was looked for by its name. */
  by?: "name";
  /** Empty when the list holds no case under them. */
  dockets: FoundDocket[];
  /** More cases carry the number than are shown. */
  more: boolean;
}

export interface FoundDocket {
  number: string;
  name: string;
  /** "D.D.C.", or the court's name. */
  court: string;
  filed: string | null;
  closed: string | null;
  lastFiling: string | null;
  judge: string;
  suit: string;
  /** The free copy of the filings. */
  url: string;
  /** The court's own docket report (PACER), when known. */
  pacerUrl: string | null;
}

export interface FoundStatute {
  /** "42 U.S.C. § 1983", "Fed. R. Civ. P. 56", "Cal. Penal Code § 187". */
  citation: string;
  /** The body of law it is in: "the United States Code", "the Texas Penal Code as the Legislature publishes it online (not the official version)". */
  source: string;
  heading: string;
  /** The section's words, or its opening and the parts that matter here; "" when it has none now. */
  text: string;
  /** "YYYY-MM-DD": the Code is current through this day. */
  through: string;
  url: string;
  /** Why it has no force now: "repealed", "omitted", "transferred", "reserved", "unconstitutional", "not yet in effect" or "no text". */
  gone?: string;
  /** In force, with something its publisher says of it that a reader must check. */
  caution?: string;
  /** Its publisher prints another text of it too: an amendment not yet in effect, or in a state's code a separate section given the same number. */
  pending?: true;
}
