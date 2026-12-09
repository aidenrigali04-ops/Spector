import type { ChatEvent } from "@spector/core";
import { describe, expect, it } from "vitest";
import { fixtureCheckDeps } from "../../test/conversation-sources";
import { FIXED_ROLES } from "../profiles";
import { userText, type StructuredRequest, type TextRequest } from "../providers/types";
import { converse, type ConversationModel } from "./converse";
import { context } from "./test-support";

/**
 * The engine keeps nothing between turns: one model serving chat A and then chat B sends B's calls only what B's
 * context holds. (Which rows a chat's context reads is tested in packages/db/test/chat-isolation.test.ts.)
 */
const usage = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 };
const ANSWER = { bottomLine: "The term ends on 31 March 2027.", why: [], missing: [], nextStep: "", notInRecord: false };

function sharedModel(intentFor: (user: string) => string) {
  const seen: string[] = [];
  const record = (req: StructuredRequest<unknown> | TextRequest) => {
    const text = [...req.system.map((l) => l.text), userText(req.user)].join("\n");
    seen.push(text);
    return text;
  };
  const model: ConversationModel = {
    async generate(req) {
      const user = record(req as StructuredRequest<unknown>);
      if (req.binding === FIXED_ROLES.router) return { data: req.schema.parse({ intent: intentFor(user), missing: null }), usage, servedByFallback: false };
      if (req.context?.purpose === "suggest_next") return { data: req.schema.parse({ suggestions: [] }), usage, servedByFallback: false };
      if (req.binding === FIXED_ROLES.extractor) return { data: req.schema.parse({ facts: [] }), usage, servedByFallback: false };
      return { data: req.schema.parse(ANSWER), usage, servedByFallback: false };
    },
    async generateText(req) {
      record(req);
      req.onText?.("A general answer.");
      return { text: "A general answer.", usage, servedByFallback: false };
    },
  };
  return { model, seen };
}

const turn = (text: string, ctx: ReturnType<typeof context>) => ({ text, slash: null, mode: "quick" as const, ctx, messageId: "m" });

describe("chat A's document and history never reach chat B's prompts", () => {
  it("on the document path, then the general path, with the same model", async () => {
    const { model, seen } = sharedModel((user) => (user.includes("<document_name>") ? "document_question" : "general"));
    const chatA = context({
      documents: [{ name: "A-ONLY lease.pdf", text: "A-ONLY: the term ends on 31 March 2027." }],
      memories: ["Always cite New York cases first."],
      history: { summary: "A-ONLY summary.", turns: [{ role: "user", text: "A-ONLY earlier question." }, { role: "assistant", text: "A-ONLY earlier answer.", general: true }] },
    });
    const chatB = context({
      memories: ["Always cite New York cases first."],
      history: { summary: null, turns: [{ role: "user", text: "B earlier question." }] },
    });
    const events: ChatEvent[] = [];
    for await (const e of converse(turn("When does the lease end?", chatA), { model, check: fixtureCheckDeps() })) events.push(e);
    expect(seen.join("\n")).toContain("A-ONLY");
    const fromA = seen.length;
    for await (const e of converse(turn("Draft a thank-you note.", chatB), { model, check: fixtureCheckDeps() })) events.push(e);
    const fromB = seen.slice(fromA);
    expect(fromB.length).toBeGreaterThan(0);
    for (const prompt of fromB) {
      expect(prompt).not.toContain("A-ONLY");
    }
    expect(fromB.join("\n")).toContain("B earlier question.");
    expect(fromB.join("\n")).toContain("Always cite New York cases first.");
  });
});
