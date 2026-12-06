import type { AuthorityKind } from "@spector/core";
import { CONTEXT_WINDOW, caseNameBefore, citationContext, isLeadInRun } from "./context";
import type { FoundCitation, FoundCitationRaw, Span, VerifyClient } from "./types";

/** A proposition shorter than this is a fragment, not a claim a reviewer could check support for. */
const MIN_PROPOSITION_WORDS = 4;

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

/**
 * The extractor reads two citations joined by ", and" or ", with" as one when the first has a year in
 * parentheses and the second follows: the first then gets the second's year and court, and a span that runs to
 * the second's end ("Chisholm, 298 Mich. 25 (1941), and 21st Century ..., 747 F.3d 331 (5th Cir. 2014)" gives
 * the first 2014 and ca5). A case citation whose span holds another citation is cut back to its own
 * parenthetical: its year is the one written there, its court is kept only when that parenthetical names a
 * numbered circuit, and otherwise unknown (never a mismatch).
 */
function unmergeParentheticals(text: string, raws: FoundCitationRaw[]): FoundCitationRaw[] {
  return raws.map((raw) => {
    if (raw.type !== "case") return raw;
    const merged = raws.some((o) => o !== raw && o.span.start > raw.span.end && o.span.start < raw.fullSpan.end);
    if (!merged) return raw;
    const own = /^[^()]*?\(([^()]*)\)/.exec(text.slice(raw.span.end, raw.fullSpan.end));
    const { year: _year, court: _court, ...rest } = raw;
    if (!own) return rest;
    const end = raw.span.end + own[0].length;
    const year = /\b(1[6-9]\d\d|20\d\d)\b/.exec(own[1]!)?.[1];
    const court = circuitCourt(own[0], { ...raw, span: { start: 0, end: 0 }, fullSpan: { start: 0, end: own[0].length } });
    return {
      ...rest,
      fullSpan: { start: raw.fullSpan.start, end },
      fullText: text.slice(raw.fullSpan.start, end),
      ...(year ? { year } : {}),
      ...(court ? { court } : {}),
    };
  });
}

/**
 * The court of a federal circuit written the Bluebook way, "(3d Cir. 2014)". The extractor reads "2d Cir." and
 * "3rd Cir." but not "3d Cir.", so such a citation would have no court and the court would never be compared.
 * Only the numbered circuits are read here; any other form stays as the extractor left it.
 */
function circuitCourt(text: string, raw: FoundCitationRaw): string | undefined {
  const tail = text.slice(raw.span.end, raw.fullSpan.end);
  const m = /\((?:[^()]*?\s)?(\d{1,2})(?:st|nd|rd|d|th)\s+Cir\.(?:\s+\d{4})?\)/.exec(tail);
  const n = m ? Number(m[1]) : 0;
  return n >= 1 && n <= 11 ? `ca${n}` : undefined;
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
  const raws = unmergeParentheticals(text, await verify.extract(text));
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

  return raws.map((rawCitation): FoundCitation => {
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
    const context = citationContext(doc, {
      start: raw.fullSpan.start - offset,
      end: raw.fullSpan.end - offset,
    });
    const words = context.proposition?.split(/\s+/).filter(Boolean).length ?? 0;
    const hasClaim = context.proposition !== null && words >= MIN_PROPOSITION_WORDS;

    // A short form that could not be tied to a full cite has no page of its own to look up.
    const unresolved = short && root === null;
    const source = inherits ? root : raw;
    const kind: AuthorityKind = short ? (root ? kindOf(root) : "case") : kindOf(raw);
    const court = raw.court ?? source.court ?? (raw.type === "case" ? circuitCourt(text, raw) : undefined);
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
      proposition: hasClaim ? context.proposition : null,
      quotedText: hasClaim ? context.quotedText : null,
    };
  });
}
