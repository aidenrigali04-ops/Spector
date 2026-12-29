import { describe, expect, it } from "vitest";
import { answerBlocks, noteBlocks, noteLines, refusedAi, refusedCopy, taskMadeOf, type MeetingPoint } from "./index";

const text = (value: string, ...marks: string[]) => ({ type: "text", text: value, ...(marks.length ? { marks: marks.map((type) => ({ type })) } : {}) });
const para = (...content: object[]) => ({ type: "paragraph", content });
const task = (checked: boolean, ...content: object[]) => ({ type: "taskItem", attrs: { checked }, content });

describe("a note's lines", () => {
  it("are its blocks in order, with what's ticked off and what's crossed out", () => {
    const lines = noteLines([
      { type: "heading", attrs: { level: 2 }, content: [text("Decisions")] },
      para(),
      { type: "taskList", content: [task(true, para(text("Call the clerk"))), task(false, para(text("Send the letter")), { type: "taskList", content: [task(true, para(text("Find the address")))] })] },
      para(text("Settle at $40,000", "strike")),
      para(text("Settle at "), text("$40,000", "strike"), text(" $45,000")),
    ]);
    expect(lines.map(({ index, kind, text: words, done, crossed }) => ({ index, kind, words, done, crossed }))).toEqual([
      { index: 0, kind: "heading", words: "Decisions", done: undefined, crossed: undefined },
      { index: 2, kind: "text", words: "Call the clerk", done: true, crossed: undefined },
      { index: 3, kind: "text", words: "Send the letter", done: undefined, crossed: undefined },
      { index: 4, kind: "text", words: "Find the address", done: true, crossed: undefined },
      { index: 5, kind: "text", words: "Settle at $40,000", done: undefined, crossed: true },
      { index: 6, kind: "text", words: "Settle at $40,000 $45,000", done: undefined, crossed: undefined },
    ]);
  });

  it("are the lines of a note from before the notepad, at the same places", () => {
    expect(noteLines(noteBlocks({ doc: null, body: "First\n\nThird" })).map((l) => [l.index, l.text])).toEqual([[0, "First"], [2, "Third"]]);
    expect(noteLines(noteBlocks({ doc: null, body: "  " }))).toEqual([]);
  });
});

describe("someone's no to AI use", () => {
  const person = (name: string, state: string) => ({ name, consent: { ai_use: { state } } });
  it("is a refusal, or a yes taken back; nobody asked isn't one", () => {
    const no = refusedAi([person("Ann Lee", "none"), person("Bo Diaz", "refused"), person("Cy Park", "granted"), person("Di Moss", "withdrawn")]);
    expect(no.map((p) => p.name)).toEqual(["Bo Diaz", "Di Moss"]);
    expect(refusedCopy(no.map((p) => p.name))).toMatch(/^Bo Diaz and Di Moss said no to AI use/);
  });
});

describe("an answer as blocks for a note", () => {
  const point = (words: string, part?: MeetingPoint["part"]): MeetingPoint => ({ text: words, from: [], unsure: [], ...(part ? { part } : {}) });
  it("says it's Spector's, with a summary's points under what they are", () => {
    const blocks = JSON.stringify(answerBlocks([point("The cutoff is March 12.", "decided"), point("Who pays?", "open")], null));
    expect([...blocks.matchAll(/"text":"([^"]+)"/g)].map((m) => m[1])).toEqual(["Summary by Spector", "Decided", "The cutoff is March 12.", "Still open", "Who pays?"]);
    const answered = JSON.stringify(answerBlocks([point("Friday.")], "By\nwhen?"));
    expect([...answered.matchAll(/"text":"([^"]+)"/g)].map((m) => m[1])).toEqual(["Answer from Spector", "By when?", "Friday."]);
  });
});

describe("the task some words already are", () => {
  const tasks = [{ id: "1", fromText: "Sam to serve  the disclosures" }, { id: "2", fromText: "send receipts" }];
  it("is the one made from the same words, or from a part of a line that holds nothing else to do", () => {
    expect(taskMadeOf({ words: "sam to serve the disclosures" }, tasks, false)?.id).toBe("1");
    expect(taskMadeOf({ words: "Marcus will send receipts by Friday" }, tasks, true)?.id).toBe("2");
    expect(taskMadeOf({ words: "Marcus will send receipts by Friday" }, tasks, false)).toBeNull();
    expect(taskMadeOf({ words: "Call the clerk" }, tasks, true)).toBeNull();
  });
});
