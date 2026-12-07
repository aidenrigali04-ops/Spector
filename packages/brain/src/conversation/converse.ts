import {
  ASK_DOCUMENT_COPY,
  ASK_JURISDICTION_COPY,
  normalizeAnswer,
  OUT_OF_SCOPE_COPY,
  type Answer,
  type ChatEvent,
  type FactProposal,
  type RunMode,
} from "@spector/core";
import type { CiteCheckDeps } from "../citecheck/pipeline";
import { publicErrorMessage, type StructuredModel } from "../providers/types";
import { checkAnswer, type CheckEvent } from "./check-answer";
import { composeAnswer } from "./compose";
import type { ConversationContext } from "./contracts";
import { enforceGrounding } from "./grounding";
import { proposeFacts } from "./propose-facts";
import { routeMessage } from "./route";

export interface TurnInput {
  text: string;
  slash: "cite-check" | "remember" | null;
  mode: RunMode;
  ctx: ConversationContext;
  messageId: string;
}

export interface ConverseDeps {
  /** The conversation's model: `chatModelFromEnv`. */
  model: StructuredModel;
  /** The cite check's dependencies, for checking the answer's cases and quotations. */
  check: CiteCheckDeps;
  /** Aborted when the reader goes away (the request's signal): the answer's checks stop. */
  signal?: AbortSignal;
}

const outOfScopeAnswer = (): Answer => ({
  bottomLine: OUT_OF_SCOPE_COPY,
  why: [],
  missing: [],
  nextStep: "",
  notInRecord: false,
});

/**
 * Yields the events `checkAnswer` emits as they arrive, then rethrows anything it threw. Stops (without an
 * error) as soon as `signal` is aborted; `checkAnswer` then stops checking too.
 */
async function* streamChecks(
  answer: Answer,
  ctx: ConversationContext,
  deps: CiteCheckDeps,
  signal: AbortSignal,
): AsyncGenerator<CheckEvent> {
  const queue: CheckEvent[] = [];
  let wake: (() => void) | null = null;
  let done = false;
  let failure: { error: unknown } | null = null;
  const signalWake = () => {
    wake?.();
    wake = null;
  };
  signal.addEventListener("abort", signalWake, { once: true });
  void checkAnswer(
    answer,
    ctx,
    deps,
    (e) => {
      queue.push(e);
      signalWake();
    },
    signal,
  ).then(
    () => {
      done = true;
      signalWake();
    },
    (error: unknown) => {
      failure = { error };
      done = true;
      signalWake();
    },
  );
  for (;;) {
    if (signal.aborted) return;
    const next = queue.shift();
    if (next) {
      yield next;
      continue;
    }
    if (done) break;
    await new Promise<void>((resolve) => (wake = resolve));
  }
  if (failure) throw (failure as { error: unknown }).error;
}

/** `model` with `signal` added to every request (joined with a request's own signal, if it has one). */
function withSignal(model: StructuredModel, signal: AbortSignal): StructuredModel {
  return {
    generate: (req) => model.generate({ ...req, signal: req.signal ? AbortSignal.any([signal, req.signal]) : signal }),
  };
}

const sameFact = (label: string, value: string) => `${label.trim().toLowerCase()}\u0000${value.trim().toLowerCase()}`;

/** The fact finder's proposals, less any the fact sheet already has (the same label and value, any case). */
async function newFacts(text: string, ctx: ConversationContext, model: StructuredModel): Promise<FactProposal[]> {
  const known = new Set(ctx.facts.map((f) => sameFact(f.label, f.value)));
  return (await proposeFacts(text, ctx.documents, model)).filter((p) => !known.has(sameFact(p.label, p.value)));
}

/**
 * One conversation turn, as the events the browser receives.
 *
 * - `/cite-check` → `start_check` (no model call). `/remember` → `final` only (Task C6 stores the memory).
 * - Otherwise `routed`, then:
 *   - something missing → `clarify` with the fixed copy, `final`;
 *   - a cite-check request → `start_check`;
 *   - out of scope → `answer` with the fixed copy (no composer call), `final`;
 *   - else compose, `enforceGrounding`, `normalizeAnswer`, `answer`, one `source` per case and document
 *     quote as Verify finishes it, one `mention` per other citation in the answer's text, `final`; then, in a
 *     matter chat with a document, `facts` with up to three proposals not already on the fact sheet (none: no
 *     event). The proposals are stored nowhere; a fact finder failure after `final` is dropped, not an error.
 * Any failure yields `error` with `publicErrorMessage` (never a model name or a raw provider message) and ends
 * the turn. `start_check` also ends it: the caller starts a cite check. When `deps.signal` is aborted, or the
 * reader stops reading (the generator is returned), the checks stop and nothing more is yielded.
 */
export async function* converse(input: TurnInput, deps: ConverseDeps): AsyncGenerator<ChatEvent> {
  const { text, slash, mode, ctx, messageId } = input;
  const stop = new AbortController();
  const signal = deps.signal ? AbortSignal.any([deps.signal, stop.signal]) : stop.signal;
  // The router, the composer and the fact finder are sent the turn's signal: a reader who leaves stops paying.
  const model = withSignal(deps.model, signal);
  try {
    if (slash === "cite-check") {
      yield { type: "start_check" };
      return;
    }
    if (slash === "remember") {
      yield { type: "final", messageId };
      return;
    }

    const route = await routeMessage(text, ctx, model);
    yield { type: "routed", intent: route.intent };

    if (route.missing) {
      yield { type: "clarify", question: route.missing === "jurisdiction" ? ASK_JURISDICTION_COPY : ASK_DOCUMENT_COPY };
      yield { type: "final", messageId };
      return;
    }
    if (route.intent === "cite_check") {
      yield { type: "start_check" };
      return;
    }
    if (route.intent === "out_of_scope") {
      yield { type: "answer", messageId, answer: outOfScopeAnswer() };
      yield { type: "final", messageId };
      return;
    }

    const composed = await composeAnswer(text, ctx, mode, model);
    const answer = normalizeAnswer(enforceGrounding(composed, ctx, { intent: route.intent }).answer);
    yield { type: "answer", messageId, answer };
    yield* streamChecks(answer, ctx, deps.check, signal);
    if (signal.aborted) return;
    yield { type: "final", messageId };

    if (!ctx.matterId || ctx.documents.length === 0) return;
    const proposals = await newFacts(text, ctx, model).catch(() => []);
    if (signal.aborted || proposals.length === 0) return;
    yield { type: "facts", proposals };
  } catch (err) {
    if (signal.aborted) return;
    yield { type: "error", message: publicErrorMessage(err) };
  } finally {
    stop.abort();
  }
}
