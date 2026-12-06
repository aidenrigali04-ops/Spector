import { reduceRun, type Answer, type ChatEvent, type CitationView, type QuoteResult, type SourceRef } from "@spector/core";
import { runCiteCheck, type CiteCheckDeps } from "../citecheck/pipeline";
import type { FoundCitationRaw, VerifyClient } from "../citecheck/types";
import type { ConversationContext } from "./contracts";

type SourceEvent = Extract<ChatEvent, { type: "source" }>;
type Item = "why" | "missing";

export interface BriefSpan {
  item: Item;
  index: number;
  start: number;
  end: number;
}

/** The run id the in-process check of an answer uses. Its events are never stored. */
const ANSWER_RUN_ID = "answer-check";
const ANSWER_DOCUMENT_NAME = "Answer";

function items(a: Answer): { item: Item; index: number; text: string; source: SourceRef }[] {
  return [
    ...a.why.map((w, index) => ({ item: "why" as const, index, text: w.point, source: w.source })),
    ...a.missing.map((m, index) => ({ item: "missing" as const, index, text: m.flag, source: m.source })),
  ];
}

/**
 * Writes an answer's case sources as a brief the existing finder reads: one paragraph per case source,
 * `<point> "<quote>" <citation>.`, so the point is read as the proposition the case is cited for and the
 * quote as the text quoted from it (the same shape as the eval briefs). Other sources are left out.
 */
export function answerAsBrief(a: Answer): { text: string; spans: BriefSpan[] } {
  let text = "";
  const spans: BriefSpan[] = [];
  for (const { item, index, text: point, source } of items(a)) {
    if (source.kind !== "case") continue;
    const quote = source.quote?.trim() ? `"${source.quote.trim()}" ` : "";
    const sentence = `${point.trim()} ${quote}${source.citation.trim().replace(/\.+$/, "")}.`;
    if (text) text += "\n\n";
    const start = text.length;
    text += sentence;
    spans.push({ item, index, start, end: text.length });
  }
  return { text, spans };
}

const squash = (s: string) => s.replace(/\s+/g, " ").trim();

/**
 * One document quotation against the conversation's documents: "exact" (alterations included) as soon as
 * one document holds it, else "mismatch" when one holds something close, else "not_found". Null when the
 * verify service couldn't be asked: never reported as checked.
 */
async function checkQuote(quote: string, ctx: ConversationContext, verify: VerifyClient): Promise<QuoteResult | null> {
  if (ctx.documents.length === 0) return "not_found";
  const q = squash(quote);
  const docs = [...ctx.documents].sort((a, b) => Number(squash(b.text).includes(q)) - Number(squash(a.text).includes(q)));
  let best: QuoteResult = "not_found";
  try {
    for (const d of docs) {
      const r = await verify.matchQuote(quote, null, d.text);
      if (r.status === "exact" || r.status === "exact_with_alterations") return "exact";
      if (r.status === "mismatch") best = "mismatch";
    }
  } catch {
    return null;
  }
  return best;
}

/**
 * Runs every case and quotation in an answer through Verify, and emits one `source` event per case source
 * and per document quote, in answer order (why, then missing). Facts, checks, help and no source emit nothing.
 *
 * Cases: the answer is written as a brief (`answerAsBrief`) and checked in process by `runCiteCheck`, the same
 * pipeline as a cite check; its events are reduced with core's run view, and each case source gets the
 * citation found inside its span (null if the finder found none there). A case that fails keeps its row with
 * its failing status: nothing is removed here.
 */
export async function checkAnswer(
  a: Answer,
  ctx: ConversationContext,
  deps: CiteCheckDeps,
  emit: (e: SourceEvent) => void,
): Promise<void> {
  const brief = answerAsBrief(a);
  const views = new Map<string, CitationView | null>();

  if (brief.spans.length > 0) {
    const raws: FoundCitationRaw[] = [];
    const verify: VerifyClient = {
      extract: async (text) => {
        const found = await deps.verify.extract(text);
        raws.push(...found);
        return found;
      },
      documentText: (file, name) => deps.verify.documentText(file, name),
      matchQuote: (quote, pages, text) => deps.verify.matchQuote(quote, pages, text),
    };
    const events = await runCiteCheck(
      { runId: ANSWER_RUN_ID, documentName: ANSWER_DOCUMENT_NAME, text: brief.text },
      { ...deps, verify },
      [],
    );
    const byId = new Map(reduceRun(events).citations.map((c) => [c.id, c]));
    for (const s of brief.spans) {
      const inside = raws.filter((r) => r.span.start >= s.start && r.span.start < s.end);
      const raw = inside.find((r) => r.type === "case") ?? inside[0];
      views.set(`${s.item}:${s.index}`, (raw && byId.get(raw.id)) ?? null);
    }
  }

  for (const { item, index, source } of items(a)) {
    if (source.kind === "case") {
      emit({ type: "source", item, index, citation: views.get(`${item}:${index}`) ?? null, quote: null });
    } else if (source.kind === "document") {
      emit({ type: "source", item, index, citation: null, quote: await checkQuote(source.quote, ctx, deps.verify) });
    }
  }
}
