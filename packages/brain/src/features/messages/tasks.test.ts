import type { SaidMessage } from "@spector/core/messages";
import { describe, expect, it } from "vitest";
import { BrainError, userText, type StructuredModel, type StructuredRequest } from "../../providers/types";
import type { ConversationInput } from "./read";
import { messagesFixtureModel } from "./recorded";
import { findTasks, TASKS_MAX, type RawTasks } from "./tasks";

const said = (id: string, by: string, text: string): SaidMessage => ({ id, by, at: "Thu, Dec 3, 2:14 PM", text });
const INPUT: ConversationInput = {
  where: "#lease-renewal",
  reader: "Dana Whitfield",
  hasOlder: false,
  messages: [
    said("a", "Sam Ortiz", "Priya, can you check the notice dates by Thursday?"),
    said("b", "Priya Shah", "On it. I’ll send $13,900 back too."),
    said("c", "Dana Whitfield", "The reply brief is due January 22."),
  ],
};
type Raw = RawTasks["items"][number];
const item = (over: Partial<Raw>): Raw => ({ text: "Check the notice dates", passages: [1], owner: null, when: null, deadline: false, ...over });
function answering(...items: Raw[]): StructuredModel & { asked: StructuredRequest<unknown>[] } {
  const asked: StructuredRequest<unknown>[] = [];
  return {
    asked,
    async generate(req) {
      asked.push(req as StructuredRequest<unknown>);
      return { data: req.schema.parse({ items }), usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 }, servedByFallback: false };
    },
  };
}
const found = async (...items: Raw[]) => {
  const got = await findTasks(INPUT, answering(...items));
  if (got.status !== "found") throw new Error(got.status);
  return got;
};

it("gives the model the conversation, and has each item with the messages it rests on", async () => {
  const model = answering(item({ text: "Check the notice dates.", passages: [1, 2], owner: "Priya Shah", when: "by Thursday" }), item({ text: "File the reply brief", passages: [3], when: "January 22", deadline: true }));
  const got = await findTasks(INPUT, model);
  expect(got).toMatchObject({
    status: "found",
    dropped: 0,
    since: null,
    items: [
      { text: "Check the notice dates", from: [{ id: "a", by: "Sam Ortiz" }, { id: "b" }], owner: "Priya Shah", when: "by Thursday", deadline: false, unsure: [] },
      { text: "File the reply brief", from: [{ id: "c" }], owner: null, when: "January 22", deadline: true },
    ],
  });
  expect(userText(model.asked[0]!.user)).toContain('<conversation where="#lease-renewal" reader="Dana Whitfield">');
  expect(model.asked[0]!.context).toMatchObject({ purpose: "messages_tasks" });
});

describe("what isn't in an item's own messages", () => {
  it("is no owner, and no time", async () => {
    // Priya is in the conversation, and not in this item's message; "Friday" is nowhere.
    expect((await found(item({ passages: [3], owner: "Priya Shah", when: "by Friday" }))).items[0]).toMatchObject({ owner: null, when: null });
    // A part of a word isn't the word.
    expect((await found(item({ owner: "Pri", when: "Thurs" }))).items[0]).toMatchObject({ owner: null, when: null });
    expect((await found(item({ owner: "Priya", when: "BY  Thursday" }))).items[0]).toMatchObject({ owner: "Priya", when: "BY  Thursday" });
    expect((await found(item({ owner: " ", when: "" }))).items[0]).toMatchObject({ owner: null, when: null });
  });

  it("counts from the latest message that says when, however it's typed", async () => {
    const messages = [said("a", "Nora Field", "Priya, send it by Friday."), said("b", "Priya Shah", "Will do."), said("c", "Sam Ortiz", "Let’s say by  Friday instead, the week after.")];
    const got = await findTasks({ ...INPUT, messages }, answering(item({ passages: [1, 3], when: "by Friday" })));
    expect(got).toMatchObject({ items: [{ when: "by Friday", whenIn: "c", from: [{ id: "a" }, { id: "c" }] }] });
    expect((await found(item({ when: "by Friday" }))).items[0]).toMatchObject({ when: null, whenIn: null });
  });

  it("is marked when it's a figure, and drops the item when it's the message", async () => {
    const got = await found(item({ text: "Send $14,200 back", passages: [2] }), item({ passages: [] }), item({ passages: [9] }));
    expect(got.items).toHaveLength(1);
    expect(got.items[0]!.unsure).toEqual(["14,200"]);
    expect(got.dropped).toBe(2);
  });
});

it("says a thing once, and no more than there's room for", async () => {
  expect((await found(item({}), item({ text: "check the notice dates." }), item({ text: " " }))).items).toHaveLength(1);
  const many = (n: number) => found(...Array.from({ length: n }, (_, i) => item({ text: `Check date ${"abcdefghijklmnopq"[i]}` })));
  // The model is told to stop there too, so a full list may not be all of it.
  for (const n of [TASKS_MAX, TASKS_MAX + 3]) {
    const got = await many(n);
    expect(got.items).toHaveLength(TASKS_MAX);
    expect(got.full).toBe(true);
  }
  expect((await many(TASKS_MAX - 1)).full).toBeUndefined();
});

it("has nothing to do, is empty, refuses or fails, each told apart", async () => {
  expect(await found()).toEqual({ status: "found", items: [], dropped: 0, since: null });
  const silent = answering();
  expect(await findTasks({ ...INPUT, messages: [said("x", "Sam Ortiz", " ")] }, silent)).toEqual({ status: "empty" });
  expect(silent.asked).toEqual([]);
  const failing = (code: "refusal" | "provider"): StructuredModel => ({ generate: () => Promise.reject(new BrainError("No.", code)) });
  expect(await findTasks(INPUT, failing("refusal"))).toEqual({ status: "refused" });
  await expect(findTasks(INPUT, failing("provider"))).rejects.toThrow("No.");
});

it("has a recording for the seeded firm, and nothing to do anywhere else", async () => {
  const seeded = { ...INPUT, messages: [said("s", "Sam Reyes", "I'm fine on 2.3. @Priya Nair, can you take 5.1?"), said("p", "Priya Nair", "On it. Redlines by Thursday.")] };
  expect(await findTasks(seeded, messagesFixtureModel())).toMatchObject({ dropped: 1, items: [{ text: "Redline section 5.1", owner: "Priya", when: "by Thursday", from: [{ id: "s" }, { id: "p" }] }] });
  expect(await findTasks(INPUT, messagesFixtureModel())).toMatchObject({ status: "found", items: [] });
});
