import { Passage, type Answer, type Intent, type SourceRef } from "@spector/core";
import type { ConversationContext } from "./contracts";
import { EvidenceLedger, quoteSpan } from "../ledger";
import { recordPassage } from "./records";

const squash = (s: string) => s.replace(/\s+/g, " ").trim();

const NONE: SourceRef = { kind: "none" };

/** The fewest words a document quote may have to ground a point. A shorter quote ("the") proves nothing. */
export const MIN_QUOTE_WORDS = 4;

/**
 * Holds an answer to what the conversation may use, in code, whatever the model wrote (and whatever a
 * document told it to write). A source becomes `{ kind: "none" }` ("Not from the record") and counts in
 * `outside` when it is:
 * - a document quote shorter than MIN_QUOTE_WORDS words, or in no context document (whitespace ignored);
 * - a fact id or run ref that is not in the context (a fact that is kept gets the version read, from the context);
 * - the help source on anything but a question about Spector (`opts.intent` other than "app_question");
 * - a case with no citation;
 * - a record quote shorter than MIN_QUOTE_WORDS words, or not in the ledger passage of the record excerpt it names.
 *   One that is found gets its span (file, page, offsets in the page's text) from code, whatever span the model wrote,
 *   with how the page was read and which reading of it the offsets are in (D, Slice 3).
 * Cases with a citation pass unchanged: the checks (C2) decide what they are.
 * `unchecked` counts the document quotes dropped while a document's text isn't held (a stored one after a
 * reload): those may be true but can't be checked, which the answer then says.
 */
export function enforceGrounding(
  a: Answer,
  ctx: ConversationContext,
  opts: { intent?: Intent } = {},
): { answer: Answer; outside: number; unchecked: number } {
  // A document whose text isn't here (a stored one after a reload) can't hold a quote: none is kept against it.
  const documents = ctx.documents.flatMap((d) => (d.text === null ? [] : [squash(d.text)]));
  const facts = new Map(ctx.facts.map((f) => [f.id, f]));
  const runRefs = new Set(ctx.checks.map((c) => c.runRef));
  const textless = ctx.documents.some((d) => d.text === null);
  let outside = 0;
  let unchecked = 0;

  // Each record excerpt is a ledger passage with its page span, named by the excerpt's ref.
  const ledger = new EvidenceLedger();
  const records = new Map(
    (ctx.records ?? []).flatMap((r) => {
      // An excerpt that can't be a passage (no text, a bad page or span) grounds nothing: its quotes are dropped.
      const passage = Passage.safeParse(recordPassage(r));
      return passage.success ? [[r.ref, { excerpt: r, passage: ledger.add(passage.data) }] as const] : [];
    }),
  );
  const wordsIn = (q: string) => (squash(q) ? squash(q).split(" ").length : 0);

  /** The source as kept (a record quote with its span set), or null when it isn't grounded. */
  const held = (s: SourceRef): SourceRef | null => {
    if (s.kind === "fact") {
      // The version the answer read comes from the context, never from the model.
      const fact = facts.get(s.factId);
      if (!fact) return null;
      return { kind: "fact", factId: s.factId, ...(fact.versionId ? { versionId: fact.versionId } : {}) };
    }
    if (s.kind !== "record") return grounded(s) ? s : null;
    const r = records.get(s.recordRef);
    if (!r || wordsIn(s.quote) < MIN_QUOTE_WORDS) return null;
    const found = quoteSpan(r.passage, s.quote);
    if (!found) return null;
    // How the page was read and which reading the offsets are in come from the excerpt, never from the model.
    const { excerpt } = r;
    return {
      kind: "record",
      recordRef: s.recordRef,
      quote: found.text,
      span: { ...found.span, fileName: excerpt.fileName, quality: excerpt.quality, ...(excerpt.typed ? { typed: true } : {}), ...(excerpt.printedPage ? { printedPage: excerpt.printedPage } : {}), ...(excerpt.revision ? { revision: excerpt.revision } : {}), ...(found.places > 1 ? { places: found.places } : {}) },
    };
  };

  const grounded = (s: Exclude<SourceRef, { kind: "record" }>): boolean => {
    switch (s.kind) {
      case "document": {
        const quote = squash(s.quote);
        const words = quote ? quote.split(" ").length : 0;
        return words >= MIN_QUOTE_WORDS && documents.some((d) => d.includes(quote));
      }
      case "fact":
        return facts.has(s.factId);
      case "check":
        return runRefs.has(s.runRef);
      case "case":
        return s.citation.trim().length > 0;
      case "help":
        return opts.intent === "app_question";
      case "none":
        return true;
    }
  };

  const hold = (s: SourceRef): SourceRef => {
    const kept = held(s);
    if (kept) return kept;
    outside += 1;
    if (s.kind === "document" && textless) unchecked += 1;
    return NONE;
  };

  const answer: Answer = {
    ...a,
    why: a.why.map((w) => ({ ...w, source: hold(w.source) })),
    missing: a.missing.map((m) => ({ ...m, source: hold(m.source) })),
  };
  return { answer, outside, unchecked };
}
