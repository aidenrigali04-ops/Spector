import type { CheckKind, CheckOutcome } from "@spector/core";
import { isRuleSet, isStateCorpus, lawCitationAtStart, lawCitations, stateCode, lawCitationText, RULE_SETS, type LawSection, type LawText } from "@spector/sources";

/**
 * A citation to the United States Code or the Code of Federal Regulations, checked against our own copy of each
 * (code only, no model): whether the
 * section is in the Code, whether it is still in force, whether the levels cited are in it, and whether words
 * quoted from it are its words. Whether it supports the sentence is not judged here. A real statute must never
 * read as failed, so anything this cannot be sure of is a caution.
 */

export interface StatuteCheck {
  kind: CheckKind;
  outcome: CheckOutcome;
  reason: string;
  evidenceText?: string;
}

export const STATUTE_SUPPORT_COPY = "Whether the section says what the sentence says isn't checked yet";
export const RULE_SUPPORT_COPY = "Whether the rule says what the sentence says isn't checked yet";
const EVIDENCE_CHARS = 600;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-12-17" as "Dec 17, 2026". */
export function dayInWords(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return m ? `${MONTHS[Number(m[2]) - 1] ?? m[2]} ${Number(m[3])}, ${m[1]}` : iso;
}

/**
 * Words for comparing: one case, one kind of quotation mark (a brief nests the Code's double marks as single
 * ones), plain hyphens, and no spaces at all, so words quoted across two provisions ("an employer—(1) to fail")
 * match text stored a provision to a line.
 */
function plain(text: string): string {
  return text
    .toLowerCase()
    .replace(/[“”„‟«»"‘’‚‛`]/g, "'")
    .replace(/[–—‑]/g, "-")
    .replace(/\s+/g, "");
}

/** The most characters a bracketed alteration may stand for. */
const ALTERED = 40;

/** Where `parts` end in `text` when they follow one another from `from`, each within `ALTERED` of the last; -1 when they don't. */
function endOf(text: string, parts: readonly string[], from: number): number {
  for (let start = text.indexOf(parts[0]!, from); start >= 0; start = text.indexOf(parts[0]!, start + 1)) {
    let at = start + parts[0]!.length;
    let whole = true;
    for (const part of parts.slice(1)) {
      const next = text.indexOf(part, at);
      if (next < 0 || next - at > ALTERED) {
        whole = false;
        break;
      }
      at = next + part.length;
    }
    if (whole) return at;
  }
  return -1;
}

/**
 * Whether a quotation is the section's words. An ellipsis stands for words left out, so each piece must be
 * there, in order; a bracketed alteration ("[the] court") matches any word or none.
 */
export function quotedFromSection(quoted: string, body: string): boolean {
  const text = plain(body);
  const pieces = quoted
    .split(/(?:\.\s?\.\s?\.\s?\.?|…)/)
    .map((p) => p.split(/\[[^\]]*\]/).map((part) => plain(part).replace(/^'+|['.,;:]+$/g, "")).filter((part) => part !== ""))
    .filter((parts) => parts.length > 0);
  if (pieces.length === 0) return false;
  let from = 0;
  for (const parts of pieces) {
    from = endOf(text, parts, from);
    if (from < 0) return false;
  }
  return true;
}

/** The level printed after this one beside it ("b" after "a", "3" after "2"), when that is sure: "(i)" after "(h)" may be a roman numeral below it. */
function nextLevel(s: string): string | null {
  if (/^\d+$/.test(s)) return String(Number(s) + 1);
  if (!/^[a-zA-Z]$/.test(s) || /[zZ]/.test(s)) return null;
  const next = String.fromCharCode(s.charCodeAt(0) + 1);
  return /[ivxIVX]/.test(next) || /[ivxIVX]/.test(s) ? null : next;
}

type LevelForm = "paren" | "line" | "part";
/**
 * The first line at or after a place that opens with a level's label, as New York prints one: "(b)", "1." or, in a
 * few long sections, "PART B". `only` keeps to one of the three.
 */
function linesOpening(body: string, s: string, from: number): { at: number; end: number; form: LevelForm }[] {
  const forms: [LevelForm, string][] = [["paren", `\\(${s}\\)`]];
  if (/^(?:\d{1,3}(?:-[a-z])?|[a-zA-Z])$/.test(s)) forms.push(["line", `${s}\\.\\s`]);
  if (/^[A-Z]$/.test(s)) forms.push(["part", `PART ${s}\\b`]);
  return forms
    .flatMap(([form, label]) => {
      const line = new RegExp(`(^|\\n)[^\\S\\n]*${label}`, "g");
      line.lastIndex = from;
      const m = line.exec(body);
      return m ? [{ at: m.index + m[1]!.length, end: m.index + m[0].length, form }] : [];
    })
    .sort((x, y) => x.at - y.at);
}

/** A numbered text's levels from a place, before another: each way a level may be printed is tried, the earliest first. */
function numberedStart(body: string, levels: readonly string[], from: number, until: number): number {
  const [s, ...rest] = levels;
  if (s === undefined) return -1;
  const opening = linesOpening(body, s, from).filter((l) => l.at < until);
  // A label that opens no line may follow another on its line: "(a) (i) The defendant…".
  const inline = body.indexOf(`(${s})`, from);
  const tries = [...opening, ...(inline >= 0 && inline < until && !opening.some((l) => l.form === "paren") ? [{ at: inline, end: inline + s.length + 2, form: "paren" as const }] : [])];
  const next = nextLevel(s);
  for (const found of tries) {
    if (rest.length === 0) return found.at;
    // The level ends at the next line of its own kind: "5." after "4.", not a "(5)" nested under it.
    const beside = next ? linesOpening(body, next, found.end).find((l) => l.form === found.form) : undefined;
    const at = numberedStart(body, rest, found.end, beside && beside.at < until ? beside.at : until);
    if (at >= 0) return at;
  }
  return -1;
}

// How Florida prints each depth, outermost first: "(1)", "(a)", "1.", "a.", "(I)". A label's form is its depth's,
// however the citation writes it: "(3)(a)(1)" and "(3)(a)1." are the same place.
const TIERS: readonly { kind: RegExp; open: (s: string) => string }[] = [
  { kind: /^\(\d+\)/, open: (s) => `(${s})` },
  { kind: /^\([a-z]+\)/, open: (s) => `(${s})` },
  { kind: /^\d+\./, open: (s) => `${s}.` },
  { kind: /^[a-z]+\./, open: (s) => `${s}.` },
  { kind: /^\([A-Z]+\)/, open: (s) => `(${s})` },
];

/**
 * Where the last of the levels stands in a text whose every level opens a line of its own, in a set form for its
 * depth. A level is the line that opens with its label in its depth's form, after its parent's line and before
 * the next line that opens a level of the parent's depth or above. -1 when it is not there, or the citation
 * goes deeper than the forms do.
 */
function tieredStart(body: string, levels: readonly string[]): number {
  if (levels.length === 0 || levels.length > TIERS.length) return -1;
  const lines: { at: number; text: string }[] = [];
  for (let at = 0; at <= body.length; ) {
    const end = body.indexOf("\n", at);
    lines.push({ at, text: body.slice(at, end < 0 ? body.length : end) });
    if (end < 0) break;
    at = end + 1;
  }
  let first = 0;
  let last = lines.length;
  let found = -1;
  for (const [depth, s] of levels.entries()) {
    const label = TIERS[depth]!.open(s);
    let i = first;
    while (i < last && !(lines[i]!.text === label || lines[i]!.text.startsWith(`${label} `))) i++;
    if (i >= last) return -1;
    found = lines[i]!.at;
    first = i + 1;
    // The level runs to the next line that opens one of its own depth or a shallower one.
    let end = first;
    while (end < last && !TIERS.slice(0, depth + 1).some((t) => t.kind.test(lines[end]!.text))) end++;
    last = end;
  }
  return found;
}

/** How a text prints its levels: true as New York does; "lines" when every level opens a line of its own in a set form for its depth, as Florida's do, so a label inside a line is only a cross-reference. */
export type Numbered = boolean | "lines";

/**
 * Where the last of the levels cited below a section ("(b)(1)") stands in its text, each after the one before and
 * before the line that opens the level beside it: "(a)(7)" is not there when the only "(7)" is under "(b)". -1
 * when it is not there. `numbered` reads a text as New York prints one: a level is the line it opens ("1.", "(a)"),
 * so that a cross-reference earlier in the text is not taken for it, and ends at the next line of its own kind.
 */
export function subsectionStart(body: string, subsections: readonly string[], numbered: Numbered = false): number {
  if (numbered === "lines") {
    const at = tieredStart(body, subsections);
    // An interstate compact printed inside a section numbers each article afresh: its levels are read the looser way.
    return at >= 0 || !/^ARTICLE [IVXL]+\b/m.test(body) ? at : numberedStart(body, subsections, 0, body.length);
  }
  if (numbered) return numberedStart(body, subsections, 0, body.length);
  let from = 0;
  let until = body.length;
  let at = -1;
  for (const s of subsections) {
    const next = nextLevel(s);
    at = body.indexOf(`(${s})`, from);
    if (at < 0 || at >= until) return -1;
    from = at + s.length + 2;
    const beside = next ? body.indexOf(`\n(${next})`, from) : -1;
    if (beside >= 0 && beside < until) until = beside;
  }
  return at;
}

/** Whether the levels cited below a section are in its text. */
export function hasSubsections(body: string, subsections: readonly string[], numbered: Numbered = false): boolean {
  return subsections.length === 0 || subsectionStart(body, subsections, numbered) >= 0;
}

const GONE: Readonly<Record<string, string>> = {
  repealed: "was repealed",
  omitted: "was omitted",
  transferred: "was moved elsewhere",
  unknown: "has no text now",
  reserved: "is reserved and has no text",
  abrogated: "was abrogated",
  unconstitutional: "was declared unconstitutional, as its publisher notes",
  amended: "was amended, and its publisher has not yet printed the new text",
  not_yet: "is not yet in effect",
  expired: "has expired, as its publisher notes",
  noted: "carries a note from its publisher",
};

/**
 * The six checks for a citation to the United States Code. Null when the citation names no Code section this
 * reads, or the Code cannot be read now: the caller then says it was not checked.
 */
export async function statuteChecks(
  c: { rawText: string; fullText: string; quotedText: string | null; written?: string },
  law: LawText,
): Promise<StatuteCheck[] | null> {
  // `written` is the document from where the citation starts: the extractor's own text stops at the section's
  // number ("29 C.F.R. § 1604.11"), before the levels cited and before a number's own parentheses ("1.401(k)-1").
  const cite = (c.written ? lawCitationAtStart(c.written) : undefined) ?? lawCitations(c.fullText || c.rawText)[0] ?? lawCitations(c.rawText)[0];
  if (!cite) return null;
  const rule = isRuleSet(cite.corpus);
  const state = isStateCorpus(cite.corpus);
  const code = isRuleSet(cite.corpus) ? RULE_SETS[cite.corpus].name : (stateCode(cite.corpus, cite.title)?.name ?? (cite.corpus === "cfr" ? "the Code of Federal Regulations" : "the United States Code"));
  const unit = rule ? "rule" : "section";
  // California and New York call the first level below a section a subdivision, as the federal rules do.
  const level = rule || cite.corpus === "ca" || cite.corpus === "ny" ? "subdivision" : "subsection";
  // New York prints a subdivision as a line that opens "1.", and lawyers cite it "(1)". Florida prints each level
  // on a line of its own, its third as "1.".
  const numbered: Numbered = cite.corpus === "fl" ? "lines" : cite.corpus === "ny";
  let got = await law.section(cite).catch(() => null);
  if (!got) return null;
  // "§§ 1331-1332" reads as one number: when the Code has none by it, the first of the range is the section cited.
  // Only for "§§": a single section's number may have a hyphen of its own, and a made-up one must not pass as its base.
  const first = cite.section.split("-")[0]!;
  if (cite.range && got.sections.length === 0 && first !== cite.section) {
    const range = await law.section({ ...cite, section: first }).catch(() => null);
    if (range && range.sections.length > 0) {
      got = range;
      cite.section = first;
      cite.subsections = [];
    }
  }
  // New York's lawyers also write a subdivision after a point: "VTL § 1192.2" is section 1192, subdivision 2.
  const pointed = /^(\d+)\.(\d+)$/.exec(cite.section);
  if (cite.corpus === "ny" && got.sections.length === 0 && pointed) {
    const base = await law.section({ ...cite, section: pointed[1]! }).catch(() => null);
    if (base && base.sections.length > 0) {
      got = base;
      cite.section = pointed[1]!;
      cite.subsections = [pointed[2]!, ...cite.subsections];
    }
  }
  const name = lawCitationText({ corpus: cite.corpus, title: cite.title, section: cite.section });
  // Texas says its online text does not replace the official versions, and New York's Senate that its service is
  // not an official source, so the result says which text was read.
  const asOf =
    cite.corpus === "tx"
      ? `${code} as the Legislature publishes it online (not the official version), files of ${dayInWords(got.release.through)}`
      : cite.corpus === "ny"
        ? `${code} as the State Senate publishes it online (not an official source), current through ${dayInWords(got.release.through)}`
        : cite.corpus === "fl"
          ? `the ${/^\d{4} Florida Statutes$/.test(got.release.release) ? got.release.release : "Florida Statutes"} as the Legislature publishes them online, read ${dayInWords(got.release.through)}`
        : `${code}, current through ${dayInWords(got.release.through)}`;
  const support: StatuteCheck = { kind: "proposition_support", outcome: "out_of_coverage", reason: rule ? RULE_SUPPORT_COPY : STATUTE_SUPPORT_COPY };
  if (got.sections.length === 0) {
    const reason = rule ? `No Rule ${cite.section} in ${asOf}` : state ? `No section ${cite.section} in ${asOf}` : `No section ${cite.section} in Title ${cite.title} of ${asOf}`;
    return [
      { kind: "existence", outcome: "fail", reason },
      ...(["metadata", "pin_cite", "quote_fidelity", "treatment"] as const).map((kind) => ({ kind, outcome: "not_applicable" as const, reason: `Skipped because the ${unit} wasn't found` })),
      support,
    ];
  }
  // The text meant: of those with words, the one that holds the quotation, else the one with the levels cited, else
  // the first printed (a later one is a version not yet in effect, or another section given the same number).
  const worded = got.sections.filter((s) => s.body !== "");
  const section: LawSection =
    (c.quotedText ? worded.find((s) => quotedFromSection(c.quotedText!, `${s.heading} ${s.body.replace(/\n/g, " ")}`)) : undefined) ??
    (cite.subsections.length > 0 ? worded.find((s) => hasSubsections(s.body, cite.subsections, numbered)) : undefined) ??
    worded[0] ??
    got.sections[0]!;
  // What the publisher says of this text, when it says anything: it stands first in the credit, before " || ".
  const noteAt = section.credit.indexOf(" || ");
  const note = noteAt > 0 ? `: “${section.credit.slice(0, noteAt).slice(0, 240)}”` : "";
  // No words to read a level or a quotation against; a section with a status may still print its words.
  const gone = section.body === "";
  const flagged = gone || section.status !== "";
  const evidence = `${name}. ${section.heading}\n${section.body}`.slice(0, EVIDENCE_CHARS);
  const results: StatuteCheck[] = [
    { kind: "existence", outcome: "pass", reason: `${name} is in ${asOf}`, evidenceText: evidence },
    // A California section has no heading of its own: the heading it sits under says what it is about.
    { kind: "metadata", outcome: "pass", reason: section.heading ? `It is headed "${section.heading.replace(/\.$/, "")}"` : state && section.chapter ? `It is under "${section.chapter}"` : `The ${unit} number matches` },
  ];
  if (cite.subsections.length === 0) results.push({ kind: "pin_cite", outcome: "not_applicable", reason: `No ${level} is cited` });
  else if (gone) results.push({ kind: "pin_cite", outcome: "not_applicable", reason: `The ${unit} has no text now` });
  else {
    const levels = cite.subsections.map((s) => `(${s})`).join("");
    results.push(
      hasSubsections(section.body, cite.subsections, numbered)
        ? { kind: "pin_cite", outcome: "pass", reason: `The ${unit} has a ${level} ${levels}` }
        : { kind: "pin_cite", outcome: "fail", reason: `The ${unit} has no ${level} ${levels} now` },
    );
  }
  if (!c.quotedText) results.push({ kind: "quote_fidelity", outcome: "not_applicable", reason: "Nothing is quoted" });
  else if (gone) results.push({ kind: "quote_fidelity", outcome: "uncertain", reason: `The ${unit} has no text now, so the quotation can't be compared` });
  else
    results.push(
      quotedFromSection(c.quotedText, `${section.heading} ${section.body.replace(/\n/g, " ")}`)
        ? { kind: "quote_fidelity", outcome: "pass", reason: `The quoted words are in the ${unit}` }
        : // The quotation is the sentence's last, and may be from a case cited beside the statute: a caution, never a failure.
          { kind: "quote_fidelity", outcome: "warn", reason: `The quoted words are not in this ${unit} as it reads now. Check them, unless they quote another source` },
    );
  results.push(support);
  results.push(
    flagged
      ? { kind: "treatment", outcome: "warn", reason: `${name} ${GONE[section.status] ?? "has no text now"}${note} (${asOf})` }
      : got.sections.length > 1
        ? { kind: "treatment", outcome: "warn", reason: state ? `More than one text of ${name} is printed (an amendment not yet in effect, or separate sections given one number): check which is meant (${asOf})` : `More than one text of ${name} is printed: an amendment is not yet in effect (${asOf})` }
        : { kind: "treatment", outcome: "pass", reason: `In force in ${asOf}. Court decisions on the ${unit} are not checked` },
  );
  return results;
}
