import type { Answer } from "@spector/core";
import { describe, expect, it } from "vitest";
import { composeAnswer } from "./compose";
import { chatModelFromEnv, FixtureChatModel, loadFixtureReplies, normalizeQuestion, type FixtureReply } from "./fixture";
import { routeMessage } from "./route";
import { context } from "./test-support";

const ANSWER: Answer = {
  bottomLine: "The lease ends on 31 March 2027.",
  why: [{ point: "Clause 2 sets the term.", source: { kind: "document", quote: "The term ends on 31 March 2027." } }],
  missing: [],
  nextStep: "Diary the notice date.",
  notInRecord: false,
};

const REPLIES: FixtureReply[] = [
  { key: "when does the lease end?", route: { intent: "document_question", missing: null }, answer: ANSWER },
];

describe("chatModelFromEnv", () => {
  it("refuses fixture mode in production", () => {
    expect(() =>
      chatModelFromEnv({ SPECTOR_FIXTURE_MODE: "true", NODE_ENV: "production", SPECTOR_ENV: "production" }),
    ).toThrow();
  });

  it("is off (null) with nothing set", () => {
    expect(chatModelFromEnv({})).toBeNull();
  });

  it("is the fixture model in fixture mode, even when live is also set", () => {
    expect(chatModelFromEnv({ SPECTOR_FIXTURE_MODE: "true", SPECTOR_CHAT_LIVE: "true" })).toBeInstanceOf(FixtureChatModel);
  });

  it("is the real router only for SPECTOR_CHAT_LIVE=true exactly", () => {
    // The model router for structured calls, with free text (general answers) beside it; nothing is called here.
    const live = chatModelFromEnv({ SPECTOR_CHAT_LIVE: "true" });
    expect(live).not.toBeInstanceOf(FixtureChatModel);
    expect(typeof live?.generate).toBe("function");
    expect(typeof live?.generateText).toBe("function");
    expect(chatModelFromEnv({ SPECTOR_CHAT_LIVE: "yes" })).toBeNull();
  });
});

describe("FixtureChatModel", () => {
  it("routes and answers a recorded question, whatever its case and spacing", async () => {
    const model = new FixtureChatModel(REPLIES);
    const ctx = context({ documents: [{ name: "lease.pdf", text: "The term ends on 31 March 2027." }] });
    expect(await routeMessage("  When does the LEASE   end? ", ctx, model)).toEqual({ intent: "document_question", missing: null });
    expect(await composeAnswer("When does the lease end?", ctx, "quick", model)).toEqual(ANSWER);
    expect(model.calls).toBe(2);
  });

  it("calls an unknown question out of scope", async () => {
    const model = new FixtureChatModel(REPLIES);
    expect((await routeMessage("Write me a poem", context(), model)).intent).toBe("out_of_scope");
  });

  it("normalizes a question to lower case with single spaces", () => {
    expect(normalizeQuestion("  When does the\nLEASE   end? ")).toBe("when does the lease end?");
  });

  it("loads the committed replies, each keyed by its normalized question", () => {
    const replies = loadFixtureReplies();
    expect(replies.length).toBeGreaterThan(0);
    for (const r of replies) expect(normalizeQuestion(r.key)).toBe(r.key);
    expect(new Set(replies.map((r) => r.key)).size).toBe(replies.length);
  });
});
