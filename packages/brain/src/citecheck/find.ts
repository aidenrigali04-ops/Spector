import type { AuthorityKind } from "@spector/core";
import { ownCitationsFound } from "@spector/sources";
import { bluebookCourtKey, courtIdFor } from "./checks/court";
import { CONTEXT_WINDOW, caseNameBefore, citationContext, claimAfterCitation, claimAfterLeadIn, explainedClaim, isLeadInRun } from "./context";
import type { FoundCitation, FoundCitationRaw, Span, VerifyClient } from "./types";

/** A proposition shorter than this is a fragment, not a claim a reviewer could check support for. */
const MIN_PROPOSITION_WORDS = 4;

/** How far back from a citation its name is read. */
const NAME_LOOKBACK = 600;

const RECORD_CITE = /^\s*(?:R\.\s*(?:at|\d)|ECF\s+No\b)/i;

const SHORT_FORMS = new Set<FoundCitationRaw["type"]>(["short_case", "id", "supra"]);

function caseName(raw: FoundCitationRaw): string | undefined {
  const plaintiff = raw.plaintiff?.trim();
  const defendant = raw.defendant?.trim();
  if (plaintiff && defendant) return `${plaintiff} v. ${defendant}`;
  return plaintiff || defendant || undefined;
}

function kindOf(raw: FoundCitationRaw): AuthorityKind {
  if (raw.type === "case") return "case";
  if (raw.type === "law") return "statute";
  if (raw.type === "other" && (RECORD_CITE.test(raw.rawText) || RECORD_CITE.test(raw.fullText))) {
    return "record";
  }
  return "other";
}

/** A word as compared between two readings of a name: lowercase letters and digits only. */
const cmp = (w: string) => w.toLowerCase().replace(/[^a-z0-9]/g, "");
const wordsOf = (s: string) => s.split(/\s+/).filter((w) => cmp(w) !== "");

/**
 * The same word in two readings of a name. The extractor cuts a word at an apostrophe ("Ass'" for "Ass'n",
 * "Tyler'" for "Tyler's"), so a word of the extractor's that ends in one matches a longer word that begins
 * the same.
 */
function sameWord(extractor: string, reader: string): boolean {
  const a = cmp(extractor);
  const b = cmp(reader);
  if (a === b) return true;
  // The cut leaves the apostrophe last, or last before punctuation: "Ass'", "Gatti',".
  return /['’][^A-Za-z0-9]*$/.test(extractor) && b.startsWith(a);
}

/**
 * True when `part` is a contiguous run of `whole`'s words that starts (`at: "start"`) or ends (`"end"`) it.
 * `partIs` says whose words `part` holds, which matters only for a word the extractor cut at an apostrophe.
 */
function runAt(part: string[], whole: string[], at: "start" | "end", partIs: "extractor" | "reader" = "extractor"): boolean {
  if (part.length === 0 || part.length > whole.length) return false;
  const offset = at === "start" ? 0 : whole.length - part.length;
  return part.every((w, i) => (partIs === "extractor" ? sameWord(w, whole[offset + i]!) : sameWord(whole[offset + i]!, w)));
}

/**
 * Whether the reader's name (`caseNameBefore`) may replace the extractor's. The extractor's name is the
 * baseline: the reader's must EXTEND it. Each party the extractor gave must appear in the reader's party as
 * a contiguous run, with the extra words on the right side: more words to the left of the plaintiff
 * ("Aspen Mining & Smelting Co."), more to the right of the defendant. The one other change allowed is the
 * reader dropping a sentence's opening words the extractor ran into the plaintiff ("the Naturalization Act.
 * United States", "Importantly Roe"). With no name from the extractor (a bare cite) the reader's stands:
 * `caseNameBefore` only reads a name that ends right before the citation.
 */
function readerExtends(raw: FoundCitationRaw, reader: string, sentenceInitial: boolean): boolean {
  const extPlaintiff = raw.plaintiff?.trim() ?? "";
  const extDefendant = raw.defendant?.trim() ?? "";
  if (!extPlaintiff && !extDefendant) return true;
  const parts = reader.split(/\s+(?:v|vs)\.?\s+/i);
  if (parts.length !== 2) return false;
  const [rp, rd] = [wordsOf(parts[0]!), wordsOf(parts[1]!)];

  if (extDefendant && !runAt(wordsOf(extDefendant), rd, "start")) return false;
  if (!extPlaintiff) return true;
  const ep = wordsOf(extPlaintiff);
  if (runAt(ep, rp, "end")) return true;
  // The reader dropped words from the front of the extractor's plaintiff: allowed when they were all lead-in
  // words ("Compare", "Following", "Because of": see `LEAD_IN_WORDS`) or ended a sentence. Dropping only
  // shortens the name toward the text right before the citation; the metadata check still compares both
  // parties with the source. A plaintiff's only word is never dropped: the reader's plaintiff is a run of
  // its words, so at least one word remains.
  if (runAt(rp, ep, "end", "reader")) {
    const dropped = ep.slice(0, ep.length - rp.length);
    return isLeadInRun(dropped, sentenceInitial) || /\.["”’')\]]*$/.test(dropped[dropped.length - 1]!);
  }
  return false;
}

const YEAR = /\b(1[6-9]\d\d|20\d\d)\b/;

interface Own {
  /** The parenthetical's text, without the brackets. */
  body: string;
  /** Offset in the document just after its closing bracket. */
  end: number;
}

/**
 * A citation's own parenthetical (ruling R44): the first "( ... )" after its reporter cite and pin and before
 * the next citation's start that holds a year or a court a brief can write ("(en banc)", "(per curiam)" and an
 * explanatory "(holding ...)" are not it). A nested "(quoting X, 5 U.S. 1 (1803))" belongs to the outer
 * citation's trailing text, and X has its own parenthetical.
 */
function ownParenthetical(text: string, raw: FoundCitationRaw, nextStart: number): Own | null {
  const region = text.slice(raw.span.end, nextStart);
  for (const m of region.matchAll(/\(([^()]*)\)/g)) {
    const body = m[1]!;
    if (YEAR.test(body) || bluebookCourtKey(body)) {
      return { body, end: raw.span.end + m.index! + m[0].length };
    }
  }
  return null;
}

/**
 * Year and court from each citation's own parenthetical (ruling R44), not from where the extractor happened
 * to look. The extractor reads "A (1941), and B (5th Cir. 2014)" as one and gives A the year 2014 and a span
 * that runs to the end of B, and gives the second of a pair the first's name.
 *
 * - With a parenthetical of its own: the year is the one written there. The extractor's court is kept only when
 *   the extractor's year is that same year; otherwise the court is read from the parenthetical (a numbered
 *   circuit, the D.C. or Federal Circuit, the Supreme Court as an id; a district as the text written, for
 *   the metadata check to read), and where it cannot be read it is unknown, never a mismatch.
 * - With none: the extractor's year and court stand only when no other citation lies inside its span;
 *   otherwise both are unknown. A parallel cite ("347 U.S. 483, 74 S. Ct. 686 (1954)") shares the parenthetical
 *   of the cite that follows it: only punctuation and a pin lie between them.
 */
function repairParentheticals(
  text: string,
  raws: FoundCitationRaw[],
): { raws: FoundCitationRaw[]; courtText: Map<string, string> } {
  const courtText = new Map<string, string>();
  const nextStartOf = (raw: FoundCitationRaw) => {
    const starts = raws.filter((o) => o !== raw && o.span.start >= raw.span.end).map((o) => o.span.start);
    return starts.length > 0 ? Math.min(...starts) : text.length;
  };
  const ownOf = new Map<string, Own | null>();
  for (const raw of raws) if (raw.type === "case") ownOf.set(raw.id, ownParenthetical(text, raw, nextStartOf(raw)));

  // A parallel cite takes the parenthetical of the case citation that follows it directly.
  const parallelOwn = (raw: FoundCitationRaw): Own | null => {
    for (let hop = 0, cur = raw; hop < 4; hop++) {
      const next = raws
        .filter((o) => o !== cur && o.span.start >= cur.span.end)
        .sort((a, b) => a.span.start - b.span.start)[0];
      if (!next || next.type !== "case" || !/^[\s,;\d\-–—.]*$/.test(text.slice(cur.span.end, next.span.start))) return null;
      const own = ownOf.get(next.id);
      if (own) return own;
      cur = next;
    }
    return null;
  };

  const out = raws.map((raw): FoundCitationRaw => {
    if (raw.type !== "case") return raw;
    const inside = raws.some((o) => o !== raw && o.span.start > raw.span.end && o.span.start < raw.fullSpan.end);
    const own = ownOf.get(raw.id) ?? parallelOwn(raw);
    const { year: extYear, court: extCourt, ...rest } = raw;
    if (!own) return inside ? rest : raw;

    const year = YEAR.exec(own.body)?.[1];
    const key = bluebookCourtKey(own.body);
    let court: string | undefined;
    if (extYear !== undefined && extYear === year && extCourt !== undefined) court = extCourt;
    else if (key) {
      court = courtIdFor(key);
      if (court === undefined) courtText.set(raw.id, own.body.replace(YEAR, "").replace(/\s+/g, " ").trim());
    }
    // A merged citation is cut back to its own parenthetical.
    const mine = ownOf.get(raw.id);
    const span = inside && mine ? { start: raw.fullSpan.start, end: mine.end } : raw.fullSpan;
    return {
      ...rest,
      fullSpan: span,
      fullText: inside && mine ? text.slice(span.start, span.end) : raw.fullText,
      ...(year ? { year } : {}),
      ...(court !== undefined ? { court } : {}),
    };
  });
  return { raws: out, courtText };
}

/**
 * The text before a citation with every other citation blanked out (spaces of equal length), cut to the
 * window `citationContext` reads. Offsets inside the returned text are shifted by `-offset`.
 *
 * Without this, a later member of a string cite (`A, 1 U.S. 1; B, 2 U.S. 2.`) would see the earlier
 * member's text as the start of its own sentence and get that, not the sentence they all support.
 */
function textBefore(
  text: string,
  own: Span,
  others: Span[],
): { doc: string; offset: number } {
  const end = Math.max(0, Math.min(own.start, text.length));
  const offset = Math.max(0, end - CONTEXT_WINDOW - 100);
  let doc = "";
  let cursor = offset;
  for (const other of others) {
    const from = Math.max(other.start, cursor, offset);
    const to = Math.min(other.end, end);
    if (to <= from) continue;
    doc += text.slice(cursor, from) + " ".repeat(to - from);
    cursor = to;
  }
  doc += text.slice(cursor, end);
  return { doc, offset };
}

/**
 * Finds every citation in `text` and the claim each one is cited for.
 *
 * Short forms, Id. and supra become cases that carry their full citation's volume, reporter, page, name,
 * year and court (and their own pin cite), with `resolvesTo` naming the full citation itself even when the
 * extractor pointed at another short form. A short form whose full citation is not a case takes that
 * authority's kind instead, and one with no full citation stays a case that cannot be looked up.
 */
export async function findCitations(text: string, verify: VerifyClient): Promise<FoundCitation[]> {
  const repaired = repairParentheticals(text, await verify.extract(text));
  const raws = repaired.raws;
  const byId = new Map(raws.map((r) => [r.id, r]));

  /** The full citation a short form ultimately refers to, or null when the chain breaks. */
  const rootOf = (raw: FoundCitationRaw): FoundCitationRaw | null => {
    let current = raw;
    const seen = new Set<string>([raw.id]);
    while (SHORT_FORMS.has(current.type)) {
      const next = current.resolvesTo ? byId.get(current.resolvesTo) : undefined;
      if (!next || seen.has(next.id)) return null;
      seen.add(next.id);
      current = next;
    }
    return current;
  };

  // The extractor cuts a case name short at an ampersand, a comma, "ex rel.", an apostrophe or a quotation
  // mark, and runs on past a sentence ending in a word it does not know. A full case citation's name is
  // read again from the text and replaces the extractor's only when it extends it (`readerExtends`); its
  // span then starts where the name does, so the claim it supports is what came before the name, and a
  // name that holds quotation marks is not read as a quotation.
  const named = new Map<string, { name: string; start: number }>();
  for (const raw of raws) {
    if (raw.type !== "case") continue;
    const found = caseNameBefore(text, raw.span.start);
    const before = text.slice(Math.max(0, raw.fullSpan.start - 20), raw.fullSpan.start);
    const sentenceInitial = raw.fullSpan.start === 0 || /(?:^|[.!?:;,(\[]["”’')\]]*\s*)$/.test(before) || before.trim() === "";
    if (found && found.start <= raw.span.start && readerExtends(raw, found.name, sentenceInitial)) {
      named.set(raw.id, found);
    }
  }
  const fullSpanOf = (raw: FoundCitationRaw): Span => {
    const n = named.get(raw.id);
    return n ? { start: n.start, end: raw.fullSpan.end } : raw.fullSpan;
  };

  const spans = raws.map(fullSpanOf).sort((a, b) => a.start - b.start);

  /** Where the citation before this one ends: its own parenthetical's end, or its core when its span runs past this one. */
  const previousEnd = (raw: FoundCitationRaw): number =>
    Math.max(
      0,
      ...raws
        .filter((o) => o !== raw)
        .map((o) => (o.fullSpan.end <= raw.span.start ? o.fullSpan.end : o.span.end <= raw.span.start ? o.span.end : 0)),
    );

  const found = raws.map((rawCitation): FoundCitation => {
    const own = named.get(rawCitation.id);
    const raw: FoundCitationRaw = own
      ? {
          ...rawCitation,
          fullSpan: fullSpanOf(rawCitation),
          fullText: text.slice(own.start, rawCitation.fullSpan.end),
        }
      : rawCitation;
    const short = SHORT_FORMS.has(raw.type);
    const root = short ? rootOf(raw) : raw;
    const inherits = short && root !== null && root.type === "case";

    const others = spans.filter((s) => !(s.start === raw.fullSpan.start && s.end === raw.fullSpan.end));
    const { doc, offset } = textBefore(text, raw.fullSpan, others);
    // A claim written after its citation (`Case, 1 U.S. 1 (1900): the point.`) is that citation's claim.
    const nextStart = Math.min(text.length, ...others.filter((s) => s.start >= raw.fullSpan.end).map((s) => s.start));
    const after = text.slice(raw.fullSpan.end, Math.min(nextStart, raw.fullSpan.end + CONTEXT_WINDOW));
    const told: { pastCitation?: boolean } = {};
    const before = claimAfterCitation(after) ?? citationContext(doc, { start: raw.fullSpan.start - offset, end: raw.fullSpan.end - offset }, told);
    const context =
      // `In Brown, 347 U.S. 483, 495 (1954), the Court held ...`: the claim follows the citation.
      claimAfterLeadIn(before.proposition, after, MIN_PROPOSITION_WORDS) ??
      // `... Twombly. See also Roe v. Wade, 410 U.S. 113 (1973) (recognizing ...)`: its own explanation, not Twombly's sentence.
      (told.pastCitation ? explainedClaim(raw.parenthetical, MIN_PROPOSITION_WORDS) : null) ??
      before;
    const words = context.proposition?.split(/\s+/).filter(Boolean).length ?? 0;
    const hasClaim = context.proposition !== null && words >= MIN_PROPOSITION_WORDS;

    // A short form that could not be tied to a full cite has no page of its own to look up.
    const unresolved = short && root === null;
    const source = inherits ? root : raw;
    const kind: AuthorityKind = short ? (root ? kindOf(root) : "case") : kindOf(raw);
    const court = raw.court ?? source.court;
    const courtText = repaired.courtText.get(raw.id) ?? repaired.courtText.get(source.id);
    // What the metadata check reads the brief's case name from: the text since the previous citation, and
    // the extractor's own name for a citation with no "v." before it.
    const nameContext =
      raw.type === "case" ? text.slice(Math.max(previousEnd(raw), raw.span.start - NAME_LOOKBACK), raw.span.start) : undefined;
    const extractorName = raw.type === "case" ? caseName(rawCitation) : undefined;
    const name = (source ? (named.get(source.id)?.name ?? caseName(source)) : undefined) ?? caseName(raw);

    return {
      id: raw.id,
      rawText: raw.rawText,
      fullText: raw.fullText,
      span: raw.span,
      fullSpan: raw.fullSpan,
      authorityKind: kind,
      resolvesTo: short && root ? root.id : null,
      ...(!unresolved && source.volume !== undefined ? { volume: source.volume } : {}),
      ...(!unresolved && source.reporter !== undefined ? { reporter: source.reporter } : {}),
      ...(!unresolved && source.page !== undefined ? { page: source.page } : {}),
      ...(raw.pinCite !== undefined ? { pinCite: raw.pinCite } : {}),
      ...(name !== undefined ? { caseName: name } : {}),
      ...((raw.year ?? source.year) !== undefined ? { year: (raw.year ?? source.year)! } : {}),
      ...(court !== undefined ? { court } : {}),
      ...(courtText !== undefined && court === undefined ? { courtText } : {}),
      ...(nameContext !== undefined ? { nameContext } : {}),
      ...(extractorName !== undefined ? { extractorName } : {}),
      proposition: hasClaim ? context.proposition : null,
      quotedText: hasClaim ? context.quotedText : null,
    };
  });
  return withCourtRules(text, found);
}

/**
 * The federal court rules and state-code sections the text cites ("Fed. R. Civ. P. 12(b)(6)", "Code Civ. Proc.,
 * § 425.16"), which the extractor reads in part or not at all, added in the document's order. One the extractor
 * read as a case or a law keeps the extractor's row, with its claim; one it read only as an unknown mark ("§")
 * is replaced. They are added after every other citation has its claim, so no other citation's claim changes;
 * an added citation carries no claim or quotation of its own yet.
 */
function withCourtRules(text: string, found: FoundCitation[]): FoundCitation[] {
  const over = (c: FoundCitation, r: { start: number; end: number }) => c.span.start < r.end && r.start < c.span.end;
  const own = ownCitationsFound(text).filter((r) => !found.some((c) => c.authorityKind !== "other" && over(c, r)));
  if (own.length === 0) return found;
  const added = own.map((r, i): FoundCitation => {
    const span = { start: r.start, end: r.end };
    const written = text.slice(r.start, r.end);
    return { id: `r${i}`, rawText: written, fullText: written, span, fullSpan: span, authorityKind: "statute", resolvesTo: null, proposition: null, quotedText: null };
  });
  const kept = found.filter((c) => !(c.authorityKind === "other" && own.some((r) => over(c, r))));
  return [...kept, ...added].sort((a, b) => a.span.start - b.span.start);
}
