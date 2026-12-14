import { z } from "zod";
import { Badge } from "./badge";
import { CheckResult } from "./checks";

/** Where a passage came from. */
export const SourceKind = z.enum(["opinion", "statute", "regulation", "court_rule", "user_document", "record"]);
export type SourceKind = z.infer<typeof SourceKind>;

/** What kind of authority a citation points to. Only cases are checked in Phase 1. */
export const AuthorityKind = z.enum(["case", "statute", "record", "other"]);
export type AuthorityKind = z.infer<typeof AuthorityKind>;

/**
 * Where a passage sits in a matter's records: a page of a record, and its character offsets in that page's stored
 * text (`start` inclusive, `end` exclusive). Set in code from the page text, never taken from a model.
 */
export const RecordPageSpan = z.object({
  matterId: z.string().min(1),
  fileId: z.string().min(1),
  page: z.number().int().positive(),
  start: z.number().int().nonnegative(),
  end: z.number().int().positive(),
});
export type RecordPageSpan = z.infer<typeof RecordPageSpan>;

/**
 * A span of source text with a stable ID. Passages are the only thing the composer may cite
 * (PLAN.md §3.4 rule 1: "closed-book is forbidden").
 */
export const Passage = z.object({
  id: z.string().min(1),
  sourceId: z.string().min(1),
  sourceKind: SourceKind,
  /** Human-readable source label, e.g. "Palsgraf v. Long Island R.R. Co., 248 N.Y. 339 (1928)". */
  sourceLabel: z.string().min(1),
  text: z.string().min(1),
  /** Reporter page this passage sits on, when known (needed for pin-cite checks). */
  page: z.number().int().positive().optional(),
  paragraph: z.number().int().positive().optional(),
  /** Jurisdiction code, e.g. "us", "us-ca9", "ny". */
  jurisdiction: z.string().optional(),
  decidedOn: z.string().optional(),
  url: z.string().url().optional(),
  /**
   * For a passage from a matter's records (`sourceKind` "record"): where its text sits on the record's page. Its
   * length is the text's, and its page the passage's, so a link to it opens exactly this text.
   */
  span: RecordPageSpan.optional(),
}).superRefine((p, ctx) => {
  if (!p.span) return;
  if (p.sourceKind !== "record") ctx.addIssue({ code: "custom", path: ["span"], message: "Only a record passage has a page span." });
  if (p.span.end - p.span.start !== p.text.length) ctx.addIssue({ code: "custom", path: ["span"], message: "A span covers exactly the passage's text." });
  if (p.page !== undefined && p.page !== p.span.page) ctx.addIssue({ code: "custom", path: ["span"], message: "A span is on the passage's page." });
});
export type Passage = z.infer<typeof Passage>;

/** A citation found in a document or produced by the composer. */
export const Citation = z.object({
  id: z.string().min(1),
  /** Exactly as it appears in the text. */
  rawText: z.string().min(1),
  /** Character offsets into the document (for highlighting). */
  span: z.object({ start: z.number().int().nonnegative(), end: z.number().int().nonnegative() }).optional(),
  volume: z.string().optional(),
  reporter: z.string().optional(),
  page: z.string().optional(),
  pinCite: z.string().optional(),
  caseName: z.string().optional(),
  year: z.string().optional(),
  court: z.string().optional(),
  /** Text the document quotes from this authority, if any. */
  quotedText: z.string().optional(),
  /** The proposition the document cites this authority for. */
  proposition: z.string().optional(),
  /** Resolved source, once looked up. */
  sourceId: z.string().optional(),
});
export type Citation = z.infer<typeof Citation>;

export const VerifiedCitation = Citation.extend({
  checks: z.array(CheckResult),
  badge: Badge,
  badgeReasons: z.array(z.string()),
});
export type VerifiedCitation = z.infer<typeof VerifiedCitation>;

/** A single assertion in an answer, tied to the passages that support it. */
export const Claim = z.object({
  id: z.string().min(1),
  text: z.string().min(1),
  /**
   * legal: a statement about the law or a source — MUST cite passages.
   * framing: connective text, questions back to the user, structure — cites nothing.
   */
  kind: z.enum(["legal", "framing"]),
  passageIds: z.array(z.string()),
});
export type Claim = z.infer<typeof Claim>;

export const Mode = z.enum(["learn", "work"]);
export type Mode = z.infer<typeof Mode>;

/** Basic = existence/metadata/quote/support nationwide. Deep = + treatment, statutes, rules, benchmark. */
export const CoverageLevel = z.enum(["deep", "basic", "none"]);
export type CoverageLevel = z.infer<typeof CoverageLevel>;
