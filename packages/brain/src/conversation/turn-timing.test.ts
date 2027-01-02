import type { ChatEvent } from "@spector/core";
import { describe, expect, it, vi } from "vitest";
import { fixtureCheckDeps } from "../../test/conversation-sources";
import { FIXED_ROLES } from "../profiles";
import { BrainError, type StructuredRequest, type StructuredResult, type TextRequest, type TextResult } from "../providers/types";
import { converse, type ConversationModel } from "./converse";
import { context, matterContext } from "./test-support";

/**
 * Time to first text and total for one simple question, on a stand-in model with production's shape scaled down
 * ten times (ai_work_log, 2026-12-08): the router 1.8 s, a general answer's first text at 2.2 s and its end at 5 s,
 * a composed answer's end at 10 s (its first text, when streamed, at 2.2 s). No paid call.
 */
const ROUTE_MS = 180;
const FIRST_TEXT_MS = 220;
const GENERAL_MS = 500;
const COMPOSE_MS = 1000;
/** The small call that writes a legal question's case searches. */
const SEARCH_MS = 150;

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
      if (req.context?.purpose === "research_search") {
        await wait(SEARCH_MS, req.signal);
        return { data: req.schema.parse({ queries: [], state: "" }), usage, servedByFallback: false };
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

/** Runs one turn on fake timers, so the times are the stand-in's virtual ones, whatever the machine's load. */
async function timed(intent: "general" | "case_law_question" | "out_of_scope") {
  const { model, calls } = timedModel(intent);
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  try {
    const start = Date.now();
    let first: number | null = null;
    const events: ChatEvent[] = [];
    let done = false;
    const turn = (async () => {
      for await (const e of converse({ text: "What does res judicata mean, in one sentence?", slash: null, mode: "quick", ctx: matterContext(), messageId: "m" }, { model, check: fixtureCheckDeps() })) {
        if (first === null && (e.type === "text_delta" || e.type === "answer_draft" || e.type === "answer")) first = Date.now() - start;
        events.push(e);
      }
      done = true;
    })();
    while (!done) await vi.advanceTimersToNextTimerAsync();
    await turn;
    return { first: first ?? -1, total: Date.now() - start, events, calls };
  } finally {
    vi.useRealTimers();
  }
}

describe("a simple question's timing (stand-in model, 1/10 scale)", () => {
  // Before (2026-12-08: the router first, the composed answer whole), measured on main with real timers: general
  // first 426 ms, total 715 ms; composed first 1190 ms (the whole answer at once), total 1197 ms. In this virtual time
  // that is general 400 / 666 ms and composed 1180 / 1180 ms. After: general 220 / 486 ms, composed 400 / 1180 ms.
  it("shows a general answer's first words at its own first text, not after the router's", async () => {
    const general = await timed("general");
    console.log(`TIMING general first=${general.first}ms total=${general.total}ms`);
    expect(general.first).toBe(FIRST_TEXT_MS);
    expect(general.calls).toMatchObject({ route: 1, text: 1, aborted: 0 });
  });

  it("shows a composed answer's bottom line as it is written, long before the answer is complete", async () => {
    const composed = await timed("case_law_question");
    console.log(`TIMING compose first=${composed.first}ms total=${composed.total}ms`);
    // A legal question's case searches are written before its answer (2027-01-01): authority first, then the words.
    expect(composed.first).toBe(ROUTE_MS + SEARCH_MS + FIRST_TEXT_MS);
    expect(composed.events.some((e) => e.type === "answer_draft")).toBe(true);
  });
});
