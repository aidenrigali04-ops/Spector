import { z } from "zod";
import type { CitationView } from "./run-view";

/**
 * A conversation answer, in the owner's fixed order: the bottom line, why (at most three points, each with
 * its source), what is missing (at most three, most serious first), the next step. Browser-safe: no engine,
 * profile or provider detail lives here.
 */

/** Where one point of an answer comes from. `none` is shown as "Not from the record". */
export const SourceRef = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("document"), quote: z.string() }),
  z.object({ kind: z.literal("fact"), factId: z.string() }),
  z.object({ kind: z.literal("check"), runRef: z.string() }),
  z.object({ kind: z.literal("case"), citation: z.string(), quote: z.string().nullable() }),
  z.object({ kind: z.literal("help") }),
  z.object({ kind: z.literal("none") }),
]);
export type SourceRef = z.infer<typeof SourceRef>;

export const Severity = z.enum(["high", "medium", "low"]);
export type Severity = z.infer<typeof Severity>;

export const Answer = z.object({
  bottomLine: z.string(),
  why: z.array(z.object({ point: z.string(), source: SourceRef })),
  missing: z.array(z.object({ flag: z.string(), severity: Severity, source: SourceRef })),
  nextStep: z.string(),
  notInRecord: z.boolean(),
});
export type Answer = z.infer<typeof Answer>;

export const Intent = z.enum(["cite_check", "document_question", "case_law_question", "app_question", "out_of_scope"]);
export type Intent = z.infer<typeof Intent>;

/** The most reasons and the most missing items an answer shows. */
export const MAX_ANSWER_ITEMS = 3;

const SEVERITY_ORDER: Readonly<Record<Severity, number>> = { high: 0, medium: 1, low: 2 };

function trimSource(s: SourceRef): SourceRef {
  switch (s.kind) {
    case "document":
      return { kind: "document", quote: s.quote.trim() };
    case "fact":
      return { kind: "fact", factId: s.factId.trim() };
    case "check":
      return { kind: "check", runRef: s.runRef.trim() };
    case "case":
      return { kind: "case", citation: s.citation.trim(), quote: s.quote === null ? null : s.quote.trim() };
    default:
      return s;
  }
}

/** Trims every text field, keeps three reasons, and keeps the three most serious missing items, high first. */
export function normalizeAnswer(a: Answer): Answer {
  const missing = a.missing
    .map((m, i) => ({ m, i }))
    .sort((x, y) => SEVERITY_ORDER[x.m.severity] - SEVERITY_ORDER[y.m.severity] || x.i - y.i)
    .slice(0, MAX_ANSWER_ITEMS)
    .map(({ m }) => ({ flag: m.flag.trim(), severity: m.severity, source: trimSource(m.source) }));
  return {
    bottomLine: a.bottomLine.trim(),
    why: a.why.slice(0, MAX_ANSWER_ITEMS).map((w) => ({ point: w.point.trim(), source: trimSource(w.source) })),
    missing,
    nextStep: a.nextStep.trim(),
    notInRecord: a.notInRecord,
  };
}

/**
 * Result of checking one quotation from the conversation's document. `exact_with_alterations`: the words match
 * once the quote's own brackets or ellipses are allowed for. Null when it couldn't be checked.
 */
export type QuoteResult = "exact" | "exact_with_alterations" | "mismatch" | "not_found";

/** A text field of an answer. `index` is null for `bottomLine` and `nextStep`. */
export type AnswerField = "bottomLine" | "why" | "missing" | "nextStep";

/** The kinds of fact on a matter's fact sheet, in the order the "Type" select lists them. */
export const FACT_KINDS = ["party", "court", "jurisdiction", "key_date", "position", "other"] as const;
export const FactKind = z.enum(FACT_KINDS);
export type FactKind = z.infer<typeof FactKind>;
/** The "Type" select's words for each kind. */
export const FACT_KIND_LABELS: Record<FactKind, string> = {
  party: "Party",
  court: "Court",
  jurisdiction: "Jurisdiction",
  key_date: "Key date",
  position: "Position",
  other: "Other",
};

/**
 * A fact Spector proposes from a document in a matter chat: stored nowhere until a person adds it.
 * `quote` is the document text it rests on (always found in a document of that turn).
 */
export const FactProposal = z.object({ kind: FactKind, label: z.string(), value: z.string(), quote: z.string() });
export type FactProposal = z.infer<typeof FactProposal>;

/** One line of the NDJSON stream a conversation turn sends to the browser. */
export type ChatEvent =
  | { type: "routed"; intent: Intent }
  | { type: "clarify"; question: string }
  | { type: "start_check" }
  | { type: "answer"; messageId: string; answer: Answer }
  | {
      type: "source";
      item: "why" | "missing";
      index: number;
      /** Set for a case source, always with a status (Unchecked when it couldn't be read). Null for a document quote. */
      citation: CitationView | null;
      quote: QuoteResult | null;
    }
  /**
   * A citation written in an answer's text that is not that item's own case source (in the bottom line, the
   * next step, a point or flag's wording, or a second citation inside a source's citation). Checked like a
   * source; `text` is the citation as found, so the reader can mark it where it appears.
   */
  | { type: "mention"; field: AnswerField; index: number | null; text: string; citation: CitationView }
  /**
   * The answer's citations couldn't be found (the citation finder failed), so citations written in its text
   * have no result. Shown once under the answer as TEXT_NOT_CHECKED_COPY. Case sources still get a `source`
   * event each, Unchecked.
   */
  | { type: "text_unchecked" }
  | { type: "final"; messageId: string }
  /** After `final`, in a matter chat only, when Spector has facts to propose: "Add to the fact sheet?". */
  | { type: "facts"; proposals: FactProposal[] }
  | { type: "error"; message: string };

export const NOT_IN_RECORD_COPY = "Not from the record";
export const OUT_OF_SCOPE_COPY =
  "Spector answers questions about your documents, your matters and case law. This one is outside that.";
export const ASK_JURISDICTION_COPY = "Which court or state is this for?";
export const TEXT_NOT_CHECKED_COPY = "Citations in this answer's text were not checked.";
export const ASK_DOCUMENT_COPY = "Which document? Add it with + or paste it.";
