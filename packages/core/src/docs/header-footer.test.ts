import { describe, expect, it } from "vitest";
import type { DocJSON } from "./build";
import {
  HEADER_EDGE_PX,
  NO_HEADERS,
  NO_HEIGHTS,
  headerFooterAttr,
  headerFooterRoom,
  headerFooterSetOf,
  headersNotRead,
  isEmptyHeaderFooter,
  pageFrame,
  pageWorth,
  parseHeaderFooter,
  placePageNumbers,
  withPageNumber,
} from "./header-footer";
import { DEFAULT_PAGE_SETUP, pageBox } from "./page";

/*
 * Headers, footers and page numbers as stored (Task 16): what a header may hold, where Insert > Page
 * numbers puts a number, and where a page's text is once its header and footer take their room.
 */

const t = (text: string, ...marks: string[]): DocJSON => ({
  type: "text",
  text,
  ...(marks.length ? { marks: marks.map((type) => ({ type })) } : {}),
});
const p = (...content: DocJSON[]): DocJSON => ({
  type: "paragraph",
  ...(content.length ? { content } : {}),
});
const right = (...content: DocJSON[]): DocJSON => ({
  ...p(...content),
  attrs: { textAlign: "right" },
});
const doc = (...content: DocJSON[]): DocJSON => ({ type: "doc", content });
const number: DocJSON = { type: "pageNumber" };
const count: DocJSON = { type: "pageCount" };

const LETTER = pageBox(DEFAULT_PAGE_SETUP);

describe("a header's content", () => {
  it("keeps paragraphs, their alignment, bold, italic, underline, links and page fields", () => {
    const stored = doc(
      { type: "paragraph", attrs: { textAlign: "center" }, content: [t("Marrow & Lisle", "bold")] },
      p(
        t("Page "),
        number,
        t(" of "),
        { ...count, marks: [{ type: "bold" }] },
        {
          type: "text",
          text: " site",
          marks: [{ type: "link", attrs: { href: "https://x.test" } }],
        },
      ),
    );
    expect(parseHeaderFooter(stored)).toEqual(stored);
  });

  it("drops what a header can't hold: lists, tables, images, other marks, a left alignment", () => {
    const stored = {
      type: "doc",
      content: [
        { type: "bulletList", content: [{ type: "listItem", content: [p(t("Item"))] }] },
        {
          type: "paragraph",
          attrs: { textAlign: "left" },
          content: [t("Kept", "strike", "italic")],
        },
        { type: "image", attrs: { id: "x" } },
        {
          type: "paragraph",
          attrs: { textAlign: "justify" },
          content: [{ type: "mention" }, t("")],
        },
      ],
    };
    expect(parseHeaderFooter(stored)).toEqual(doc(p(t("Kept", "italic")), p()));
  });

  it("is null when nothing's in it, or it isn't a header at all", () => {
    expect(parseHeaderFooter(null)).toBeNull();
    expect(parseHeaderFooter("Header")).toBeNull();
    expect(parseHeaderFooter(doc(p(), p()))).toBeNull();
    expect(isEmptyHeaderFooter(doc(p()))).toBe(true);
    expect(isEmptyHeaderFooter(doc(p(number)))).toBe(false);
  });

  it("is read from the document's attributes, page 1's own only with Different first page", () => {
    const header = doc(p(t("Confidential")));
    const set = headerFooterSetOf({
      header,
      firstFooter: doc(p(t("Draft"))),
      headingNumbering: null,
    });
    expect(set).toEqual({
      ...NO_HEADERS,
      header,
      firstFooter: doc(p(t("Draft"))),
    });
    expect(headerFooterSetOf(undefined)).toEqual(NO_HEADERS);
  });

  it("is named as not read when it has words, and not for a page number alone", () => {
    const read = (attrs: Record<string, unknown>) => headersNotRead({ type: "doc", attrs, content: [] });
    expect(read({})).toBeNull();
    expect(read({ footer: doc(p(number)) })).toBeNull();
    expect(read({ footer: doc(p(t("Page "), number)) })).toBeNull();
    expect(read({ header: doc(p(t("Governing law: New York"))) })).toBe("This document's header wasn't read.");
    expect(read({ header: doc(p(t("Draft"))), firstFooter: doc(p(t("Privileged"))) })).toBe("This document's header and footer weren't read.");
  });

  it("names the header or footer each page draws", () => {
    expect(headerFooterAttr("header", 0, false)).toBe("header");
    expect(headerFooterAttr("header", 0, true)).toBe("firstHeader");
    expect(headerFooterAttr("footer", 0, true)).toBe("firstFooter");
    expect(headerFooterAttr("footer", 1, true)).toBe("footer");
  });
});

describe("Insert > Page numbers", () => {
  it("puts a right-aligned number at a header's top and a footer's foot", () => {
    expect(withPageNumber(null, "header")).toEqual(doc(right(number)));
    const text = doc(p(t("Confidential")));
    expect(withPageNumber(text, "header")).toEqual(doc(right(number), p(t("Confidential"))));
    expect(withPageNumber(text, "footer")).toEqual(doc(p(t("Confidential")), right(number)));
  });

  it("never adds a second number: the one there is aligned right", () => {
    const numbered = doc(p(t("Page "), number), p(t("Draft")));
    expect(withPageNumber(numbered, "footer")).toEqual(
      doc(right(t("Page "), number), p(t("Draft"))),
    );
  });

  it("numbers every page, page 1 too when it has its own, or every page from page 2", () => {
    const own = doc(p(t("Cover")));
    expect(placePageNumbers(NO_HEADERS, "top")).toEqual({ header: doc(right(number)) });
    expect(
      placePageNumbers({ ...NO_HEADERS, differentFirstPage: true, firstFooter: own }, "bottom"),
    ).toEqual({
      footer: doc(right(number)),
      firstFooter: doc(p(t("Cover")), right(number)),
    });
    expect(placePageNumbers(NO_HEADERS, "bottom_from_2")).toEqual({
      footer: doc(right(number)),
      differentFirstPage: true,
    });
    expect(
      placePageNumbers({ ...NO_HEADERS, differentFirstPage: true, firstHeader: own }, "top_from_2"),
    ).toEqual({ header: doc(right(number)) });
  });

  it("from page 2 takes the number out of page 1's own, its whole line when that's all there is", () => {
    const numbered = { ...NO_HEADERS, header: doc(right(number)), differentFirstPage: true };
    const from2 = (firstHeader: DocJSON) =>
      placePageNumbers({ ...numbered, firstHeader }, "top_from_2");
    expect(from2(doc(right(number)))).toEqual({ firstHeader: null });
    expect(from2(doc(right(t(" "), number), p(t("Cover"))))).toEqual({
      firstHeader: doc(p(t("Cover"))),
    });
    expect(from2(doc(right(t("Draft "), number), p(count)))).toEqual({
      firstHeader: doc(right(t("Draft ")), p(count)),
    });
    // One left from when Different first page was last on would show again with it.
    expect(
      placePageNumbers(
        { ...NO_HEADERS, footer: doc(right(number)), firstFooter: doc(right(number)) },
        "bottom_from_2",
      ),
    ).toEqual({ firstFooter: null, differentFirstPage: true });
  });

  it("changes nothing when the numbers are there already", () => {
    const header = doc(right(number), p(t("Confidential")));
    const set = { ...NO_HEADERS, header };
    expect(placePageNumbers(set, "top")).toEqual({});
    const own = { ...set, firstHeader: header, differentFirstPage: true };
    expect(placePageNumbers(own, "top")).toEqual({});
    expect(placePageNumbers({ ...own, firstHeader: doc(p(t("Cover"))) }, "top_from_2")).toEqual({});
  });
});

describe("what a page can show of a header", () => {
  const worth = (content: DocJSON) => pageWorth(content, LETTER, 12);
  const letters = (content: DocJSON) =>
    (content.content ?? [])
      .flatMap((line) => line.content ?? [])
      .map((n) => n.text ?? "")
      .join("").length;

  it("is all of an ordinary one, the same object", () => {
    const header = doc(p(t("Marrow & Lisle LLP", "bold")), p(), right(t("Page "), number));
    expect(worth(header)).toBe(header);
  });

  it("is a page of lines of a long one, its first", () => {
    const header = doc(...Array.from({ length: 150 }, (_, i) => p(t(`Line ${i + 1}`))));
    const drawn = worth(header);
    // 12 pt type on lines of 24 px: 44 on Letter's 1056.
    expect(drawn.content).toEqual(header.content!.slice(0, 44));
    expect(header.content).toHaveLength(150);
    // Smaller type, more lines.
    expect(pageWorth(header, LETTER, 8).content).toHaveLength(66);
  });

  it("is a page of text of a long paragraph, never less than fills the page", () => {
    const drawn = worth(doc(p(t("i".repeat(50_000), "italic")), p(t("After"))));
    expect(drawn.content).toHaveLength(1);
    expect(drawn.content![0]!.content![0]!.marks).toEqual([{ type: "italic" }]);
    // A 12 pt "i" is over 3.2 px wide: 44 lines of them fill 624 px each.
    expect(letters(drawn)).toBe(44 * Math.ceil(624 / 3.2));
  });
});

describe("pageFrame", () => {
  it("is the page's margins when no header or footer is taller than its room", () => {
    const frame = pageFrame(LETTER, NO_HEIGHTS, false);
    expect(frame.first).toEqual({ top: 96, bottom: 96, textHeight: 864 });
    expect(frame.rest).toEqual(frame.first);
    // The foot margin, the desk between two sheets, the head margin.
    expect(frame.gap).toBe(96 + 12 + 96);
    expect(frame.firstGap).toBe(frame.gap);
    // Two lines of a header (48 px) fit the half inch above a 1-inch margin.
    expect(pageFrame(LETTER, { ...NO_HEIGHTS, header: 48, footer: 24 }, false).rest).toEqual({
      top: 96,
      bottom: 96,
      textHeight: 864,
    });
  });

  it("pushes the text in on every page by a header or footer taller than its room", () => {
    const frame = pageFrame(LETTER, { ...NO_HEIGHTS, header: 72, footer: 60 }, false);
    expect(frame.rest).toEqual({
      top: HEADER_EDGE_PX + 72,
      bottom: HEADER_EDGE_PX + 60,
      textHeight: 1056 - 120 - 108,
    });
    expect(frame.first).toEqual(frame.rest);
    expect(frame.gap).toBe(108 + 12 + 120);
  });

  it("gives page 1 its own header's and footer's room with Different first page", () => {
    const heights = { header: 24, footer: 24, firstHeader: 96, firstFooter: 0 };
    const frame = pageFrame(LETTER, heights, true);
    expect(frame.first).toEqual({ top: 144, bottom: 96, textHeight: 816 });
    expect(frame.rest).toEqual({ top: 96, bottom: 96, textHeight: 864 });
    expect(frame.firstGap).toBe(96 + 12 + 96);
    // Without it, page 1 draws the others' header and footer, and their room.
    expect(pageFrame(LETTER, heights, false).first).toEqual(frame.rest);
  });

  it("keeps an inch of text whatever the header and footer, the footer giving way first", () => {
    const frame = pageFrame(LETTER, { ...NO_HEIGHTS, header: 600, footer: 600 }, false);
    expect(frame.rest.textHeight).toBe(96);
    expect(frame.rest.top).toBe(HEADER_EDGE_PX + 600);
    expect(frame.rest.bottom).toBe(1056 - 648 - 96);
    const tall = pageFrame(LETTER, { ...NO_HEIGHTS, header: 2000 }, false).rest;
    expect(tall).toEqual({ top: 1056 - 96 - 96, bottom: 96, textHeight: 96 });
  });

  it("says the most room a header or footer may have: where the page's inch of text stops it", () => {
    const heights = { ...NO_HEIGHTS, header: 2000, footer: 2000 };
    const full = pageFrame(LETTER, heights, false).rest;
    expect(HEADER_EDGE_PX + headerFooterRoom(LETTER, full, "header")).toBe(full.top);
    expect(HEADER_EDGE_PX + headerFooterRoom(LETTER, full, "footer")).toBe(full.bottom);
    // One with less in it may still grow that far; a footer, to where the header's text lets it.
    const short = pageFrame(LETTER, { ...NO_HEIGHTS, header: 120, footer: 24 }, false).rest;
    expect(headerFooterRoom(LETTER, short, "header")).toBe(1056 - 96 - 96 - 48);
    expect(headerFooterRoom(LETTER, short, "footer")).toBe(1056 - 96 - 168 - 48);
  });
});
