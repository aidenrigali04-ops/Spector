import {
  ASK_DOCUMENT_COPY,
  ASK_JURISDICTION_COPY,
  normalizeAnswer,
  OUT_OF_SCOPE_COPY,
  type Answer,
  type ChatEvent,
  type RunMode,
} from "@spector/core";
import type { CiteCheckDeps } from "../citecheck/pipeline";
import { publicErrorMessage, type StructuredModel } from "../providers/types";
import { checkAnswer } from "./check-answer";
import { composeAnswer } from "./compose";
import type { ConversationContext } from "./contracts";
import { enforceGrounding } from "./grounding";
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
}

type SourceEvent = Extract<ChatEvent, { type: "source" }>;

const outOfScopeAnswer = (): Answer => ({
  bottomLine: OUT_OF_SCOPE_COPY,
  why: [],
  missing: [],
  nextStep: "",
  notInRecord: false,
});

/** Yields the `source` events `checkAnswer` emits as they arrive, then rethrows anything it threw. */
async function* streamChecks(answer: Answer, ctx: ConversationContext, deps: CiteCheckDeps): AsyncGenerator<SourceEvent> {
  const queue: SourceEvent[] = [];
  let wake: (() => void) | null = null;
  let done = false;
  let failure: { error: unknown } | null = null;
  const signal = () => {
    wake?.();
    wake = null;
  };
  void checkAnswer(answer, ctx, deps, (e) => {
    queue.push(e);
    signal();
  }).then(
    () => {
      done = true;
      signal();
    },
    (error: unknown) => {
      failure = { error };
      done = true;
      signal();
    },
  );
  for (;;) {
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

/**
 * One conversation turn, as the events the browser receives.
 *
 * - `/cite-check` → `start_check` (no model call). `/remember` → `final` only (Task C6 stores the memory).
 * - Otherwise `routed`, then:
 *   - something missing → `clarify` with the fixed copy, `final`;
 *   - a cite-check request → `start_check`;
 *   - out of scope → `answer` with the fixed copy (no composer call), `final`;
 *   - else compose, `enforceGrounding`, `normalizeAnswer`, `answer`, one `source` per case and document
 *     quote as Verify finishes it, `final`.
 * Any failure yields `error` with `publicErrorMessage` (never a model name or a raw provider message) and ends
 * the turn. `start_check` also ends it: the caller starts a cite check.
 */
export async function* converse(input: TurnInput, deps: ConverseDeps): AsyncGenerator<ChatEvent> {
  const { text, slash, mode, ctx, messageId } = input;
  try {
    if (slash === "cite-check") {
      yield { type: "start_check" };
      return;
    }
    if (slash === "remember") {
      yield { type: "final", messageId };
      return;
    }

    const route = await routeMessage(text, ctx, deps.model);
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

    const composed = await composeAnswer(text, ctx, mode, deps.model);
    const answer = normalizeAnswer(enforceGrounding(composed, ctx, { intent: route.intent }).answer);
    yield { type: "answer", messageId, answer };
    yield* streamChecks(answer, ctx, deps.check);
    yield { type: "final", messageId };
  } catch (err) {
    yield { type: "error", message: publicErrorMessage(err) };
  }
}
