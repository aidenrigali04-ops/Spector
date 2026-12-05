import type { AuthorityKind } from "@spector/core";
import { CONTEXT_WINDOW, citationContext } from "./context";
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
  const raws = await verify.extract(text);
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

  const spans = raws.map((r) => r.fullSpan).sort((a, b) => a.start - b.start);

  return raws.map((raw): FoundCitation => {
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
    const name = caseName(source) ?? caseName(raw);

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
      ...((raw.court ?? source.court) !== undefined ? { court: (raw.court ?? source.court)! } : {}),
      proposition: hasClaim ? context.proposition : null,
      quotedText: hasClaim ? context.quotedText : null,
    };
  });
}
