/**
 * The code half of the treatment check: finds where a later opinion mentions the cited case and flags the
 * passages around those mentions that carry a negative-treatment signal. Only flagged passages are read by
 * the model, so this decides what the model never sees. Deterministic and free.
 */

/** How strong a signal is: `negative` words can end a case's authority; `caution` words only weaken it. */
export type SignalTier = "negative" | "caution";

export interface TreatmentSignal {
  /** The signal as the user reads it: "overruled", "called into doubt". */
  word: string;
  tier: SignalTier;
}

const SIGNALS: ReadonlyArray<{ word: string; tier: SignalTier; re: RegExp }> = [
  { word: "overruled", tier: "negative", re: /\boverrul(?:e|ed|es|ing)\b/i },
  { word: "abrogated", tier: "negative", re: /\babrogat(?:e|ed|es|ing|ion)\b/i },
  { word: "reversed", tier: "negative", re: /\brevers(?:e|ed|es|ing)\b/i },
  { word: "vacated", tier: "negative", re: /\bvacat(?:e|ed|es|ing)\b/i },
  { word: "superseded", tier: "negative", re: /\bsupersed(?:e|ed|es|ing)\b/i },
  { word: "disapproved", tier: "negative", re: /\bdisapprov(?:e|ed|es|ing)\b/i },
  { word: "repudiated", tier: "negative", re: /\brepudiat(?:e|ed|es|ing)\b/i },
  { word: "no longer good law", tier: "negative", re: /\bno longer (?:good|valid|binding) (?:law|precedent)\b/i },
  { word: "called into doubt", tier: "caution", re: /\b(?:call|calls|called|calling)\s+(?:\S+\s+){0,6}?into (?:doubt|question)\b|\bcast(?:s|ing)?\s+(?:serious\s+|some\s+)?doubt\s+(?:on|upon)\b/i },
  { word: "questioned", tier: "caution", re: /\bquestion(?:ed|s|ing)?\s+(?:(?:the|its|their)\s+)?(?:continu\w+\s+)?(?:validity|vitality|soundness|reasoning)\b|\bquestioned\b/i },
  { word: "criticized", tier: "caution", re: /\bcritici[sz](?:e|ed|es|ing)\b/i },
  { word: "limited to its facts", tier: "caution", re: /\blimited to (?:its|their) (?:own )?facts\b/i },
  { word: "declined to follow", tier: "caution", re: /\bdecline[sd]? to (?:follow|extend|apply)\b/i },
  { word: "undermined", tier: "caution", re: /\bundermin(?:e|ed|es|ing)\b/i },
];

/** The signals found in `text`, each once, negative ones first. */
export function treatmentSignals(text: string): TreatmentSignal[] {
  const found = SIGNALS.filter((s) => s.re.test(text)).map(({ word, tier }) => ({ word, tier }));
  return [...found.filter((s) => s.tier === "negative"), ...found.filter((s) => s.tier === "caution")];
}

/** How the cited case can be recognized in a later opinion. */
export interface CitedCaseRefs {
  /** Its citations, "478 U.S. 186", "106 S. Ct. 2841". */
  cites: string[];
  /** Its short names, "Bowers". Names under four letters are ignored. */
  names: string[];
}

export interface FlaggedPassage {
  /** The passage exactly as it appears in the text. */
  text: string;
  start: number;
  end: number;
  signals: TreatmentSignal[];
}

/** Characters taken on each side of a mention. */
export const PASSAGE_RADIUS = 300;

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** "478 U.S. 186" matches "478 U. S. 186" and "478 U.S.186" too. */
function citeRe(cite: string): RegExp | null {
  const parts = cite.trim().split(/\s+/);
  if (parts.length < 3) return null;
  const body = parts
    .map((p) => p.split(".").map(escapeRe).join("\\.\\s?"))
    .join("\\s*")
    .replace(/(\\s\?)+$/, "");
  return new RegExp(`(?<![\\w])${body}(?![\\d])`, "g");
}

function nameRe(name: string): RegExp | null {
  const n = name.trim();
  if (n.replace(/[^A-Za-z]/g, "").length < 4) return null;
  return new RegExp(`\\b${escapeRe(n)}\\b`, "g");
}

/** Where the cited case is mentioned in `text`, in text order. */
export function findMentions(text: string, refs: CitedCaseRefs): { start: number; end: number }[] {
  const res = [...refs.cites.map(citeRe), ...refs.names.map(nameRe)].filter((r): r is RegExp => r !== null);
  const out: { start: number; end: number }[] = [];
  for (const re of res) {
    for (const m of text.matchAll(re)) out.push({ start: m.index, end: m.index + m[0].length });
  }
  return out.sort((a, b) => a.start - b.start);
}

/** Moves `at` to the nearest whitespace at or beyond it, in `dir`, so a passage never cuts a word. */
function snap(text: string, at: number, dir: -1 | 1): number {
  if (at <= 0) return 0;
  if (at >= text.length) return text.length;
  let i = at;
  while (i > 0 && i < text.length && !/\s/.test(text[i]!)) i += dir;
  return dir === 1 ? i : i === 0 ? 0 : i + 1;
}

/**
 * The passages around each mention of the cited case that carry a signal. Windows of PASSAGE_RADIUS on each
 * side of a mention are merged where they overlap; a window with no signal is dropped. At most `max`: when
 * there are more, the strongest (`passageWeight`), still in the order they appear.
 */
export function scanForTreatment(text: string, refs: CitedCaseRefs, max = Number.POSITIVE_INFINITY): FlaggedPassage[] {
  const windows: { start: number; end: number }[] = [];
  for (const m of findMentions(text, refs)) {
    const start = snap(text, m.start - PASSAGE_RADIUS, -1);
    const end = snap(text, m.end + PASSAGE_RADIUS, 1);
    const last = windows.at(-1);
    if (last && start <= last.end) last.end = Math.max(last.end, end);
    else windows.push({ start, end });
  }
  const flagged: FlaggedPassage[] = [];
  for (const w of windows) {
    const passage = text.slice(w.start, w.end);
    const signals = treatmentSignals(passage);
    if (signals.length === 0) continue;
    flagged.push({ text: passage, start: w.start, end: w.end, signals });
  }
  if (flagged.length <= max) return flagged;
  // More than can be read: the strongest, in the order they appear. The first passages of an overruling opinion
  // are its question presented ("whether Chevron should be overruled"), and its holding comes pages later.
  const kept = new Set(
    flagged
      .map((f, i) => ({ i, weight: passageWeight(f) }))
      .sort((x, y) => y.weight - x.weight || x.i - y.i)
      .slice(0, max)
      .map((x) => x.i),
  );
  return flagged.filter((_, i) => kept.has(i));
}

/** A court doing it, in its own voice: "is overruled", "we overrule", "is no longer good law". */
const DECISIVE =
  /\b(?:is|are|was|were|hereby|now|expressly|explicitly)\s+(?:\w+\s+)?(?:overruled|abrogated|repudiated|disapproved)\b|\bwe\s+(?:\w+\s+)?(?:overrule|abrogate|repudiate|disapprove)\b|\bno longer (?:good|valid|binding) (?:law|precedent)\b/i;

/** How much a flagged passage is worth reading: a court doing it, then any negative word, then a caution. */
function passageWeight(f: FlaggedPassage): number {
  if (DECISIVE.test(f.text)) return 2;
  return f.signals.some((s) => s.tier === "negative") ? 1 : 0;
}

const PARTY_WORDS = new Set([
  "united", "states", "state", "people", "commonwealth", "city", "county", "inc", "co", "corp", "company",
  "the", "of", "in", "re", "ex", "parte", "rel", "board", "department", "dept", "commissioner",
]);

/**
 * The short names a later opinion would use for a case: the first party's distinctive word, else the second's.
 * "Bowers v. Hardwick" → ["Bowers", "Hardwick"]; "United States v. Lopez" → ["Lopez"].
 */
export function shortNames(caseName: string): string[] {
  const parties = caseName.split(/\s+v\.?\s+/i);
  const names: string[] = [];
  for (const party of parties.slice(0, 2)) {
    const word = party
      .replace(/,.*$/, "")
      .split(/\s+/)
      .map((w) => w.replace(/[^A-Za-z'-]/g, ""))
      .find((w) => w.length >= 4 && /^[A-Z]/.test(w) && !PARTY_WORDS.has(w.toLowerCase()));
    if (word && !names.includes(word)) names.push(word);
  }
  return names;
}
