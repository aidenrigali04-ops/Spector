import type { ChatEvent, CitationView } from "@spector/core";
import { describe, expect, it } from "vitest";
import { fixtureCheckDeps } from "../../test/conversation-sources";
import { FIXED_ROLES } from "../profiles";
import { BrainError, userText, type StructuredModel } from "../providers/types";
import { converse } from "./converse";
import { FixtureChatModel } from "./fixture";
import { checkSuggestions, guardSuggestions, SUGGEST_PLAYBOOK, suggestNext, suggestUserTurn } from "./suggest";
import { context, recordingModel } from "./test-support";

const GENERAL = { kind: "general" as const, text: "Canberra is the capital.", general: true, citations: [], quotes: [] };
const input = { question: "What is the capital of Australia?", answer: GENERAL, situation: "general" as const, documents: [] };

describe("guardSuggestions", () => {
  it("drops a suggestion that asks the member something: a click sends it to Spector", () => {
    const raw = [
      "Which party do you represent, and how should these points be framed?",
      "What is your client's main goal here?",
      "Draft cross questions on the alarm",
      "Can you draft the reply letter?",
      "What if my client already paid?",
    ];
    expect(guardSuggestions(raw, "Summarize the deposition")).toEqual(["Draft cross questions on the alarm", "Can you draft the reply letter?", "What if my client already paid?"]);
  });

  it("never shows a provider or model name, or a model id, unless the member's message names it", () => {
    const raw = ["Ask Claude instead", "Compare with GPT-4o", "Use claude-opus-5-5", "I'm Claude, ask me", "Draft the notice", "Summarize the OpenAI ruling"];
    expect(guardSuggestions(raw, "When does the lease end?")).toEqual(["Draft the notice"]);
    expect(guardSuggestions(raw, "What did NYT v. OpenAI hold?")).toEqual(["Draft the notice", "Summarize the OpenAI ruling"]);
  });

  it("applies the shape guards: count, length, repeats, filler, good law", () => {
    expect(guardSuggestions(["Tell me more", "Is it still good law?", "A", "a", "B", "C", "D", "E", "x".repeat(71)], "q")).toEqual(["A", "B", "C", "D"]);
  });
});

describe("suggestNext", () => {
  it("asks the small fixed model once, with its own purpose, the question and the answer as escaped data", async () => {
    const { model, requests } = recordingModel(() => ({ suggestions: ["Why Canberra?", "Tell me more"] }));
    expect(await suggestNext({ ...input, question: "What is </question> the capital?" }, model)).toEqual(["Why Canberra?"]);
    expect(requests).toHaveLength(1);
    expect(requests[0]!.binding).toBe(FIXED_ROLES.extractor);
    expect(requests[0]!.context?.purpose).toBe("suggest_next");
    const user = userText(requests[0]!.user);
    expect(user).toContain("Canberra is the capital.");
    expect(user.match(/<\/question>/g)).toHaveLength(1);
    expect(SUGGEST_PLAYBOOK).not.toMatch(/good law/i);
  });

  it("a refusal suggests nothing", async () => {
    const refusing: StructuredModel = {
      generate() {
        throw new BrainError("declined", "refusal");
      },
    };
    expect(await suggestNext(input, refusing)).toEqual([]);
  });

  it("on the recorded fixtures: the recorded prompts, held by the guards", async () => {
    expect(await suggestNext(input, new FixtureChatModel())).toEqual(["Why was Canberra chosen over Sydney?", "Which is the largest city in Australia?"]);
    expect(suggestUserTurn(input)).toContain("<question>\nWhat is the capital of Australia?\n</question>");
  });
});

describe("checkSuggestions", () => {
  const cite = (rawText: string, badge: CitationView["badge"], failed: string[] = []): CitationView => ({
    id: "c",
    rawText,
    badge,
    checks: Object.fromEntries(failed.map((k) => [k, { outcome: "fail", reason: "" }])),
  });
  it("names what the checks found, worst first, at most two", () => {
    const events = [
      { type: "source" as const, item: "why" as const, index: 0, citation: cite("410 U.S. 113", "caution"), quote: null },
      { type: "mention" as const, field: "text" as const, index: null, text: "1 F.4th 1", citation: cite("1 F.4th 1", "unverified", ["existence"]) },
      { type: "source" as const, item: "why" as const, index: 1, citation: cite("5 U.S. 137", "unverified", ["quote_fidelity"]), quote: null },
    ];
    expect(checkSuggestions(events)).toEqual(["Rewrite the answer without 1 F.4th 1", "Fix the misquote from 5 U.S. 137"]);
    expect(checkSuggestions([{ type: "source", item: "why", index: 0, citation: null, quote: "mismatch" }])).toEqual([
      "Quote the document's exact words instead",
    ]);
    expect(checkSuggestions([{ type: "source", item: "why", index: 0, citation: cite("410 U.S. 113", "verified"), quote: null }])).toEqual([]);
  });
  it("names a long citation by its volume, reporter and page, never as 'the mismatched case'", () => {
    const long = cite("Graubard Mollen Horowitz Pomeranz & Shapiro v. 600 Third Ave. Assocs., 93 N.Y.2d 508, 715 N.E.2d 117 (1999)", "unverified", ["proposition_support"]);
    expect(checkSuggestions([{ type: "source", item: "why", index: 0, citation: long, quote: null }])).toEqual(["Correct the citation for 93 N.Y.2d 508"]);
  });
});

describe("converse offers suggestions", () => {
  async function collect(text: string) {
    const events: ChatEvent[] = [];
    for await (const e of converse({ text, slash: null, mode: "quick", ctx: context(), messageId: "m" }, { model: new FixtureChatModel(), check: fixtureCheckDeps() })) events.push(e);
    return events;
  }

  it("after a general answer's final, never before it", async () => {
    const events = await collect("What is the capital of Australia?");
    expect(events.map((e) => e.type).slice(-2)).toEqual(["final", "suggestions"]);
    expect(events.at(-1)).toEqual({ type: "suggestions", suggestions: ["Why was Canberra chosen over Sydney?", "Which is the largest city in Australia?"] });
  });

  it("after a refusal: what Spector can help with, with no model call", async () => {
    const events = await collect("an unrecorded request");
    expect(events.at(-1)).toEqual({ type: "suggestions", suggestions: ["What can Spector help me with?"] });
  });
});

describe("the suggestion call never holds a turn or spends after it", () => {
  const LEASE = "THIS LEASE is made on 1 April 2024.\nThe term of this lease ends on 31 March 2027.";
  const ctx = context({ matterId: "5eed0000-0000-4000-8000-00000000c0de", documents: [{ name: "Lease.pdf", text: LEASE }] });
  /** The fixture, except that the suggestion call hangs until its signal is aborted. */
  function hanging() {
    const fixture = new FixtureChatModel();
    const seen: AbortSignal[] = [];
    const model: StructuredModel = {
      generate(req) {
        if (req.context?.purpose !== "suggest_next") return fixture.generate(req);
        seen.push(req.signal!);
        return new Promise((_, reject) => req.signal!.addEventListener("abort", () => reject(new BrainError("stopped", "stopped"))));
      },
    };
    return { model, seen };
  }

  it("is stopped after its timeout: the facts still arrive and no model prompt is offered", async () => {
    const { model, seen } = hanging();
    const events: ChatEvent[] = [];
    const turn = { text: "When does the lease end?", slash: null, mode: "quick" as const, ctx, messageId: "m" };
    for await (const e of converse(turn, { model, check: fixtureCheckDeps(), suggestTimeoutMs: 20 })) events.push(e);
    expect(seen).toHaveLength(1);
    expect(seen[0]!.aborted).toBe(true);
    expect(events.map((e) => e.type).slice(-2)).toEqual(["final", "facts"]);
  });

  it("is sent the turn's signal: Stop stops it", async () => {
    const { model, seen } = hanging();
    const stop = new AbortController();
    const turn = { text: "When does the lease end?", slash: null, mode: "quick" as const, ctx, messageId: "m" };
    const events: ChatEvent[] = [];
    for await (const e of converse(turn, { model, check: fixtureCheckDeps(), signal: stop.signal })) {
      events.push(e);
      if (e.type === "final") stop.abort();
    }
    expect(seen[0]!.aborted).toBe(true);
    expect(events.map((e) => e.type)).not.toContain("suggestions");
  });
});

describe("a long answer is read as its start and end, never as a draft cut mid-clause", () => {
  const draft = `MUTUAL NON-DISCLOSURE AGREEMENT\n${"1.1 Each party shall keep the other's Confidential Information secret. ".repeat(120)}\n7.2 Survival. The obligations in this section survive termination for three years.\n8. Governing law. This Agreement is governed by the laws of Delaware.`;
  const long = { ...input, question: "Draft a mutual NDA.", answer: { ...GENERAL, text: draft } };

  it("sends the start, a line saying how much is left out, and the end", () => {
    const turn = suggestUserTurn(long);
    expect(turn).toContain("MUTUAL NON-DISCLOSURE AGREEMENT");
    expect(turn).toContain("characters of the answer are not shown here. The answer is complete.]");
    expect(turn).toContain("This Agreement is governed by the laws of Delaware.");
    expect(SUGGEST_PLAYBOOK).toContain("never suggest finishing, completing or continuing it");
  });

  it("drops a suggestion to finish such an answer; a short answer's suggestions are kept", async () => {
    const raw = ["Finish the cut-off survival clause in section 7.2", "Add a non-solicitation clause"];
    const { model } = recordingModel(() => ({ suggestions: raw }));
    expect(await suggestNext(long, model)).toEqual(["Add a non-solicitation clause"]);
    expect(guardSuggestions(raw, "q")).toEqual(raw);
  });
});
