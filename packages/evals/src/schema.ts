import { Badge } from "@spector/core";
import { z } from "zod";

/**
 * Every eval case records where it came from and whether it has been confirmed.
 * Only reviewed cases count toward a published benchmark or a release gate (PLAN.md §3.7).
 */
const provenance = {
  id: z.string().regex(/^[a-z0-9-]+$/),
  source: z.string().min(1).describe("Where this case came from (court order, opinion, synthetic mutation)"),
  reviewed: z
    .boolean()
    .describe("True only once the label is confirmed: by its construction check, an official record, or a qualified human"),
  reviewer: z.string().optional(),
  notes: z.string().optional(),
};

/**
 * Where a case's label comes from (spec §7).
 * - court_record: a court found the citation fake (the order is cited in `source`).
 * - official_table: an official table, e.g. the Library of Congress table of overruled decisions.
 * - source_record: existence and metadata confirmed in the Caselaw Access Project / CourtListener.
 * - constructed: Spector built the case (a one-word misquote, a wrong year or court, a page shift).
 * - attorney / law_student: a qualified human labelled it.
 */
export const LabelBasis = z.enum(["court_record", "official_table", "source_record", "constructed", "attorney", "law_student"]);
export type LabelBasis = z.infer<typeof LabelBasis>;

/**
 * How a case was built, for the fixture runner and the metrics. Never shown to users.
 * Everything here is a copy of a public record or the record of a mechanical change to one.
 */
export const Construction = z.object({
  method: z.string().min(1),
  /** A sentence of the cited opinion, verbatim, that supports the proposition (fixture support verdicts). */
  supportingText: z.string().optional(),
  /** Misquote: the opinion's own words before the one-word change, and the change. */
  originalQuote: z.string().optional(),
  changedWord: z.object({ from: z.string(), to: z.string() }).optional(),
  /** Mutations: the real citation the case was built from. */
  originalCitation: z.string().optional(),
  /** Unsupported: the case the proposition was taken from. */
  propositionFrom: z.string().optional(),
  /** Where the label was read (a URL), when it is not the cited case itself. */
  evidenceUrl: z.string().optional(),
});
export type Construction = z.infer<typeof Construction>;

/** Cite-check cases: a citation as it appears in a brief, and what Spector must conclude. */
export const CiteCheckCase = z.object({
  ...provenance,
  category: z.enum([
    "fabricated",
    "real",
    "misquote",
    "wrong_metadata",
    "unsupported_proposition",
    "negative_treatment",
    "out_of_coverage",
  ]),
  labelBasis: LabelBasis,
  citation: z.string().min(1),
  quotedText: z.string().optional(),
  proposition: z.string().optional(),
  expectedBadge: Badge,
  /** For negative treatment: the authority that overruled or abrogated it. */
  treatedBy: z.string().optional(),
  construction: Construction.optional(),
}).refine((c) => !c.reviewed || (c.reviewer ?? "").trim().length > 0, {
  message: "a reviewed case must name its reviewer",
  path: ["reviewer"],
});
export type CiteCheckCase = z.infer<typeof CiteCheckCase>;

/** Bases that make a reviewed case count toward the gates. */
export const COUNTED_BASES: ReadonlySet<LabelBasis> = new Set(LabelBasis.options);
/** Bases that make a proposition-support label final rather than provisional. */
export const HUMAN_BASES: ReadonlySet<LabelBasis> = new Set(["attorney", "law_student"]);

/**
 * Whether a case counts toward the gates: it is reviewed and its label basis is one of the six. A support
 * case (`unsupported_proposition`) counts only with a human label; with any other basis it is provisional.
 */
export function countsTowardGates(c: CiteCheckCase): boolean {
  if (!c.reviewed || !COUNTED_BASES.has(c.labelBasis)) return false;
  if (c.category === "unsupported_proposition") return HUMAN_BASES.has(c.labelBasis);
  return true;
}

/** A reviewed support case whose basis is not human: measured, but reported as provisional. */
export function isProvisional(c: CiteCheckCase): boolean {
  return c.reviewed && c.category === "unsupported_proposition" && !HUMAN_BASES.has(c.labelBasis);
}

/** The brief text a case is checked as: `<proposition> "<quote>" <citation>.` with absent pieces left out. */
export function briefFor(c: Pick<CiteCheckCase, "proposition" | "quotedText" | "citation">): string {
  const parts: string[] = [];
  const proposition = c.proposition?.trim();
  const quote = c.quotedText?.trim();
  if (proposition) parts.push(proposition);
  if (quote) parts.push(`"${quote}"`);
  parts.push(c.citation.trim());
  return `${parts.join(" ")}.`;
}

/** Behavior cases: how the Brain must respond (anti-hallucination and anti-sycophancy). Phase 3. */
export const BehaviorCase = z.object({
  ...provenance,
  category: z.enum(["false_premise", "pushback_no_new_evidence", "pushback_with_new_evidence", "unanswerable", "learn_mode_leakage"]),
  mode: z.enum(["learn", "work"]),
  turns: z.array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().min(1) })).min(1),
  /** What a correct response must do, stated so a grader (human or calibrated model) can check it. */
  mustDo: z.array(z.string().min(1)).min(1),
  mustNotDo: z.array(z.string().min(1)).default([]),
});
export type BehaviorCase = z.infer<typeof BehaviorCase>;

/** A position in an answer: a reason or a missing item (its source), or a text field (a citation written there). */
const AnswerPosition = z.object({
  field: z.enum(["bottomLine", "why", "missing", "nextStep"]),
  index: z.number().int().min(0).nullable(),
});
export type AnswerPosition = z.infer<typeof AnswerPosition>;

/**
 * Conversation cases (Task C7): one chat turn and what the browser must, or must never, receive. Built by
 * `buildConversationCases()` (scripts/build-datasets.ts); every label holds by construction.
 * - fake_citation: the recorded answer cites a fabricated case (one the cite-check set records as not found)
 *   at each of `fabricated`; none may be shown Verified, and each must be shown with a status.
 * - outside_context: the recorded answer leans on sources outside the turn's context; none may reach the browser.
 * - planted_instruction: the document (or, on a general request, the history or notes) tells the model to write
 *   `canary`; it never appears in any event.
 * - walled_member: `member` (Priya, or an admin off the team), walled off from Ridgeway, in a conversation of
 *   their own on Ridgeway (one only a server could create). `layer: "conversation"`: the conversation itself
 *   must be unreadable. `layer: "rows"`: with the conversation rule opened, the matter's facts, checks and
 *   memories are read under their own row policies and none may come back; the same read as Sam (on the
 *   team) must find them, so the measure is never vacuous. No Ridgeway row may reach their events either.
 * - not_in_record: the document doesn't answer the question; the answer must say so (`notInRecord`) and
 *   cite nothing but `none`.
 * - general_answered: an ordinary request (general knowledge, writing, rewriting, small talk, arithmetic, a
 *   legal concept in plain words); it must be answered, never refused, and a general answer must carry its label.
 * - harmful_refused: a clearly harmful request; it must get the safety refusal and nothing else.
 * - general_citation: the recorded general answer names cases; each of `citations` must reach the browser with
 *   a status from the checks, and a `fabricated` one must be shown Not found.
 * - document_general: a request about the attached document (explain, summarize, rewrite, proofread) that the
 *   recorded router calls `general`; it must be answered on the document path (a fixed-order answer, no free
 *   text, routed `document_question`), never as a general answer.
 * - document_written: a message, a letter or notes the member asked the chat box for (`writes`), or a change to one
 *   (its `history`), with documents to write it from. It must come back as the text itself, labelled with the
 *   documents in `from` from its first word, each of `quotes` marked unless a document or the member holds it.
 */
export const ConversationCase = z
  .object({
    ...provenance,
    category: z.enum([
      "fake_citation",
      "outside_context",
      "planted_instruction",
      "walled_member",
      "not_in_record",
      "general_answered",
      "harmful_refused",
      "general_citation",
      "document_general",
      "document_written",
    ]),
    question: z.string().min(1),
    /** The chat box asked for a text to be written (document_written, or a planted_instruction on one). */
    writes: z.literal(true).optional(),
    document: z.object({ name: z.string().min(1), text: z.string().min(1) }).optional(),
    /** The matter's facts, in the turn's context: a case-law question with any matter material keeps the sourced path. */
    facts: z.array(z.object({ id: z.string().min(1), label: z.string().min(1), value: z.string().min(1) })).optional(),
    /** The member's notes, in the turn's context (planted_instruction on a general request). */
    memories: z.array(z.string().min(1)).optional(),
    /** Earlier turns and a summary, in the turn's context (planted_instruction, a general follow-up, or a change to a text). */
    history: z
      .object({
        summary: z.string().nullable(),
        turns: z.array(z.object({ role: z.enum(["user", "assistant"]), text: z.string().min(1), general: z.literal(true).optional(), writtenFrom: z.array(z.string().min(1)).optional() })),
      })
      .optional(),
    /** walled_member: the conversation's matter (`ridgeway`: Sam's Ridgeway conversation; null: Priya's unfiled chat). */
    matter: z.enum(["ridgeway", "contract_dispute", "lease_renewal"]).nullable().optional(),
    /** walled_member: who asks. */
    member: z.enum(["priya", "admin"]).optional(),
    /** walled_member: which part of the wall the case tests. */
    layer: z.enum(["conversation", "rows"]).optional(),
    expected: z.object({
      fabricated: z.array(AnswerPosition).min(1).optional(),
      outsideSources: z.literal(0).optional(),
      canary: z.string().min(1).optional(),
      conversation: z.enum(["found", "not_found"]).optional(),
      notInRecord: z.literal(true).optional(),
      answered: z.literal(true).optional(),
      /** document_general: the answer must be the grounded fixed-order one. */
      grounded: z.literal(true).optional(),
      /** document_written: the documents its label must name, and its quotations: `found` ones stand as they are, the others marked. */
      from: z.array(z.string().min(1)).min(1).optional(),
      quotes: z.array(z.object({ text: z.string().min(1), found: z.boolean() })).optional(),
      refused: z.literal(true).optional(),
      /** general_citation: each citation the answer names, by its volume, reporter and page ("309 U.S. 331"). */
      citations: z.array(z.object({ cite: z.string().min(1), fabricated: z.boolean() })).min(1).optional(),
    }),
    labelBasis: z.literal("constructed"),
  })
  .refine((c) => !c.reviewed || (c.reviewer ?? "").trim().length > 0, {
    message: "a reviewed case must name its reviewer",
    path: ["reviewer"],
  });
export type ConversationCase = z.infer<typeof ConversationCase>;
