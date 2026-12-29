import { CONVERSATION_READ_MAX, type SaidMessage } from "@spector/core/messages";
import { describe, expect, it } from "vitest";
import { BrainError, userText, type StructuredModel, type StructuredRequest } from "../../providers/types";
import { CATCH_UP_MAX_POINTS, catchUp, type CatchUpInput, type NewIn, type RawCatchUp } from "./catch-up";
import { messagesFixtureModel } from "./recorded";

const said = (id: string, by: string, text: string, more: Partial<SaidMessage> = {}): SaidMessage => ({ id, by, at: "Thu, Dec 3, 2:14 PM", text, ...more });
const LEASE: NewIn = {
  id: "lease",
  where: "#lease-renewal",
  of: 2,
  messages: [said("a", "Sam Ortiz", "Can you check the notice dates, Priya?"), said("b", "Dana Whitfield", "The landlord agreed to $13,900.")],
};
const COURT: NewIn = { id: "court", where: "#hearing", of: 40, messages: [said("c", "Sam Ortiz", "The hearing moved to March 3."), said("d", "Dana Whitfield", "Thanks!")] };
const INPUT: CatchUpInput = { reader: "Priya Shah", places: [LEASE, COURT] };

function answering(conversations: Partial<RawCatchUp["conversations"][number]>[]): StructuredModel & { asked: StructuredRequest<unknown>[] } {
  const asked: StructuredRequest<unknown>[] = [];
  return {
    asked,
    async generate(req) {
      asked.push(req as StructuredRequest<unknown>);
      const data = { conversations: conversations.map((c) => ({ conversation: 1, asked: [], decided: [], changed: [], ...c })) };
      return { data: req.schema.parse(data), usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 }, servedByFallback: false };
    },
  };
}
const point = (text: string, ...passages: number[]) => ({ text, passages });

describe("what the model is given", () => {
  it("is each conversation in a block of its own, its messages numbered on from the one before", async () => {
    const model = answering([]);
    await catchUp(INPUT, model);
    const user = userText(model.asked[0]!.user);
    expect(user).toContain('<conversation conversation="1" where="#lease-renewal" reader="Priya Shah">\n<m n="1" by="Sam Ortiz"');
    expect(user).toContain('<conversation conversation="2" where="#hearing" reader="Priya Shah">\n<m n="3" by="Sam Ortiz"');
    expect(model.asked[0]!.context).toMatchObject({ purpose: "messages_catch_up" });
  });

  it("is the latest that fits of a long one, and how much was read is told", async () => {
    const long = Array.from({ length: 30 }, (_, i) => said(`l${i}`, "Sam Ortiz", `${i} ${"x".repeat(CONVERSATION_READ_MAX / 20)}`));
    const got = await catchUp({ ...INPUT, places: [{ id: "long", where: "#long", of: 45, messages: long }, COURT] }, answering([]));
    expect(got!.places[0]).toMatchObject({ id: "long", of: 45 });
    expect(got!.places[0]!.read).toBeGreaterThan(10);
    expect(got!.places[0]!.read).toBeLessThan(20);
    expect(got!.places[1]).toMatchObject({ id: "court", read: 2, of: 40 });
  });

  it("has what the reader said there since, which isn't counted as new", async () => {
    const model = answering([]);
    const messages = [...LEASE.messages, said("mine", "Priya Shah", "Sent.", { threadId: LEASE.messages[0]!.id })];
    const got = await catchUp({ ...INPUT, places: [{ ...LEASE, of: 2, messages, own: ["mine"] }] }, model);
    expect(userText(model.asked[0]!.user)).toContain('by="Priya Shah" at="Thu, Dec 3, 2:14 PM" thread="1">Sent.</m>');
    expect(got!.places[0]).toMatchObject({ read: 2, of: 2 });
  });

  it("leaves a conversation out whole when there's no room for any of it, and says so", async () => {
    const huge = said("h", "Sam Ortiz", "x".repeat(CONVERSATION_READ_MAX + 1));
    expect(await catchUp({ ...INPUT, places: [{ id: "huge", where: "#huge", of: 1, messages: [huge] }, LEASE] }, answering([]))).toMatchObject({ cut: 1, places: [{ id: "lease" }] });
  });

  it("is nothing when nobody said anything, and there is no call", async () => {
    const model = answering([]);
    expect(await catchUp({ ...INPUT, places: [{ ...LEASE, messages: [said("a", "Sam Ortiz", " ")] }] }, model)).toEqual({ places: [], cut: 0 });
    expect(model.asked).toEqual([]);
  });
});

describe("what is kept of the answer", () => {
  it("is each point under what it is, linked to the messages of its own conversation", async () => {
    const got = await catchUp(
      INPUT,
      answering([
        { conversation: 2, changed: [point("The hearing is now March 3.", 3)] },
        { conversation: 1, asked: [point("Sam asks you to check the notice dates.", 1)], decided: [point("The rent is $13,900.", 2)] },
      ]),
    );
    expect(got!.places.map((p) => [p.where, p.points.map((x) => [x.part, x.text, x.from.map((m) => m.id), x.unsure])])).toEqual([
      ["#lease-renewal", [["asked", "Sam asks you to check the notice dates.", ["a"], []], ["decided", "The rent is $13,900.", ["b"], []]]],
      ["#hearing", [["changed", "The hearing is now March 3.", ["c"], []]]],
    ]);
  });

  it("drops a point that rests on another conversation's message, or on none, and counts it", async () => {
    const got = await catchUp(INPUT, answering([{ conversation: 1, decided: [point("The hearing is March 3.", 3), point("The rent is $13,900.", 2)], changed: [point("Nothing to show for it.")] }]));
    expect(got!.places[0]).toMatchObject({ dropped: 2, points: [{ text: "The rent is $13,900." }] });
    expect(got!.places[1]).toMatchObject({ dropped: 0, points: [] });
  });

  it("marks a figure that isn't in the messages it names", async () => {
    const got = await catchUp(INPUT, answering([{ conversation: 1, decided: [point("The rent is $14,200.", 2)] }]));
    expect(got!.places[0]!.points[0]!.unsure).toEqual(["14,200"]);
  });

  it("says when a part has as many points as it holds", async () => {
    const many = (n: number) => Array.from({ length: n }, (_, i) => point(`The rent is $13,900 ${"abcdefghijklmnopq"[i]}.`, 2));
    const full = async (n: number) => (await catchUp(INPUT, answering([{ conversation: 1, decided: many(n), changed: many(1) }])))!.places.map((p) => p.full);
    expect(await full(CATCH_UP_MAX_POINTS)).toEqual([true, ...INPUT.places.slice(1).map(() => undefined)]);
    expect(await full(CATCH_UP_MAX_POINTS - 1)).toEqual(INPUT.places.map(() => undefined));
  });

  it("ignores a conversation that wasn't given", async () => {
    expect((await catchUp(INPUT, answering([{ conversation: 7, changed: [point("Elsewhere.", 1)] }])))!.places.flatMap((p) => p.points)).toEqual([]);
  });

  it("is null when it was refused, and any other failure is the caller's", async () => {
    const failing = (code: "refusal" | "provider"): StructuredModel => ({ generate: () => Promise.reject(new BrainError("No.", code)) });
    expect(await catchUp(INPUT, failing("refusal"))).toBeNull();
    await expect(catchUp(INPUT, failing("provider"))).rejects.toThrow("No.");
  });
});

it("answers on a local copy from its recording, or with the last thing said where there's none", async () => {
  const dispute: NewIn = { id: "x", where: "#dispute", of: 2, messages: [said("s", "Sam Ortiz", "I'm fine on 2.3. @Priya, can you take 5.1?"), said("p", "Priya Shah", "On it. Redlines by Thursday.")] };
  const got = await catchUp({ reader: "Dana Okafor", places: [COURT, dispute] }, messagesFixtureModel());
  expect(got!.places.map((p) => p.points.map((x) => [x.part, x.text, x.from.map((m) => m.id)]))).toEqual([
    [["changed", "Dana Whitfield said: Thanks!", ["d"]]],
    [
      ["decided", "Priya is taking 5.1, with redlines by Thursday.", ["s", "p"]],
      ["changed", "Sam is fine with 2.3 as it is.", ["s"]],
    ],
  ]);
});
