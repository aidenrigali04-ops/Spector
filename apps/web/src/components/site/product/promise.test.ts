import { describe, expect, it } from "vitest";
import { flagDay, hear } from "./promise";

/** A Wednesday. */
const TODAY = "2026-12-23";
const promise = (line: string) => {
  const h = hear(line, TODAY);
  return h.kind === "promise" ? `${h.who} ${h.day}${h.ours ? "" : " (theirs)"}` : h.kind;
};

describe("the day a line names", () => {
  it.each([
    ["Sam calls the school Tuesday", "Sam 2026-12-29"],
    ["Sam calls the school today", "Sam 2026-12-23"],
    ["Sam calls the school tomorrow", "Sam 2026-12-24"],
    // On a Wednesday, "Wednesday" is a week away, and "next Friday" isn't this Friday.
    ["Sam files it Wednesday", "Sam 2026-12-30"],
    ["Sam files it Friday", "Sam 2026-12-25"],
    ["Sam files it next Friday", "Sam 2027-01-01"],
    ["Sam files it by Thu.", "Sam 2026-12-24"],
    ["Sam files it April 6", "Sam 2027-04-06"],
    ["Sam files it Dec. 30th", "Sam 2026-12-30"],
    ["Sam files it 1/14", "Sam 2027-01-14"],
    ["Sam files it on the 14th", "Sam 2027-01-14"],
    ["Sam files it on the 31st", "Sam 2026-12-31"],
    ["Sam files it in two weeks", "Sam 2027-01-06"],
    ["Sam files it within 10 days", "Sam 2027-01-02"],
    ["Sam files it by the end of the week", "Sam 2026-12-25"],
    ["Sam files it by the end of the month", "Sam 2026-12-31"],
    // The last day named is the one it's due.
    ["Sam checks the April 6 notice by Monday", "Sam 2026-12-28"],
  ])("%s", (line, want) => expect(promise(line)).toBe(want));

  it("leaves words alone that only look like days", () => {
    expect(promise("Jordan sat with the judge")).toBe("note");
    expect(promise("Sam may sign")).toBe("note");
    expect(promise("Sam calls February 30")).toBe("note");
  });

  it("knows a day from a way around one", () => {
    expect(hear("Sam calls the school soon", TODAY)).toEqual({ kind: "vague", word: "soon" });
    expect(hear("we file it next week", TODAY)).toEqual({ kind: "vague", word: "next week" });
    expect(hear("  ", TODAY)).toEqual({ kind: "nothing" });
  });
});

describe("who a line is about", () => {
  it.each([
    ["I call the clerk Monday", "You 2026-12-28"],
    ["we’ll file it Monday", "You 2026-12-28"],
    ["Call the clerk Monday", "You 2026-12-28"],
    ["sam calls the clerk monday", "Sam 2026-12-28"],
    ["Priya to send the lease Monday", "Priya 2026-12-28"],
    ["Maya Chen sends the lease Monday", "Maya 2026-12-28"],
    ["Sam and Priya meet Monday", "Sam and Priya 2026-12-28"],
    ["Jordan finds the receipt Monday", "Jordan 2026-12-28 (theirs)"],
    ["They send the lease Monday", "They 2026-12-28 (theirs)"],
    ["the landlord fixes the roof Monday", "The landlord 2026-12-28 (theirs)"],
    ["Ms. Chen signs Monday", "Ms. Chen 2026-12-28 (theirs)"],
    ["client sends the lease Monday", "Client 2026-12-28 (theirs)"],
  ])("%s", (line, want) => expect(promise(line)).toBe(want));

  it("asks who when nobody is named", () => {
    for (const line of ["The roof gets fixed Monday", "Monday at noon", "rent due Friday", "hearing on the 14th"]) expect(promise(line)).toBe("nobody");
  });
});

describe("the day on a flag", () => {
  it("is as short as it can be", () => {
    expect(["2026-12-23", "2026-12-29", "2026-12-30", "2027-06-04"].map((d) => flagDay(d, TODAY))).toEqual(["today", "Tue.", "Dec. 30", "June 4"]);
  });
});
