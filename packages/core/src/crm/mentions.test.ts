import { describe, expect, it } from "vitest";
import { findMentions, mentionsIn } from "./mentions";

const MARCUS = { id: "m-marcus", name: "Marcus Ortiz" };
const RACHEL = { id: "m-rachel", name: "Rachel Lee" };
const PRIYA = { id: "m-priya", name: "Priya Shah" };
/** A longer name that starts with a shorter one. */
const MARCUS_HALE = { id: "m-marcus-hale", name: "Marcus Ortiz-Hale" };
const members = [MARCUS, RACHEL, PRIYA, MARCUS_HALE];

describe("mentionsIn", () => {
  it("finds @Full Name at the start of a word", () => {
    expect(mentionsIn("@Marcus Ortiz please call Jordan back.", members)).toEqual([MARCUS.id]);
    expect(mentionsIn("Ask Priya (@Priya Shah) and\n@Rachel Lee.", members)).toEqual([PRIYA.id, RACHEL.id]);
    expect(mentionsIn("Thanks @Rachel Lee's team", members)).toEqual([RACHEL.id]);
  });

  it("an email address or a lone @ isn't a mention", () => {
    expect(mentionsIn("Send it to rachel.lee@haleortiz.example today.", members)).toEqual([]);
    expect(mentionsIn("Meet @ 3pm, or write x@Rachel Lee", members)).toEqual([]);
    expect(mentionsIn("@", members)).toEqual([]);
    // A name has to end where the word does.
    expect(mentionsIn("@Rachel Leeann called", members)).toEqual([]);
  });

  it("the longest name wins", () => {
    expect(mentionsIn("Loop in @Marcus Ortiz-Hale on the lease.", members)).toEqual([MARCUS_HALE.id]);
    expect(mentionsIn("Loop in @Marcus Ortiz, then the lease.", members)).toEqual([MARCUS.id]);
  });

  it("each member once", () => {
    expect(mentionsIn("@Rachel Lee drafts, @Marcus Ortiz reviews, @Rachel Lee sends.", members)).toEqual([RACHEL.id, MARCUS.id]);
  });

  it("a name edited out isn't kept", () => {
    const before = "@Marcus Ortiz and @Rachel Lee to review.";
    expect(mentionsIn(before, members)).toEqual([MARCUS.id, RACHEL.id]);
    expect(mentionsIn(before.replace("@Marcus Ortiz and ", ""), members)).toEqual([RACHEL.id]);
    expect(mentionsIn("@Marcus Ortz to review.", members)).toEqual([]);
  });
});

describe("findMentions", () => {
  it("says where each mention is, so the timeline can show it in blue", () => {
    const text = "Ask @Marcus Ortiz and @Marcus Ortiz-Hale; cc rachel@x.example";
    expect(findMentions(text, members)).toEqual([
      { id: MARCUS.id, start: 4, end: 17 },
      { id: MARCUS_HALE.id, start: 22, end: 40 },
    ]);
    expect(text.slice(4, 17)).toBe("@Marcus Ortiz");
    // A member named twice is found both times.
    expect(findMentions("@Rachel Lee, then @rachel lee", members).map((m) => m.start)).toEqual([0, 18]);
  });
});
