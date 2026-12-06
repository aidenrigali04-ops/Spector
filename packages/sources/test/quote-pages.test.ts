import { describe, expect, it } from "vitest";
import { QUOTE_BREAK, quoteViews, withoutQuoteBreak, type PageLayout } from "../src/index";

const joined = (pages: Array<{ page: number; text: string }>) => pages.map((p) => p.text).join(" ");

describe("quoteViews (fix 6)", () => {
  const layout: PageLayout[] = [
    { page: 895, body: "If you choose to answer questions or make a state", notes: [] },
    {
      page: 896,
      body: "ment, you have the right to stop at any time. It says more.",
      notes: ["Officers were also present."],
      continues: "word",
    },
    { page: 897, body: "The next page starts here.", notes: ["A second note."] },
  ];

  it("rejoins a split word at the end of the page it began on", () => {
    const [view] = quoteViews({ pages: null, layout })!;
    expect(view![0]).toEqual({ page: 895, text: "If you choose to answer questions or make a statement," });
    expect(view![1]).toEqual({ page: 896, text: "you have the right to stop at any time. It says more." });
  });

  it("puts the footnotes after the body, each by itself, credited to its page, behind a break", () => {
    const [view] = quoteViews({ pages: null, layout })!;
    expect(view!.slice(3)).toEqual([
      { page: 896, text: QUOTE_BREAK },
      { page: 896, text: "Officers were also present." },
      { page: 897, text: QUOTE_BREAK },
      { page: 897, text: "A second note." },
    ]);
    // A quotation across the page break has no footnote in it.
    expect(joined(view!)).toContain("make a statement, you have the right to stop at any time");
    // And nothing continuous spans the body and a note.
    expect(joined(view!)).not.toContain("It says more. Officers");
    expect(joined(view!)).not.toMatch(/The next page starts here\. A second/);
  });

  it("gives one view unless a word broke at a hyphen, and then two: closed and kept", () => {
    expect(quoteViews({ pages: null, layout })).toHaveLength(1);
    const hyphen: PageLayout[] = [
      { page: 1, body: "An inter-", notes: [] },
      { page: 2, body: "ested party. The word well-", notes: [], continues: "hyphen" },
      { page: 3, body: "known stands.", notes: [], continues: "hyphen" },
    ];
    const views = quoteViews({ pages: null, layout: hyphen })!;
    expect(views).toHaveLength(2);
    expect(joined(views[0]!)).toBe("An interested party. The word wellknown stands.");
    expect(joined(views[1]!)).toBe("An inter-ested party. The word well-known stands.");
  });

  it("falls back to the pages as they are when there is no layout, and to null with no pages", () => {
    const pages = [{ page: 1, text: "Alpha." }];
    expect(quoteViews({ pages, layout: undefined })).toEqual([pages]);
    expect(quoteViews({ pages: null, layout: undefined })).toBeNull();
    expect(quoteViews({ pages: [], layout: undefined })).toBeNull();
  });

  it("joins to the nearest earlier page that has text", () => {
    const odd: PageLayout[] = [
      { page: 1, body: "Alpha begins the", notes: [] },
      { page: 2, body: "", notes: [] },
      { page: 3, body: "ning of it.", notes: [], continues: "word" },
    ];
    const [view] = quoteViews({ pages: null, layout: odd })!;
    expect(joined(view!)).toBe("Alpha begins thening of it.");
  });

  it("withoutQuoteBreak removes the break and its spaces", () => {
    expect(withoutQuoteBreak(`end of body ${QUOTE_BREAK} note one`)).toBe("end of body note one");
    expect(withoutQuoteBreak("plain")).toBe("plain");
  });
});
