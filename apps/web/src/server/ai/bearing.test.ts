import { describe, expect, it } from "vitest";
import { bearing, stemsOf } from "./bearing";

const filler = (n: number) => Array.from({ length: n }, (_, i) => `Clause ${i + 1} is about the building and how it is kept.`);

describe("the part of long texts that bears on some words", () => {
  it("is all of them when they fit", () => {
    expect(bearing([{ text: "One.\n\n  Two  words. " }, { text: "" }], "anything", 100)).toEqual(["One.\nTwo words.", ""]);
  });

  it("is the lines that hold the words, in their order, whatever their ending, with what's left out marked", () => {
    const text = [...filler(30), "The hourly rate is $450.", ...filler(30), "Invoices are due in 30 days.", "Late invoices bear interest."].join("\n");
    expect(bearing([{ text }], "What are our rates, and when is an invoice due?", 200)).toEqual(["[…]\nThe hourly rate is $450.\n[…]\nInvoices are due in 30 days.\nLate invoices bear interest."]);
  });

  it("gives the room to the text that bears on them, a rare word before a common one", () => {
    const [building, notice] = bearing([{ text: filler(40).join("\n") }, { text: ["Notice goes by courier.", ...filler(40)].join("\n") }], "How is notice given in the building?", 90);
    expect(notice).toContain("Notice goes by courier.");
    expect(building!.length).toBeLessThan(70);
  });

  it("is the start of each when no line has any of them", () => {
    const [a, b] = bearing([{ text: `First text. ${"word ".repeat(200)}` }, { text: `Second text. ${"word ".repeat(200)}` }], "zebra", 100);
    expect(a).toMatch(/^First text\..* \[…\]$/);
    expect(b).toMatch(/^Second text\..* \[…\]$/);
  });

  it("looks for numbers as they're written, and not for words every question has", () => {
    expect(stemsOf("What about the $1,250.50 payments, and when are they due?")).toEqual(["1,250.50", "pay", "due"]);
  });
});
