/**
 * What code reads in a message before the router's decision is kept (`routeMessage`): whether the message carries
 * the material to work on itself, whether it names a jurisdiction, and whether it asks for work (drafting,
 * reviewing, strategy) that is answered under general principles when no jurisdiction is named. Deterministic, so
 * a router that misreads a message never asks for a document or a jurisdiction the member already gave.
 */

const words = (s: string): number => s.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;

/** A passage in quotation marks this long or longer is material, not a term. */
const QUOTED_MIN_WORDS = 12;
/** Text after a pointer to it ("these facts:", "the following clause") this long or longer is material. */
const BLOCK_MIN_WORDS = 30;

const QUOTED = /["“]([^"“”]+)["”]/g;
/** A quotation opened and never closed, running to the end of the message. */
const OPEN_QUOTE = /["“]([^"“”]+)$/;
const TRANSCRIPT_Q = /^\s*(?:Q|Question)\s*[.:)]\s*\S/im;
const TRANSCRIPT_A = /^\s*(?:A|Answer)\s*[.:)]\s*\S/im;
const VERSION_LABEL = /\b(?:[Vv]ersion|[Dd]raft)\s+(?:[A-Z]|\d{1,2})\s*[:.)–—-]/g;
/** A word pointing at text in the message: "this statement", "these facts", "the following", "below", "here is". */
const POINTER = /\b(?:this|these|the\s+following|following|below|above|here(?:'s|\s+is|\s+are))\b/i;

/** A quoted passage of QUOTED_MIN_WORDS words or more, closed or running to the end. */
function quotedPassage(text: string): boolean {
  for (const m of text.matchAll(QUOTED)) if (words(m[1]!) >= QUOTED_MIN_WORDS) return true;
  const open = OPEN_QUOTE.exec(text);
  return open !== null && words(open[1]!) >= QUOTED_MIN_WORDS;
}

/** Text after a pointer to it: what follows the first colon, line break or sentence end after the pointer. */
function pointedBlock(text: string): boolean {
  const pointer = POINTER.exec(text);
  if (!pointer) return false;
  const after = text.slice(pointer.index + pointer[0].length);
  const breakAt = after.search(/:|\n|[.?!](?=\s)/);
  if (breakAt === -1) return false;
  return words(after.slice(breakAt + 1)) >= BLOCK_MIN_WORDS;
}

/**
 * Whether the message itself holds the material the member wants worked on: a quoted passage, a Q and A
 * transcript, two labelled versions to compare, or a block of text after a pointer to it ("Based on these facts:
 * ..."). Such a message never needs a document attached.
 */
export function pastedMaterial(text: string): boolean {
  if (quotedPassage(text)) return true;
  if (TRANSCRIPT_Q.test(text) && TRANSCRIPT_A.test(text)) return true;
  if ((text.match(VERSION_LABEL) ?? []).length >= 2) return true;
  return pointedBlock(text);
}

const STATES = [
  "Alabama", "Alaska", "Arizona", "Arkansas", "California", "Colorado", "Connecticut", "Delaware", "Florida", "Georgia",
  "Hawaii", "Idaho", "Illinois", "Indiana", "Iowa", "Kansas", "Kentucky", "Louisiana", "Maine", "Maryland",
  "Massachusetts", "Michigan", "Minnesota", "Mississippi", "Missouri", "Montana", "Nebraska", "Nevada", "New Hampshire",
  "New Jersey", "New Mexico", "New York", "North Carolina", "North Dakota", "Ohio", "Oklahoma", "Oregon", "Pennsylvania",
  "Rhode Island", "South Carolina", "South Dakota", "Tennessee", "Texas", "Utah", "Vermont", "Virginia", "Washington",
  "West Virginia", "Wisconsin", "Wyoming", "District of Columbia", "Puerto Rico",
];
/** A state by its name (capitalized, as a place is written), or "D.C.". */
const STATE_NAME = new RegExp(`\\b(?:${STATES.join("|").replace(/ /g, "\\s+")})\\b|\\bD\\.\\s?C\\.`);
/** A court or body of law: federal, a circuit, a district, the Supreme Court, or a state's law by its abbreviation. */
const COURT_OR_LAW = new RegExp(
  [
    String.raw`\bfederal\s+(?:law|courts?|claims?|statutes?|rules?|question|jurisdiction|district)\b`,
    String.raw`\b(?:first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|eleventh|d\.?c\.?|federal)\s+circuit\b`,
    String.raw`\b(?:1st|2d|2nd|3d|3rd|4th|5th|6th|7th|8th|9th|10th|11th|D\.C\.|Fed\.)\s+Cir\b`,
    String.raw`\b[SNEWCM]\.\s?D\.\s?(?:N\.\s?Y|Cal|Tex|Ill|Fla|Pa|Ga|Va|Ohio|Mich|Wash)\b`,
    String.raw`\b(?:U\.\s?S\.|United\s+States)\s+(?:Supreme\s+Court|District\s+Court|Court\s+of\s+Appeals|Bankruptcy\s+Court)\b`,
    String.raw`\bSupreme\s+Court\s+of\s+the\s+United\s+States\b|\bSCOTUS\b`,
    String.raw`\b(?:N\.Y\.|Cal\.|Tex\.|Fla\.|Ill\.|Del\.|Mass\.|N\.J\.|Pa\.)\s+(?:law|courts?|statutes?|Civ\.|Penal|Bus\.|Gen\.|Lab\.|Code)\b`,
    String.raw`\b(?:English|UK|Canadian|Ontario|Australian)\s+law\b`,
  ].join("|"),
  "i",
);

/** Whether the text names a jurisdiction: a US state, D.C., a federal court or circuit, or a body of law by place. */
export function namesJurisdiction(text: string): boolean {
  return STATE_NAME.test(text) || COURT_OR_LAW.test(text);
}

/**
 * A request for work that is done under general principles when no jurisdiction is named, the place stated in one
 * line: drafting, writing, reviewing, redlining, summarizing, comparing, outlining, negotiating, strategy,
 * arguments, questions for a witness, or acting in a role.
 */
const WORK = new RegExp(
  [
    String.raw`\b(?:draft|write|prepare|generate|create|compose|redline|revise|rewrite|edit|review|summari[sz]e|compare|outline|analy[sz]e|critique|negotiate|mark\s+up)\b`,
    String.raw`\b(?:arguments?|argue|strateg(?:y|ies|ic)|counter-?arguments?|defen[cs]es|cross-?examination|deposition\s+questions|talking\s+points|checklist)\b`,
    String.raw`\b(?:act|acting)\s+as\b|\bfrom\s+the\s+perspective\s+of\b|\bplay\s+the\s+role\b`,
  ].join("|"),
  "i",
);

export function asksForWork(text: string): boolean {
  return WORK.test(text);
}

/**
 * Whether the message points at a document or a part of one ("the contract", "this lease", "section 4", "the
 * attached file"). Only such a message, with nothing to read, is asked "Which document?" (owner, 2026-12-09): a
 * statement of facts or a question about the member's own matter never is.
 */
const DOCUMENT_WORD = new RegExp(
  String.raw`\b(?:contracts?|agreements?|leases?|documents?|docs?|files?|pdfs?|attach(?:ed|ment|ments)?|upload(?:ed)?|clauses?|sections?|exhibits?|schedules?|memos?|briefs?|motions?|complaints?|pleadings?|filings?|transcripts?|depositions?|polic(?:y|ies)|NDA|MSA|SOW|redline|invoices?|deeds?|bylaws)\b`,
  "i",
);

export function refersToDocument(text: string): boolean {
  return DOCUMENT_WORD.test(text);
}

/**
 * Chat recall: whether the message refers to earlier work, and where (owner, 2026-12-09). Deterministic, so a
 * router that misses "the landlord agreement from last chat" never loses it. Only phrases that point back at
 * Spector's own work count: "before the deadline" or "above market" never do.
 */
const CHAT = String.raw`(?:chat|conversation|thread|session)s?`;
/** "last chat", "my previous conversation": the most recent other chat. */
const LAST_CHAT = new RegExp(String.raw`\b(?:last|previous|prior|most\s+recent)\s+${CHAT}\b`, "i");
/** "the other chat", "another conversation", "that thread", "an earlier chat". */
const OTHER_CHAT = new RegExp(String.raw`\b(?:other|another|earlier|older|that|a\s+different|separate)\s+${CHAT}\b`, "i");
/** A day or date ("Tuesday", "yesterday", "last week", "Dec 8", "12/8") with a drafting verb: another chat. */
const DAY = /\b(?:mon|tues|wednes|thurs|fri|satur|sun)day\b|\byesterday\b|\blast\s+week\b|\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s+\d{1,2}\b|\b\d{1,2}\/\d{1,2}\b/i;
const DRAFTED = /\b(?:we|you|i)\s+(?:just\s+)?(?:drafted|wrote|prepared|made|created|worked\s+on|put\s+together|did)\b/i;
/** Earlier work in this chat. */
const THIS_CHAT = [
  // "from earlier", "from above", "from before"
  /\b(?:from|in)\s+(?:earlier|above|before)\b/i,
  // "you wrote", "we drafted", "you just gave"
  /\b(?:you|we)\s+(?:just\s+)?(?:wrote|drafted|prepared|gave|suggested|proposed|produced|made|did|put\s+together)\b/i,
  // "wrote earlier", "said above", "mentioned before"
  /\b(?:wrote|drafted|prepared|gave|suggested|said|mentioned|proposed)\s+(?:earlier|above|before|previously)\b/i,
  // "the previous draft", "your last answer", "the earlier version"
  /\b(?:the|your|that)\s+(?:earlier|above|previous|prior|last)\s+(?:draft|version|answer|response|reply|clause|text|summary|letter|one)\b/i,
  // "the clause above", "as above"
  /\b(?:clause|draft|text|answer|version|letter|summary|section|paragraph|list|one|as)\s+above\b/i,
  /\bin\s+this\s+(?:chat|conversation|thread)\b/i,
];

export function refersBack(text: string): { scope: "this_chat" | "other_chats"; last: boolean } | null {
  if (LAST_CHAT.test(text)) return { scope: "other_chats", last: true };
  if (OTHER_CHAT.test(text)) return { scope: "other_chats", last: false };
  if (DAY.test(text) && DRAFTED.test(text)) return { scope: "other_chats", last: false };
  if (THIS_CHAT.some((p) => p.test(text))) return { scope: "this_chat", last: false };
  return null;
}

/** What a message refers back to, for a search, when the router didn't say: the message less its pointers back. */
export function recallAbout(text: string): string {
  const pointers = [
    new RegExp(String.raw`\b(?:from|in|of)\s+(?:the\s+|my\s+|our\s+|an?\s+)?(?:last|previous|prior|most\s+recent|other|another|earlier|older|that|different|separate)\s+${CHAT}\b`, "gi"),
    new RegExp(String.raw`\b(?:last|previous|prior|most\s+recent|other|another|earlier|older|that|separate)\s+${CHAT}\b`, "gi"),
    /\b(?:from|in)\s+(?:earlier|above|before)\b/gi,
    /\b(?:you|we|i)\s+(?:just\s+)?(?:wrote|drafted|prepared|gave|suggested|proposed|produced|made|created|did|worked\s+on|put\s+together)\b/gi,
    /\b(?:earlier|above|before|previously)\b/gi,
    /@/g,
  ];
  const about = pointers.reduce((s, p) => s.replace(p, " "), text).replace(/\s+/g, " ").trim();
  return about === "" ? text.trim() : about;
}
