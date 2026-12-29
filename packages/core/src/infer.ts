/**
 * Lightweight inference for the prompt pill (UI-PLAN.md §5): guess the jurisdiction from what
 * the user typed, and notice when they pasted a brief. These are UI hints only. Real citation
 * extraction is eyecite in the verify service; nothing here decides a badge.
 */

export const JURISDICTIONS = [
  { id: "federal", label: "Federal", short: "Federal" },
  { id: "us-ca2", label: "Second Circuit", short: "2d Cir." },
  { id: "us-ca9", label: "Ninth Circuit", short: "9th Cir." },
  { id: "ny", label: "New York", short: "New York" },
  { id: "ca", label: "California", short: "California" },
] as const;

export type JurisdictionId = (typeof JURISDICTIONS)[number]["id"];
export const DEFAULT_JURISDICTION: JurisdictionId = "federal";

export function jurisdictionLabel(id: JurisdictionId): string {
  return JURISDICTIONS.find((j) => j.id === id)?.short ?? id;
}

/**
 * Only phrases that state which law applies count ("under New York law", "in the Ninth Circuit").
 * A citation such as "248 N.Y. 339" does not: people cite out-of-state cases all the time.
 */
const JURISDICTION_PATTERNS: ReadonlyArray<[JurisdictionId, RegExp]> = [
  ["us-ca2", /\b(second circuit|2d cir\.?|2nd circuit)\b/i],
  ["us-ca9", /\b(ninth circuit|9th cir\.?|9th circuit)\b/i],
  ["ny", /\b(?:under|in|applying|per)\s+(?:the\s+law\s+of\s+)?(?:new york|n\.?y\.?)(?:\s+(?:law|state|courts?))?\b|\bnew york (?:law|courts?|statutes?)\b/i],
  ["ca", /\b(?:under|in|applying|per)\s+(?:the\s+law\s+of\s+)?california\b|\bcalifornia (?:law|courts?|statutes?)\b/i],
  ["federal", /\b(federal (?:law|court|courts|rules?)|frcp|fre\b|u\.s\.c\.)/i],
];

export function detectJurisdiction(text: string): JurisdictionId | null {
  let best: { id: JurisdictionId; at: number } | null = null;
  for (const [id, re] of JURISDICTION_PATTERNS) {
    const m = re.exec(text);
    // The earliest explicit mention wins: it is usually the governing law.
    if (m && (best === null || m.index < best.at)) best = { id, at: m.index };
  }
  return best?.id ?? null;
}

const SERIES = String.raw`(?:\s?\d[a-z]{1,2})?`;
const REPORTERS = [
  String.raw`U\.\s?S\.`,
  String.raw`S\.\s?Ct\.`,
  String.raw`L\.\s?Ed\.${SERIES}`,
  String.raw`F\.\s?Supp\.${SERIES}`,
  String.raw`F\.${SERIES}`,
  String.raw`F\.\s?App'x`,
  String.raw`N\.\s?Y\.${SERIES}`,
  String.raw`N\.\s?E\.${SERIES}`,
  String.raw`N\.\s?W\.${SERIES}`,
  String.raw`S\.\s?E\.${SERIES}`,
  String.raw`S\.\s?W\.${SERIES}`,
  String.raw`So\.${SERIES}`,
  String.raw`Cal\.${SERIES}`,
  String.raw`Cal\.\s?Rptr\.${SERIES}`,
  String.raw`P\.${SERIES}`,
  String.raw`A\.${SERIES}`,
  "WL",
];
const CITATION_RE = new RegExp(String.raw`\b\d{1,4}\s+(?:${REPORTERS.join("|")})\s+\d{1,7}\b`, "g");

/** The reporter citations in `text` ("550 U.S. 544"), as they're written. */
export const reporterCitations = (text: string): string[] => text.match(CITATION_RE) ?? [];

/** Approximate count of reporter citations, for the "Check N citations?" offer. */
export const countCitations = (text: string): number => reporterCitations(text).length;

export const BRIEF_PASTE_MIN_CHARS = 1500;

/**
 * When a paste looks like a brief or memo, return the citation count to offer a check.
 * Returns null for ordinary questions.
 */
export function briefPasteOffer(text: string): { citations: number } | null {
  const citations = countCitations(text);
  if (citations >= 2 || (text.length >= BRIEF_PASTE_MIN_CHARS && citations >= 1)) return { citations };
  if (text.length >= BRIEF_PASTE_MIN_CHARS) return { citations: 0 };
  return null;
}
