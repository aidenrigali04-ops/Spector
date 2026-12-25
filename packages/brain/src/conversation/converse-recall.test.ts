import { ASK_DOCUMENT_COPY, recallAmbiguousCopy, recallNoneCopy, type ChatEvent, type RecallRequest, type RecallResult, type RecallSource } from "@spector/core";
import { describe, expect, it } from "vitest";
import { fixtureCheckDeps } from "../../test/conversation-sources";
import type { TextRequest } from "../providers/types";
import type { ConversationContext } from "./contracts";
import { converse, startsGeneralEarly, type TurnInput } from "./converse";
import { FixtureChatModel, type FixtureReply } from "./fixture";
import { context } from "./test-support";

/** The recall step in a turn: found work is read and named, a tie or a miss is asked about, never "Which document?". */

const OWNER = "Prepare an agreement for @ the landlord agreement from last chat";
const LANDLORD: RecallSource = {
  conversationId: "c-lease",
  messageId: "m-lease",
  title: "Landlord agreement",
  matterName: null,
  at: "2026-12-08T15:00:00.000000Z",
};
const RENEWAL: RecallSource = { ...LANDLORD, conversationId: "c-renewal", messageId: "m-renewal", title: "Lease renewal notes", at: "2026-12-05T10:00:00.000000Z" };
const DRAFT = "LANDLORD AGREEMENT. The Landlord lets the premises at 12 Harbor Road to the Tenant.";

const reply = (key: string, over: Partial<FixtureReply> = {}): FixtureReply => ({
  key: key.toLowerCase(),
  route: { intent: "general", missing: null },
  answer: null,
  text: "AGREEMENT. Based on your earlier landlord agreement...",
  ...over,
});

function model(...replies: FixtureReply[]) {
  const m = new FixtureChatModel(replies);
  const texts: TextRequest[] = [];
  const generateText = m.generateText.bind(m);
  m.generateText = (req) => (texts.push(req), generateText(req));
  return { m, texts };
}

function turn(text: string, over: Partial<TurnInput> = {}, ctx: ConversationContext = context()): TurnInput {
  return { text, slash: null, mode: "quick", ctx, messageId: "m-1", ...over };
}

async function run(input: TurnInput, m: FixtureChatModel, result: RecallResult) {
  const asked: RecallRequest[] = [];
  const events: ChatEvent[] = [];
  const recall = async (req: RecallRequest) => (asked.push(req), result);
  for await (const e of converse(input, { model: m, check: fixtureCheckDeps(), recall })) events.push(e);
  return { events, asked };
}

const types = (events: ChatEvent[]) => [...new Set(events.map((e) => e.type))];

describe("converse: recall", () => {
  it("found: routed, recalled, the answer streamed, answer, final; the general turn reads the recalled text", async () => {
    const { m, texts } = model(reply(OWNER));
    const { events, asked } = await run(turn(OWNER), m, { kind: "found", source: LANDLORD, text: DRAFT });
    expect(types(events.filter((e) => e.type !== "suggestions"))).toEqual(["routed", "recalled", "text_delta", "answer", "final"]);
    expect(events[1]).toEqual({ type: "recalled", source: LANDLORD });
    expect(asked).toEqual([{ scope: "other_chats", about: expect.stringMatching(/landlord agreement/), last: true, picked: [] }]);
    expect(texts).toHaveLength(1);
    expect(texts[0]!.user).toContain('<recalled from="Landlord agreement" note="from is the chat\'s title, shortened" date="2026-12-08" matter="">');
    expect(texts[0]!.user).toContain(DRAFT);
  });

  it("ambiguous: routed, clarify, final, suggestions with both chats, and no answer call", async () => {
    const { m, texts } = model(reply(OWNER));
    const { events } = await run(turn(OWNER), m, { kind: "ambiguous", options: [LANDLORD, RENEWAL] });
    expect(events.map((e) => e.type)).toEqual(["routed", "clarify", "final", "suggestions"]);
    expect(events[1]).toEqual({ type: "clarify", question: recallAmbiguousCopy(LANDLORD, RENEWAL) });
    expect(recallAmbiguousCopy(LANDLORD, RENEWAL)).toBe("Which one: Landlord agreement (Dec 8) or Lease renewal notes (Dec 5)?");
    const suggestions = (events[3] as Extract<ChatEvent, { type: "suggestions" }>).suggestions;
    expect(suggestions).toHaveLength(2);
    expect(suggestions[0]).toContain("Landlord agreement");
    expect(suggestions[1]).toContain("Lease renewal notes");
    expect(texts).toEqual([]);
    expect(m.calls).toBe(1);
  });

  it('none: routed, clarify with what was looked for, final; never "Which document?"', async () => {
    const text = "Use the landlord agreement from the other chat";
    const { m, texts } = model(reply(text, { route: { intent: "document_question", missing: "document", recall: { scope: "other_chats", about: "landlord agreement", last: false } } }));
    const { events } = await run(turn(text), m, { kind: "none" });
    expect(events.map((e) => e.type)).toEqual(["routed", "clarify", "final"]);
    expect(events[1]).toEqual({ type: "clarify", question: recallNoneCopy("landlord agreement") });
    expect(JSON.stringify(events)).not.toContain(ASK_DOCUMENT_COPY);
    expect(texts).toEqual([]);
  });

  it("none in this chat with earlier answers in the history: answered from the history, no clarify", async () => {
    const text = "Use the indemnity clause you wrote earlier";
    const ctx = context({ history: { summary: null, turns: [{ role: "user", text: "Draft an indemnity clause" }, { role: "assistant", text: "INDEMNITY.", general: true }] } });
    const { m, texts } = model(reply(text));
    const { events, asked } = await run(turn(text, {}, ctx), m, { kind: "none" });
    expect(asked[0]).toMatchObject({ scope: "this_chat" });
    expect(events.some((e) => e.type === "clarify")).toBe(false);
    expect(events.some((e) => e.type === "answer")).toBe(true);
    expect(texts[0]!.user).not.toContain("<recalled");
  });

  it("a picked id skips detection and is passed as given", async () => {
    const text = "Draft a cover letter for it";
    const { m } = model(reply(text));
    const { events, asked } = await run(turn(text, { recallPick: ["c-lease"] }), m, { kind: "found", source: LANDLORD, text: DRAFT });
    expect(asked).toEqual([{ scope: "other_chats", about: "", last: false, picked: ["c-lease"] }]);
    expect(events.some((e) => e.type === "recalled")).toBe(true);
  });

  it("no recall step without deps.recall, or for a message that refers to nothing earlier", async () => {
    const { m } = model(reply("Draft a lease"));
    const { asked } = await run(turn("Draft a lease"), m, { kind: "none" });
    expect(asked).toEqual([]);
  });

  it("no early general answer is started for a message that refers back, or with a pick", () => {
    const m = new FixtureChatModel();
    expect(startsGeneralEarly("Draft a lease", context(), "quick", m)).toBe(true);
    expect(startsGeneralEarly(OWNER, context(), "quick", m)).toBe(false);
    expect(startsGeneralEarly("Draft a cover letter for it", context(), "quick", m, ["c-lease"])).toBe(false);
  });

  it("a router that finds a reference code missed stops the early answer, which never read the recalled text", async () => {
    const text = "Draft a cover letter for the lease";
    const { m, texts } = model(reply(text, { route: { intent: "general", missing: null, recall: { scope: "other_chats", about: "lease", last: false } } }));
    const { events } = await run(turn(text), m, { kind: "found", source: LANDLORD, text: DRAFT });
    const shown = texts.filter((t) => !t.context?.heldFor);
    expect(shown).toHaveLength(1);
    expect(shown[0]!.user).toContain("<recalled");
    expect(events.some((e) => e.type === "recalled")).toBe(true);
  });
});
