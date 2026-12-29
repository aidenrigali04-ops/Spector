import { noteBlocks, noteLines, TASK_WORDS_MAX, type GivenNote } from "@spector/core/meetings";
import { describe, expect, it } from "vitest";
import { BrainError, type StructuredModel } from "../../providers/types";
import { draftRecap, type RawMeetingRecap } from "./recap";
import { meetingsFixtureModel } from "./recorded";
import { findMeetingTasks, type RawMeetingTasks } from "./tasks";

const note = (id: string, by: string, body: string): GivenNote => ({ id, of: "mine", by, lines: noteLines(noteBlocks({ doc: null, body })) });
const input = {
  title: "Conference",
  details: "Tuesday, December 22, 2026. In it: Dana Okafor (firm), Marcus Hale (client).",
  reader: "Dana Okafor",
  notes: [note("n1", "Dana Okafor", "Marcus will send the receipts by Friday, Sam to serve the disclosures.\nInternal: our delay claim is thin.\nI'll call the clerk.\nCutoff is March 12.")],
};
const answering = (data: RawMeetingTasks | RawMeetingRecap): StructuredModel => ({
  generate: async (req) => ({ data: req.schema.parse(data), usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 }, servedByFallback: false }),
});
const refusing: StructuredModel = { generate: async () => Promise.reject(new BrainError("no", "refusal")) };
type Item = RawMeetingTasks["items"][number];
const item = (over: Partial<Item>): Item => ({ text: "Call the clerk", passages: [4], words: "I'll call the clerk.", who: "Dana Okafor", when: null, whose: "firm", ...over });
const find = (...items: Partial<Item>[]) => findMeetingTasks(input, answering({ items: items.map(item) }));

describe("what the notes leave to be done", () => {
  it("is each thing with its line, who has it, when and whose promise it is", async () => {
    expect(await find({ text: "Call the clerk." })).toEqual({
      status: "found",
      dropped: 0,
      items: [{ text: "Call the clerk", words: "I'll call the clerk.", who: "Dana Okafor", when: null, whose: "firm", unsure: [], from: [{ note: "n1", of: "mine", by: "Dana Okafor", index: 2, label: null, text: "I'll call the clerk." }] }],
    });
  });

  it("gives two things in one line their own words, and one alone the whole line whatever was copied", async () => {
    const both = await find({ text: "Send the receipts", passages: [2], words: "Marcus will send the receipts by Friday", who: "Marcus", when: "by Friday", whose: "client" }, { text: "Serve the disclosures", passages: [2], words: "Sam to serve the disclosures", who: "Sam" });
    expect(both).toMatchObject({ items: [{ words: "Marcus will send the receipts by Friday", who: "Marcus", when: "by Friday", whose: "client" }, { words: "Sam to serve the disclosures", who: "Sam" }] });
    expect(await find({ words: "call the clerk" })).toMatchObject({ items: [{ words: "I'll call the clerk." }] });
    // Words that aren't in the line aren't what a task is made from.
    expect(await find({ passages: [2], text: "Send them", words: "Marcus promised the receipts" }, { passages: [2], text: "Serve them", words: "Sam to serve the disclosures" })).toMatchObject({ items: [{ words: "Marcus will send the receipts by Friday, Sam to serve the disclosures." }, { words: "Sam to serve the disclosures" }] });
  });

  it("never gives two things the same words, which would be one task", async () => {
    const line = "Marcus will send the receipts by Friday, Sam to serve the disclosures.";
    const both = await find({ text: "Send the receipts", passages: [2], words: line }, { text: "Serve the disclosures", passages: [2], words: "Sam serves them" });
    expect(both).toMatchObject({ items: [{ words: "Send the receipts" }, { words: "Serve the disclosures" }] });
  });

  it("makes a task of a line or two, however long the line is", async () => {
    const long = `${"We went over the file again. ".repeat(50)}I'll call the clerk. We broke at noon.`;
    const from = (words: string) => findMeetingTasks({ ...input, notes: [note("n1", "Dana Okafor", long)] }, answering({ items: [item({ passages: [2], words })] }));
    expect(await from("I'll call the clerk.")).toMatchObject({ items: [{ words: "I'll call the clerk." }] });
    // Words that aren't in it: the start of the line, whole words.
    const cut = await from("Phone the court");
    if (cut.status !== "found") throw new Error(cut.status);
    expect(cut.items[0]!.words.length).toBeLessThanOrEqual(TASK_WORDS_MAX);
    expect(long.startsWith(`${cut.items[0]!.words} `)).toBe(true);
  });

  it("leaves out a name or a day its lines don't have, one that rests on no line, and the same one twice", async () => {
    expect(await find({ who: "Priya", when: "by Monday" })).toMatchObject({ items: [{ who: null, when: null }] });
    expect(await find({ who: "Marcus Hale" })).toMatchObject({ items: [{ who: "Marcus Hale" }] });
    expect(await find({ passages: [] }, { passages: [1] }, { passages: [99] })).toEqual({ status: "found", items: [], dropped: 3 });
    expect(await find({}, { text: "call the clerk." })).toMatchObject({ items: [{}], dropped: 0 });
  });

  it("is nothing to ask when nothing is typed, and a refusal is said", async () => {
    expect(await findMeetingTasks({ ...input, notes: [] }, refusing)).toEqual({ status: "empty" });
    expect(await findMeetingTasks(input, refusing)).toEqual({ status: "refused" });
  });
});

describe("a draft of the recap", () => {
  const draft = (raw: Partial<RawMeetingRecap>, notes = input.notes) => draftRecap({ ...input, notes, to: "Bellhaven" }, answering({ found: true, points: [], leftOut: [], ...raw }));

  it("is paragraphs, with the figures its lines don't have to check, and the lines kept out of it", async () => {
    expect(await draft({ points: [{ text: "Discovery ends March 12.", passages: [5] }, { text: "Please send the receipts by June 9.", passages: [2] }], leftOut: [3] })).toEqual({
      status: "drafted",
      text: "Discovery ends March 12.\n\nPlease send the receipts by June 9.",
      unsure: ["June 9"],
      leftOut: ["Internal: our delay claim is thin."],
      dropped: 0,
    });
  });

  it("loses a paragraph that rests on a line kept out of it, or on none", async () => {
    expect(await draft({ points: [{ text: "Discovery ends March 12, and the claim is thin.", passages: [5, 3] }, { text: "We hope for the best.", passages: [] }], leftOut: [3] })).toEqual({ status: "unbacked" });
    expect(await draft({ found: false })).toEqual({ status: "nothing", leftOut: [] });
  });

  it("counts what it lost, and doesn't say there's nothing when none of it named a line", async () => {
    const [ends, thin, send] = [{ text: "Discovery ends March 12.", passages: [5] }, { text: "The claim is thin.", passages: [3] }, { text: "Please send the receipts by Friday.", passages: [] }];
    expect(await draft({ points: [ends, thin, send], leftOut: [3] })).toMatchObject({ status: "drafted", text: "Discovery ends March 12.", dropped: 2 });
    expect(await draft({ points: [send] })).toEqual({ status: "unbacked" });
    expect(await draft({ points: [thin], leftOut: [3] })).toMatchObject({ status: "nothing", leftOut: [expect.stringContaining("thin")] });
  });
});

it("both come from the recordings, on the notes they're for", async () => {
  const typed = [note("n1", "Dana Okafor", "Judge set the discovery cutoff for March 12.\nMarcus will send us the signed delivery receipts by Friday.\nSam to serve the amended disclosures by January 15.\nInternal: our delay claim is thin without the receipts.")];
  expect(await findMeetingTasks({ ...input, notes: typed }, meetingsFixtureModel())).toMatchObject({ items: [{ who: "Marcus", when: "by Friday", whose: "client", unsure: [] }, { who: "Sam", when: "by January 15", whose: "firm", unsure: [] }] });
  expect(await draftRecap({ ...input, notes: typed, to: "Bellhaven" }, meetingsFixtureModel())).toMatchObject({ status: "drafted", unsure: [], leftOut: ["Internal: our delay claim is thin without the receipts."] });
  expect(await findMeetingTasks(input, meetingsFixtureModel())).toEqual({ status: "found", items: [], dropped: 0 });
});
