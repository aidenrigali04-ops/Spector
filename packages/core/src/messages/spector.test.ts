import { describe, expect, it } from "vitest";
import { composeMessage, wideMention } from "./markup";
import { answerMessage, askedOf, daySaid, inParts, type SaidPoint } from "./spector";
import { saidAt } from "./time";

const asks = (text: string, mentions: { id: string; label: string }[] = []) => askedOf({ text, mentions });
const SAM = { id: "11111111-1111-4111-8111-111111111111", by: "Sam Ortiz", at: "Mon, Dec 28, 2:14 PM", text: "On it." };
const point = (over: Partial<SaidPoint> = {}): SaidPoint => ({ text: "Sam has 5.1.", from: [SAM], unsure: [], ...over });

describe("what's asked of Spector", () => {
  it("is what follows its name at the start of a message", () => {
    expect(asks("@Spector who has 5.1?")).toBe("who has 5.1?");
    expect(asks("  @spector, who has\n5.1? ")).toBe("who has\n5.1?");
    expect(asks("@Spector")).toBe("");
    for (const other of ["Ask @Spector who has 5.1", "@Spectorial", "Spector who has 5.1?", "@Sam who has 5.1?", ""]) expect(asks(other)).toBeNull();
  });

  it("isn't a message to a colleague of that name, picked from the list", () => {
    expect(asks("@Spector Hale can you look?", [{ id: "h", label: "Spector Hale" }])).toBeNull();
    expect(asks("@Spector can Sam look?", [{ id: "s", label: "Sam" }])).toBe("can Sam look?");
  });
});

describe("an answer as a message", () => {
  const address = (id: string) => `https://spector.example/messages/c?m=${id}`;

  it("says whose words they are, and leads to the messages", () => {
    const text = answerMessage([point()], "Who has 5.1?", address);
    expect(text).toBe(`Spector’s answer to “Who has 5.1?”:\n- Sam has 5.1. ([Sam Ortiz, Mon, Dec 28, 2:14 PM](https://spector.example/messages/c?m=${SAM.id}))`);
    expect(JSON.stringify(composeMessage({ text, mentions: [] }).body)).toContain(`"href":"${address(SAM.id)}"`);
    expect(answerMessage([point()], "Who has 5.1?")).toContain("- Sam has 5.1. (Sam Ortiz, Mon, Dec 28, 2:14 PM)");
  });

  it("notifies no one, whatever was said", () => {
    const text = answerMessage([point({ text: "Sam asked @channel\nto wait, and @here too." })], "What did he tell @channel?", address);
    expect(wideMention(composeMessage({ text, mentions: [] }).body)).toBeNull();
    expect(text.split("\n")).toHaveLength(2);
  });

  it("names the records a point rests on beside who said the rest", () => {
    const records = [{ kind: "agreement" as const, title: "Fee agreement", of: "Matter 2026-0007 Contract dispute", href: "/agreements/7" }];
    expect(answerMessage([point({ records, unsure: ["500"] }), point({ from: [], records })], "Who has 5.1?")).toBe(
      "Spector’s answer to “Who has 5.1?”:\n- Sam has 5.1. (Sam Ortiz, Mon, Dec 28, 2:14 PM; Fee agreement) Check against where it comes from: 500.\n- Sam has 5.1. (Fee agreement)",
    );
  });

  it("says what to know of a record before it's relied on, as beside its link", () => {
    const record = { kind: "page" as const, title: "Lease.pdf, page 3", of: "Matter 2026-0007 Contract dispute", href: "/records/7?p=3" };
    expect(answerMessage([point({ from: [], records: [{ ...record, mark: "Needs review" }, { ...record, title: "Lease.pdf, page 4" }] })], "Who has 5.1?")).toContain("- Sam has 5.1. (Lease.pdf, page 3, Needs review; Lease.pdf, page 4)");
  });

  it("keeps what to check, and a summary's parts in order", () => {
    const points = [point({ part: "said" }), point({ part: "decided", text: "The cap is $30,000.", unsure: ["30,000"] })];
    expect(inParts(points).map((x) => x.part)).toEqual(["decided", "said"]);
    const text = answerMessage(points, null, address);
    expect(text).toMatch(/^Spector’s summary of this thread:\n\*Decided\*\n- The cap is \$30,000\. .* Check against the messages: 30,000\.\n\*Also said\*\n- Sam/);
  });
});

describe("when a message was said", () => {
  it("is on the reader's clock, with the year when it isn't this one", () => {
    const now = new Date("2026-12-28T20:00:00Z");
    expect(saidAt("2026-12-28T19:14:00Z", now, "America/New_York")).toBe("Mon, Dec 28, 2:14 PM");
    expect(saidAt("2025-12-28T19:14:00Z", now, "America/New_York")).toBe("Sun, Dec 28, 2025, 2:14 PM");
  });
});

describe("daySaid", () => {
  // Tuesday, December 22, 2026, 4:10 PM in New York.
  const day = (words: string, at = "2026-12-22T21:10:00Z") => daySaid(words, at, "America/New_York");
  it("counts from when it was said, on the firm's clocks", () => {
    expect(["by Thursday", "tomorrow", "by noon tomorrow", "January 22", "next Friday", "by end of day Friday"].map((w) => day(w))).toEqual(["2026-12-24", "2026-12-23", "2026-12-23", "2027-01-22", "2027-01-01", "2026-12-25"]);
    // Late in the evening it's the next day in London, and still Tuesday here.
    expect(day("tomorrow", "2026-12-23T04:30:00Z")).toBe("2026-12-23");
  });
  it("is today when it was said after hours", () => {
    expect(day("today", "2026-12-23T00:30:00Z")).toBe("2026-12-22");
    expect(day("tonight", "2026-12-23T02:30:00Z")).toBe("2026-12-22");
  });
  it("is the date just gone, and not next year's, for one without its year", () => {
    expect(["December 22", "due December 10", "by 12/21", "Nov 2"].map((w) => day(w))).toEqual(["2026-12-22", "2026-12-10", "2026-12-21", "2026-11-02"]);
    // Longer ago than that, it's the next one that's meant. One with its year is that one.
    expect(["March 3", "October 1", "December 10, 2027", "12/10/27", "in 51 weeks"].map((w) => day(w))).toEqual(["2027-03-03", "2027-10-01", "2027-12-10", "2027-12-10", "2027-12-14"]);
  });
  it("is empty for words that aren't one day", () => {
    expect(["soon", "before the hearing", "before Friday", "every Monday", "ASAP", "when Sam is back", "Monday or Tuesday"].map((w) => day(w))).toEqual(Array(7).fill(null));
  });
});
