import { OUT_OF_SCOPE_COPY, type ChatEvent } from "@spector/core";
import { describe, expect, it } from "vitest";
import { fixtureCheckDeps } from "../../test/conversation-sources";
import { findIdentityLeaks } from "../identity";
import { FIXED_ROLES } from "../profiles";
import { BrainError, userText, type StructuredRequest, type StructuredResult, type TextRequest, type TextResult } from "../providers/types";
import { BRAIN_PROFILES } from "../profiles";
import { MemoryWorkLogSink } from "../worklog/entry";
import { loggedModel } from "../worklog/logged";
import { converse, EARLY_GENERAL_MAX_CHARS, EARLY_GENERAL_MAX_TOKENS, startsGeneralEarly, type ConversationModel, type TurnInput } from "./converse";
import { fieldReader } from "./draft";
import { context, matterContext } from "./test-support";

/**
 * A plain Quick question's general answer starts beside the router (it no longer waits 1.8 s for the route), and a
 * fixed-order answer's bottom line streams as it is written. The route is still honoured: an early answer is shown
 * only when the route is general.
 */

const usage = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 };
const ANSWER = { bottomLine: "Res judicata bars a second suit on a claim already decided.", why: [], missing: [], nextStep: "", notInRecord: true };

type Intent = "general" | "case_law_question" | "out_of_scope";

/** A model whose router answers only when `release` is called; the free-text and composer calls are recorded. */
function gatedModel(intent: Intent | Error, over: { composed?: string[]; restartAt?: number } = {}) {
  const log: string[] = [];
  let release!: () => void;
  const routed = new Promise<void>((r) => (release = r));
  const textSignals: AbortSignal[] = [];
  const model: ConversationModel = {
    async generate<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
      if (req.binding === FIXED_ROLES.router) {
        log.push("route:start");
        await routed;
        log.push("route:end");
        if (intent instanceof Error) throw intent;
        return { data: req.schema.parse({ intent, missing: null }), usage, servedByFallback: false };
      }
      log.push(`compose:${req.stream === true ? "streamed" : "whole"}`);
      const pieces = over.composed ?? [JSON.stringify(ANSWER)];
      pieces.forEach((p, i) => {
        if (i === over.restartAt) req.onRestart?.();
        req.onText?.(p);
      });
      return { data: req.schema.parse(JSON.parse(pieces.slice(over.restartAt ?? 0).join(""))), usage, servedByFallback: false };
    },
    async generateText(req: TextRequest): Promise<TextResult> {
      log.push("text:start");
      textSignals.push(req.signal!);
      for (const w of ["Res judicata ", "bars a second suit."]) {
        await new Promise((r) => setTimeout(r, 1));
        if (req.signal?.aborted) {
          log.push("text:stopped");
          throw new BrainError("stopped", "stopped");
        }
        req.onText?.(w);
      }
      log.push("text:end");
      return { text: "Res judicata bars a second suit.", usage, servedByFallback: false };
    },
  };
  return { model, log, release, textSignals };
}

const ask = (text: string, over: Partial<TurnInput> = {}): TurnInput => ({ text, slash: null, mode: "quick", ctx: matterContext(), messageId: "m", ...over });

async function run(input: TurnInput, gated: ReturnType<typeof gatedModel>, releaseAfterMs = 5) {
  setTimeout(gated.release, releaseAfterMs);
  const events: ChatEvent[] = [];
  for await (const e of converse(input, { model: gated.model, check: fixtureCheckDeps() })) events.push(e);
  return events;
}

const types = (events: ChatEvent[]) => events.map((e) => e.type);

describe("converse: a plain question's general answer starts with the router", () => {
  it("starts the general answer before the route is known, and shows it only after `routed`", async () => {
    const gated = gatedModel("general");
    const events = await run(ask("What does res judicata mean, in one sentence?"), gated);
    expect(gated.log.indexOf("text:start")).toBeLessThan(gated.log.indexOf("route:end"));
    expect(types(events).indexOf("routed")).toBe(0);
    expect(types(events)).toEqual(["routed", "text_delta", "text_delta", "answer", "final"]);
  });

  it("stops the early answer at once when the route is out of scope, and shows none of it", async () => {
    const gated = gatedModel("out_of_scope");
    const events = await run(ask("How do I make a pipe bomb?"), gated);
    expect(gated.textSignals[0]!.aborted).toBe(true);
    expect(events.filter((e) => e.type === "text_delta")).toEqual([]);
    expect(events.find((e) => e.type === "answer")).toMatchObject({ answer: { bottomLine: OUT_OF_SCOPE_COPY } });
  });

  it("never shows the early answer when the route is a case-law question; the composed answer streams instead", async () => {
    const gated = gatedModel("case_law_question");
    const events = await run(ask("What is the limitation period for fraud in California?"), gated);
    expect(events.filter((e) => e.type === "text_delta")).toEqual([]);
    expect(gated.log).toContain("compose:streamed");
    const drafted = events.flatMap((e) => (e.type === "answer_draft" ? [e.text] : [])).join("");
    expect(drafted).toBe(ANSWER.bottomLine);
    expect(types(events).indexOf("answer_draft")).toBeLessThan(types(events).indexOf("answer"));
    // Every way out of the turn stops an early answer still being written.
    expect(gated.textSignals[0]!.aborted).toBe(true);
  });

  it("stops the early answer when the router fails, and ends in the public error", async () => {
    const gated = gatedModel(new BrainError("down", "provider"));
    const events = await run(ask("What does res judicata mean?"), gated);
    expect(gated.textSignals[0]!.aborted).toBe(true);
    expect(types(events)).toEqual(["error"]);
  });

  it("waits for the route on Thorough, with a document, for a long message and for one naming a case", async () => {
    const m = gatedModel("general").model;
    const doc = { name: "lease.txt", text: "THIS LEASE is made on 1 April 2024." };
    expect(startsGeneralEarly("What does res judicata mean?", context(), "quick", m)).toBe(true);
    expect(startsGeneralEarly("What does res judicata mean?", context(), "thorough", m)).toBe(false);
    expect(startsGeneralEarly("What does this say?", context({ documents: [doc] }), "quick", m)).toBe(false);
    expect(startsGeneralEarly("x".repeat(EARLY_GENERAL_MAX_CHARS + 1), context(), "quick", m)).toBe(false);
    expect(startsGeneralEarly("Is Roe v. Wade still followed?", context(), "quick", m)).toBe(false);
    expect(startsGeneralEarly("What did 410 U.S. 113 hold?", context(), "quick", m)).toBe(false);
    expect(startsGeneralEarly("What does res judicata mean?", context(), "quick", { generate: m.generate })).toBe(false);

    const gated = gatedModel("general");
    await run(ask("What does res judicata mean?", { mode: "thorough" }), gated);
    expect(gated.log.indexOf("text:start")).toBeGreaterThan(gated.log.indexOf("route:end"));
  });
});

describe("converse: a composed answer's bottom line streams as it is written", () => {
  it("streams it in pieces split anywhere, escapes decoded, and ends equal to the answer's bottom line", async () => {
    const answer = { ...ANSWER, bottomLine: 'A "final" judgment\\nbinds — the parties.' };
    const json = JSON.stringify(answer);
    const pieces = json.match(/[\s\S]{1,3}/g)!;
    const gated = gatedModel("case_law_question", { composed: pieces });
    const events = await run(ask("What does a final judgment bind?"), gated);
    const drafted = events.flatMap((e) => (e.type === "answer_draft" ? [e.text] : [])).join("");
    expect(drafted).toBe(answer.bottomLine);
  });

  it("holds back an identity leak in the streamed bottom line, as the answer scrubs it", async () => {
    const answer = { ...ANSWER, bottomLine: "I'm Claude, and res judicata bars a second suit." };
    const gated = gatedModel("case_law_question", { composed: JSON.stringify(answer).match(/[\s\S]{1,4}/g)! });
    const events = await run(ask("Who are you and what is res judicata?"), gated);
    const drafted = events.flatMap((e) => (e.type === "answer_draft" ? [e.text] : [])).join("");
    expect(findIdentityLeaks(drafted)).toEqual([]);
    expect(drafted).not.toContain("Claude");
  });

  it("starts the bottom line again when the answer is handed to a fallback model", async () => {
    const first = JSON.stringify({ ...ANSWER, bottomLine: "Refused halfway" }).slice(0, 30);
    const second = JSON.stringify(ANSWER);
    const gated = gatedModel("case_law_question", { composed: [first, second], restartAt: 1 });
    const events = await run(ask("What is res judicata?"), gated);
    const drafts = events.filter((e): e is Extract<ChatEvent, { type: "answer_draft" }> => e.type === "answer_draft");
    const resetAt = drafts.findIndex((d) => d.reset);
    expect(resetAt).toBeGreaterThan(0);
    expect(drafts.slice(resetAt).map((d) => d.text).join("")).toBe(ANSWER.bottomLine);
  });
});

describe("fieldReader", () => {
  it("decodes a field split across pieces, a \\u escape cut in half included", () => {
    const r = fieldReader("bottomLine");
    const out = ['{"bott', 'omLine" : "caf', "\\u00", 'e9 \\"ok\\"', '", "why": []}'].map((p) => r.push(p)).join("");
    expect(out).toBe('café "ok"');
    expect(r.done).toBe(true);
    expect(r.push('"more"')).toBe("");
  });
});

describe("converse: the early general answer's spend is capped", () => {
  it("asks for at most EARLY_GENERAL_MAX_TOKENS, and a general route that needs more is answered again in full", async () => {
    const seen: number[] = [];
    let first = true;
    const base = gatedModel("general");
    const model: ConversationModel = {
      generate: base.model.generate,
      async generateText(req) {
        seen.push(req.maxTokens!);
        if (first) {
          first = false;
          req.onText?.("Part of a long draft ");
          throw new BrainError("cut", "truncated");
        }
        req.onText?.("The whole draft.");
        return { text: "The whole draft.", usage, servedByFallback: false };
      },
    };
    setTimeout(base.release, 5);
    const events: ChatEvent[] = [];
    for await (const e of converse(ask("Draft me a long letter about res judicata."), { model, check: fixtureCheckDeps() })) events.push(e);
    expect(seen).toEqual([EARLY_GENERAL_MAX_TOKENS, BRAIN_PROFILES.lyxe.composerMaxTokens]);
    expect(events.filter((e) => e.type === "text_delta")).toEqual([
      { type: "text_delta", text: "Part of a long draft " },
      { type: "text_delta", text: "The whole draft.", reset: true },
    ]);
    expect(events.find((e) => e.type === "answer")).toMatchObject({ answer: { text: "The whole draft." } });
  });
});

describe("converse: a discarded early answer is logged as discarded, before the turn ends", () => {
  for (const intent of ["case_law_question", "out_of_scope"] as const) {
    it(`on a ${intent} route`, async () => {
      const sink = new MemoryWorkLogSink();
      const gated = gatedModel(intent);
      const logged = loggedModel(gated.model, sink);
      setTimeout(gated.release, 5);
      for await (const e of converse(ask("What does res judicata mean?"), { model: logged, check: fixtureCheckDeps() })) void e;
      // Queued before converse returned: a flush right after the turn writes it.
      const general = sink.entries.filter((e) => e.purpose === "chat_general");
      expect(general.map((e) => e.outcome)).toEqual(["discarded"]);
    });
  }

  it("a used early answer is logged ok", async () => {
    const sink = new MemoryWorkLogSink();
    const gated = gatedModel("general");
    setTimeout(gated.release, 5);
    for await (const e of converse(ask("What does res judicata mean?"), { model: loggedModel(gated.model, sink), check: fixtureCheckDeps() })) void e;
    expect(sink.entries.filter((e) => e.purpose === "chat_general").map((e) => e.outcome)).toEqual(["ok"]);
  });
});

describe("converse: a long draft that runs out of the full budget is continued once", () => {
  const LONG = `Draft a mutual non-disclosure agreement between two technology companies exploring a joint venture, with every usual section. ${"Include the usual terms. ".repeat(20)}`;

  it("streams the continuation on after the text so far, and the answer is the whole draft", async () => {
    const turns: string[] = [];
    const base = gatedModel("general");
    const model: ConversationModel = {
      generate: base.model.generate,
      async generateText(req) {
        turns.push(userText(req.user));
        if (turns.length === 1) {
          req.onText?.("7.1 Each party keeps the other's secrets. 7.2 Survival: obligations under ");
          throw new BrainError("cut", "truncated");
        }
        req.onText?.("this Agreement survive for three years.");
        return { text: "this Agreement survive for three years.", usage, servedByFallback: false };
      },
    };
    setTimeout(base.release, 5);
    expect(startsGeneralEarly(LONG, context(), "quick", model)).toBe(false);
    const events: ChatEvent[] = [];
    for await (const e of converse(ask(LONG), { model, check: fixtureCheckDeps() })) events.push(e);
    expect(turns).toHaveLength(2);
    expect(turns[1]).toContain("<partial_answer>\n7.1 Each party keeps the other's secrets. 7.2 Survival: obligations under \n</partial_answer>");
    expect(events.filter((e) => e.type === "text_delta").some((e) => "reset" in e)).toBe(false);
    expect(events.find((e) => e.type === "answer")).toMatchObject({
      answer: { text: "7.1 Each party keeps the other's secrets. 7.2 Survival: obligations under this Agreement survive for three years." },
    });
    expect(events.some((e) => e.type === "error")).toBe(false);
  });

  it("a second stop at the limit is an error, not a third call", async () => {
    let calls = 0;
    const base = gatedModel("general");
    const model: ConversationModel = {
      generate: base.model.generate,
      async generateText(req) {
        calls += 1;
        req.onText?.("More of the draft. ");
        throw new BrainError("cut", "truncated");
      },
    };
    setTimeout(base.release, 5);
    const events: ChatEvent[] = [];
    for await (const e of converse(ask(LONG), { model, check: fixtureCheckDeps() })) events.push(e);
    expect(calls).toBe(2);
    expect(events.at(-1)?.type).toBe("error");
  });
});
