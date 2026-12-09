import type { ChatEvent } from "@spector/core";
import { describe, expect, it } from "vitest";
import { fixtureCheckDeps } from "../../test/conversation-sources";
import { FIXED_ROLES } from "../profiles";
import { BrainError, type StructuredRequest, type StructuredResult, type TextRequest, type TextResult } from "../providers/types";
import { converse, type ConversationModel } from "./converse";
import { context } from "./test-support";

/**
 * Time to first text and total for one simple question, on a stand-in model with production's shape scaled down
 * ten times (ai_work_log, 2026-12-08): the router 1.8 s, a general answer's first text at 2.2 s and its end at 5 s,
 * a composed answer's end at 10 s (its first text, when streamed, at 2.2 s). No paid call.
 */
const ROUTE_MS = 180;
const FIRST_TEXT_MS = 220;
const GENERAL_MS = 500;
const COMPOSE_MS = 1000;

const wait = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => {
      clearTimeout(t);
      reject(new BrainError("The answer was stopped.", "stopped"));
    });
  });

const ANSWER = {
  bottomLine: "Res judicata bars a party from suing again on a claim a court has already decided on the merits.",
  why: [],
  missing: [],
  nextStep: "",
  notInRecord: true,
};

function timedModel(intent: "general" | "case_law_question" | "out_of_scope") {
  const calls = { route: 0, text: 0, compose: 0, aborted: 0 };
  const model: ConversationModel = {
    async generate<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
      const usage = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 };
      if (req.binding === FIXED_ROLES.router) {
        calls.route += 1;
        await wait(ROUTE_MS, req.signal);
        return { data: req.schema.parse({ intent, missing: null }), usage, servedByFallback: false };
      }
      calls.compose += 1;
      const json = JSON.stringify(ANSWER);
      if (req.onText) {
        await wait(FIRST_TEXT_MS, req.signal);
        const step = Math.ceil(json.length / 10);
        for (let i = 0; i < json.length; i += step) {
          req.onText(json.slice(i, i + step));
          await wait((COMPOSE_MS - FIRST_TEXT_MS) / 10, req.signal);
        }
      } else await wait(COMPOSE_MS, req.signal);
      return { data: req.schema.parse(ANSWER), usage, servedByFallback: false };
    },
    async generateText(req: TextRequest): Promise<TextResult> {
      calls.text += 1;
      try {
        await wait(FIRST_TEXT_MS, req.signal);
        const words = ANSWER.bottomLine.split(/(?<= )/);
        for (const w of words) {
          req.onText?.(w);
          await wait((GENERAL_MS - FIRST_TEXT_MS) / words.length, req.signal);
        }
      } catch (err) {
        calls.aborted += 1;
        throw err;
      }
      return { text: ANSWER.bottomLine, usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 }, servedByFallback: false };
    },
  };
  return { model, calls };
}

async function timed(intent: "general" | "case_law_question" | "out_of_scope") {
  const { model, calls } = timedModel(intent);
  const start = performance.now();
  let first: number | null = null;
  const events: ChatEvent[] = [];
  for await (const e of converse({ text: "What does res judicata mean, in one sentence?", slash: null, mode: "quick", ctx: context(), messageId: "m" }, { model, check: fixtureCheckDeps() })) {
    if (first === null && (e.type === "text_delta" || e.type === "answer_draft" || e.type === "answer")) first = performance.now() - start;
    events.push(e);
  }
  return { first: Math.round(first ?? -1), total: Math.round(performance.now() - start), events, calls };
}

describe("a simple question's timing (stand-in model, 1/10 scale)", () => {
  // Before (2026-12-08, the router first and the composed answer whole): general first 426 ms, total 715 ms;
  // composed first 1190 ms (the whole answer at once), total 1197 ms.
  it("shows a general answer's first words at its own first text, not after the router's", async () => {
    const general = await timed("general");
    console.log(`TIMING general first=${general.first}ms total=${general.total}ms`);
    expect(general.first).toBeLessThan(ROUTE_MS + FIRST_TEXT_MS - 80);
    expect(general.calls).toMatchObject({ route: 1, text: 1, aborted: 0 });
  });

  it("shows a composed answer's bottom line as it is written, long before the answer is complete", async () => {
    const composed = await timed("case_law_question");
    console.log(`TIMING compose first=${composed.first}ms total=${composed.total}ms`);
    expect(composed.first).toBeLessThan(ROUTE_MS + COMPOSE_MS / 2);
    expect(composed.events.some((e) => e.type === "answer_draft")).toBe(true);
  });
});
