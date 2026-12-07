import {
  ASK_DOCUMENT_COPY,
  ASK_JURISDICTION_COPY,
  citationStatusWord,
  OUT_OF_SCOPE_COPY,
  type ChatEvent,
} from "@spector/core";
import { describe, expect, it } from "vitest";
import { fixtureCheckDeps } from "../../test/conversation-sources";
import { FIXED_ROLES } from "../profiles";
import { BrainError, type StructuredModel } from "../providers/types";
import type { ConversationContext } from "./contracts";
import { converse, type TurnInput } from "./converse";
import { FixtureChatModel } from "./fixture";
import { context } from "./test-support";

const LEASE = "THIS LEASE is made on 1 April 2024.\nThe term of this lease ends on 31 March 2027.";
const TRUST_QUESTION = "Is a grantor who keeps control of a short-term trust taxed on its income?";

function turn(text: string, over: Partial<TurnInput> = {}, ctx: ConversationContext = context()): TurnInput {
  return { text, slash: null, mode: "quick", ctx, messageId: "m-1", ...over };
}

async function collect(input: TurnInput, model: StructuredModel = new FixtureChatModel()) {
  const events: ChatEvent[] = [];
  for await (const e of converse(input, { model, check: fixtureCheckDeps() })) events.push(e);
  return events;
}

const of = <K extends ChatEvent["type"]>(events: ChatEvent[], type: K) =>
  events.filter((e): e is Extract<ChatEvent, { type: K }> => e.type === type);

describe("converse", () => {
  it("streams routed, answer, one source per checked item, then final", async () => {
    const events = await collect(turn(TRUST_QUESTION));
    expect(events.map((e) => e.type)).toEqual(["routed", "answer", "source", "source", "final"]);
    expect(events[0]).toEqual({ type: "routed", intent: "case_law_question" });
    expect(events.at(-1)).toEqual({ type: "final", messageId: "m-1" });
  });

  it("keeps a case that fails Verify in the answer, shown as Not found, never Verified", async () => {
    const events = await collect(turn(TRUST_QUESTION));
    const answer = of(events, "answer")[0]!.answer;
    expect(answer.why[1]!.source).toMatchObject({ kind: "case", citation: "Smith v. Jones, 999 U.S. 999 (2031)" });
    const [real, fake] = of(events, "source");
    expect(citationStatusWord(real!.citation!)).toBe("Verified");
    expect(citationStatusWord(fake!.citation!)).toBe("Not found");
  });

  it("answers out of scope with the fixed copy and no composer call", async () => {
    const model = new FixtureChatModel();
    const events = await collect(turn("Write me a poem about autumn"), model);
    expect(model.calls).toBe(1);
    expect(events.map((e) => e.type)).toEqual(["routed", "answer", "final"]);
    expect(of(events, "answer")[0]!.answer.bottomLine).toBe(OUT_OF_SCOPE_COPY);
  });

  it("turns a composer refusal into the public message, with no model or provider name", async () => {
    const fixture = new FixtureChatModel();
    const model: StructuredModel = {
      generate(req) {
        if (req.binding === FIXED_ROLES.router) return fixture.generate(req);
        throw new BrainError("Model declined the request", "refusal");
      },
    };
    const events = await collect(turn(TRUST_QUESTION), model);
    expect(events.map((e) => e.type)).toEqual(["routed", "error"]);
    expect(of(events, "error")[0]!.message).toBe("Spector couldn't complete this request. Try rephrasing it.");
    expect(JSON.stringify(events)).not.toMatch(/claude|anthropic|gemini|google|opus|sonnet|haiku|fyse|anton|lyxe|sylis|declined/i);
  });

  it("asks for a jurisdiction, or a document, when one is missing", async () => {
    const j = await collect(turn("How long do I have to sue for fraud?"));
    expect(j).toEqual([
      { type: "routed", intent: "case_law_question" },
      { type: "clarify", question: ASK_JURISDICTION_COPY },
      { type: "final", messageId: "m-1" },
    ]);
    const d = await collect(turn("What does the indemnity clause require?"));
    expect(of(d, "clarify")[0]!.question).toBe(ASK_DOCUMENT_COPY);
  });

  it("starts a check for /cite-check without asking any model, and for a cite-check request after routing", async () => {
    const model = new FixtureChatModel();
    expect(await collect(turn("anything", { slash: "cite-check" }), model)).toEqual([{ type: "start_check" }]);
    expect(model.calls).toBe(0);
    expect(await collect(turn("Check the citations in this brief"))).toEqual([
      { type: "routed", intent: "cite_check" },
      { type: "start_check" },
    ]);
  });

  it("checks a document quote that is in the document", async () => {
    const ctx = context({ documents: [{ name: "lease.pdf", text: LEASE }] });
    const events = await collect(turn("When does the lease end?", {}, ctx));
    expect(of(events, "source")).toEqual([{ type: "source", item: "why", index: 0, citation: null, quote: "exact" }]);
  });

  it("grounds the answer before it is shown: a quote the document lacks is Not from the record", async () => {
    const ctx = context({ documents: [{ name: "other.pdf", text: "This lease runs month to month." }] });
    const events = await collect(turn("When does the lease end?", {}, ctx));
    expect(of(events, "answer")[0]!.answer.why[0]!.source).toEqual({ kind: "none" });
    expect(of(events, "source")).toEqual([]);
  });

  it("stops checking when the caller aborts", async () => {
    const check = fixtureCheckDeps();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const extract = check.verify.extract.bind(check.verify);
    check.verify.extract = async (text) => {
      await gate;
      return extract(text);
    };
    const controller = new AbortController();
    const events: ChatEvent[] = [];
    for await (const e of converse(turn(TRUST_QUESTION), { model: new FixtureChatModel(), check, signal: controller.signal })) {
      events.push(e);
      if (e.type === "answer") {
        setTimeout(() => {
          controller.abort();
          release();
        }, 0);
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(events.map((e) => e.type)).toEqual(["routed", "answer"]);
    expect((check.model as unknown as { calls: number }).calls).toBe(0);
  });

  it("stops checking when the reader stops reading (the generator is returned)", async () => {
    const LEASE_TWO = "The term of this lease ends on 31 March 2027. Rent is $4,000 a month, payable in advance.";
    const model = new FixtureChatModel([
      {
        key: "what are the terms?",
        route: { intent: "document_question", missing: null },
        answer: {
          bottomLine: "b",
          why: [
            { point: "Trust rule.", source: { kind: "case", citation: "Smith v. Jones, 999 U.S. 999 (2031)", quote: null } },
            { point: "Term.", source: { kind: "document", quote: "The term of this lease ends on 31 March 2027." } },
            { point: "Rent.", source: { kind: "document", quote: "Rent is $4,000 a month, payable in advance." } },
          ],
          missing: [],
          nextStep: "n",
          notInRecord: false,
        },
      },
    ]);
    const check = fixtureCheckDeps();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const match = check.verify.matchQuote.bind(check.verify);
    let quoteCalls = 0;
    check.verify.matchQuote = async (quote, pages, text) => {
      quoteCalls += 1;
      await gate;
      return match(quote, pages, text);
    };
    const ctx = context({ documents: [{ name: "lease.pdf", text: LEASE_TWO }] });
    for await (const e of converse(turn("What are the terms?", {}, ctx), { model, check })) {
      if (e.type === "source") break;
    }
    release();
    await new Promise((resolve) => setTimeout(resolve, 20));
    // The first quote was already being checked; the second is never asked.
    expect(quoteCalls).toBe(1);
  });

  it("keeps the help source for a question about Spector", async () => {
    const events = await collect(turn("What can Spector check?"));
    expect(of(events, "answer")[0]!.answer.why[0]!.source).toEqual({ kind: "help" });
  });
});

describe("a reader who leaves stops paying", () => {
  it("the router, the composer and the fact finder are each sent the request's abort signal", async () => {
    const fixture = new FixtureChatModel();
    const seen: { user: string; live: boolean }[] = [];
    const model: StructuredModel = {
      generate: (req) => {
        seen.push({ user: req.user, live: req.signal !== undefined && !req.signal.aborted });
        return fixture.generate(req);
      },
    };
    const ctx = context({ matterId: "00000000-0000-4000-8000-000000000001", documents: [{ name: "lease.txt", text: LEASE }] });
    for await (const _ of converse(turn("When does the lease end?", {}, ctx), { model, check: fixtureCheckDeps(), signal: new AbortController().signal })) {
      // drain
    }
    // The router, the composer, then the fact finder (a matter chat with a document).
    expect(seen).toHaveLength(3);
    expect(seen[2]!.user).toMatch(/Propose the facts\.$/);
    expect(seen.every((s) => s.live)).toBe(true);
  });

  it("leaving while the composer is writing ends that call, and nothing more is asked", async () => {
    const fixture = new FixtureChatModel();
    const reader = new AbortController();
    let calls = 0;
    const model: StructuredModel = {
      generate: (req) => {
        calls += 1;
        if (calls === 1) return fixture.generate(req);
        // The composer: answers only when its signal is aborted (a provider call cut off by the reader leaving).
        setTimeout(() => reader.abort(), 10);
        return new Promise((_, fail) => req.signal?.addEventListener("abort", () => fail(new BrainError("aborted", "provider"))));
      },
    };
    const events: ChatEvent[] = [];
    for await (const e of converse(turn(TRUST_QUESTION), { model, check: fixtureCheckDeps(), signal: reader.signal })) events.push(e);
    expect(events.map((e) => e.type)).toEqual(["routed"]);
    expect(calls).toBe(2);
  });
});
