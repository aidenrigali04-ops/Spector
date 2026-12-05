import type { AuthorityKind } from "@spector/core";
import type { OpinionPage } from "@spector/sources";

export interface Span {
  start: number;
  end: number;
}

/** What the extractor returns for one citation, mapped to camelCase. No context is attached yet. */
export interface FoundCitationRaw {
  /** "c0", "c1", ... in document order; stable within one extraction. */
  id: string;
  type: "case" | "law" | "short_case" | "id" | "supra" | "other";
  rawText: string;
  normalized: string;
  span: Span;
  fullSpan: Span;
  fullText: string;
  /** The id of the full citation a short, Id. or supra form refers to; null when unresolved. */
  resolvesTo: string | null;
  volume?: string;
  reporter?: string;
  page?: string;
  section?: string;
  pinCite?: string;
  year?: string;
  court?: string;
  plaintiff?: string;
  defendant?: string;
  parenthetical?: string;
}

/** A citation plus the claim it is cited for. */
export interface FoundCitation {
  id: string;
  rawText: string;
  fullText: string;
  span: Span;
  fullSpan: Span;
  authorityKind: AuthorityKind;
  resolvesTo: string | null;
  volume?: string;
  reporter?: string;
  page?: string;
  pinCite?: string;
  caseName?: string;
  year?: string;
  court?: string;
  /** The sentence the citation supports, or null when none could be found. */
  proposition: string | null;
  /** The last quotation inside the proposition, or null. */
  quotedText: string | null;
}

export interface QuoteMatchResult {
  status: "exact" | "exact_with_alterations" | "mismatch" | "not_found";
  similarity: number;
  page: number | null;
  endPage: number | null;
  matchedText: string | null;
  diff: string | null;
}

export interface VerifyClient {
  extract(text: string): Promise<FoundCitationRaw[]>;
  documentText(
    file: Blob,
    name: string,
  ): Promise<{ text: string; kind: string; warnings: string[] }>;
  /**
   * Checks a quotation against an opinion. Give `pages` when the opinion has page breaks (the match
   * then reports the page); otherwise `pages` is null and `text` is searched as one body.
   */
  matchQuote(quote: string, pages: OpinionPage[] | null, text: string): Promise<QuoteMatchResult>;
}
