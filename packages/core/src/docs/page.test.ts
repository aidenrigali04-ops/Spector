import { describe, expect, it } from "vitest";
import {
  DEFAULT_PAGE_SETUP,
  PAGELESS_TEXT_WIDTH_PX,
  PAPER_SIZES,
  marginProblem,
  pageBox,
  PAGE_GAP_PX,
  pageCount,
  pageTextGap,
  pageSetupProblem,
  parseMargin,
  parsePageSetup,
  textWidthInches,
  type PageSetup,
} from "./page";

const setup = (over: Partial<PageSetup> = {}): PageSetup => ({ ...DEFAULT_PAGE_SETUP, ...over });
const margins = (top: number, right: number, bottom: number, left: number) => ({
  top,
  right,
  bottom,
  left,
});

describe("page sizes", () => {
  it("are Google Docs' Letter, Legal and A4, in inches", () => {
    expect(PAPER_SIZES.letter).toMatchObject({ label: "Letter", width: 8.5, height: 11 });
    expect(PAPER_SIZES.legal).toMatchObject({ label: "Legal", width: 8.5, height: 14 });
    expect(PAPER_SIZES.a4).toMatchObject({ label: "A4", width: 8.27, height: 11.69 });
  });

  it("default to Letter, portrait, 1-inch margins, on pages", () => {
    expect(DEFAULT_PAGE_SETUP).toEqual({
      size: "letter",
      orientation: "portrait",
      margins: margins(1, 1, 1, 1),
      pageless: false,
    });
  });
});

describe("pageBox", () => {
  it("is the page at 96 dpi: Letter is 816 by 1056 with 96-pixel margins", () => {
    expect(pageBox(DEFAULT_PAGE_SETUP)).toEqual({
      widthPx: 816,
      heightPx: 1056,
      margins: margins(96, 96, 96, 96),
      textWidthPx: 624,
      textHeightPx: 864,
    });
  });

  it("turns the paper on its side for landscape, and takes each margin as set", () => {
    const box = pageBox(
      setup({ size: "legal", orientation: "landscape", margins: margins(1.5, 1.5, 1.5, 1.5) }),
    );
    expect(box).toEqual({
      widthPx: 1344,
      heightPx: 816,
      margins: margins(144, 144, 144, 144),
      textWidthPx: 1056,
      textHeightPx: 528,
    });
    const uneven = pageBox(setup({ margins: margins(0.5, 1.25, 2, 0.75) }));
    expect(uneven.margins).toEqual(margins(48, 120, 192, 72));
    expect(uneven.textWidthPx).toBe(816 - 120 - 72);
    expect(uneven.textHeightPx).toBe(1056 - 48 - 192);
  });

  it("draws A4 to the hundredth of a pixel", () => {
    const box = pageBox(setup({ size: "a4" }));
    expect(box.widthPx).toBeCloseTo(793.92, 2);
    expect(box.heightPx).toBeCloseTo(1122.24, 2);
    expect(box.textWidthPx).toBeCloseTo(601.92, 2);
  });
});

describe("textWidthInches", () => {
  it("is the width between the margins, or pageless's cap", () => {
    expect(textWidthInches(DEFAULT_PAGE_SETUP)).toBe(6.5);
    expect(
      textWidthInches(
        setup({ size: "legal", orientation: "landscape", margins: margins(1, 2, 1, 2) }),
      ),
    ).toBe(10);
    expect(textWidthInches(setup({ pageless: true }))).toBe(PAGELESS_TEXT_WIDTH_PX / 96);
  });
});

describe("pageCount", () => {
  it("counts whole pages of text, at least one", () => {
    const box = pageBox(DEFAULT_PAGE_SETUP);
    expect(pageCount(0, box)).toBe(1);
    expect(pageCount(864, box)).toBe(1);
    // Half a pixel over is rounding, not a new page.
    expect(pageCount(864.4, box)).toBe(1);
    expect(pageCount(865, box)).toBe(2);
    expect(pageCount(864 * 3, box)).toBe(3);
    expect(pageCount(Number.NaN, box)).toBe(1);
  });
});

describe("pageTextGap", () => {
  it("runs from one page's text to the next: the foot margin, the desk between, the head margin", () => {
    expect(PAGE_GAP_PX).toBe(12);
    expect(pageTextGap(pageBox(DEFAULT_PAGE_SETUP))).toBe(96 + 12 + 96);
    expect(pageTextGap(pageBox(setup({ margins: margins(0.5, 1, 2, 1) })))).toBe(192 + 12 + 48);
  });
});

describe("parsePageSetup", () => {
  it("reads a stored setup as it is", () => {
    const stored = {
      size: "a4",
      orientation: "landscape",
      margins: margins(0.5, 0.75, 1, 1.25),
      pageless: true,
    };
    expect(parsePageSetup(stored)).toEqual(stored);
  });

  it("gives the default for anything that isn't one", () => {
    for (const value of [null, undefined, "letter", 3, [], {}])
      expect(parsePageSetup(value)).toEqual(DEFAULT_PAGE_SETUP);
  });

  it("keeps what's right and defaults what isn't, field by field", () => {
    expect(
      parsePageSetup({
        size: "tabloid",
        orientation: "landscape",
        margins: margins(2, 2, 2, 2),
        pageless: "yes",
      }),
    ).toEqual({
      size: "letter",
      orientation: "landscape",
      margins: margins(2, 2, 2, 2),
      pageless: false,
    });
    expect(
      parsePageSetup({
        size: "legal",
        orientation: "upside down",
        margins: { top: 0.1, right: "2", bottom: 5, left: 1.5 },
      }),
    ).toEqual({
      size: "legal",
      orientation: "portrait",
      margins: margins(1, 1, 1, 1.5),
      pageless: false,
    });
  });

  it("gives 1-inch margins when the ones stored leave less than an inch of text", () => {
    expect(parsePageSetup({ ...DEFAULT_PAGE_SETUP, margins: margins(1, 4, 1, 4) }).margins).toEqual(
      margins(1, 1, 1, 1),
    );
    expect(
      parsePageSetup({
        ...DEFAULT_PAGE_SETUP,
        orientation: "landscape",
        margins: margins(4, 1, 4, 1),
      }).margins,
    ).toEqual(margins(1, 1, 1, 1));
  });
});

describe("the page setup dialog's checks", () => {
  it("reads a margin as typed, in inches", () => {
    expect(parseMargin("1.5")).toBe(1.5);
    expect(parseMargin(" 2 ")).toBe(2);
    expect(parseMargin(".75")).toBe(0.75);
    expect(parseMargin("1.5 in")).toBe(1.5);
    expect(parseMargin('1"')).toBe(1);
    // To the hundredth of an inch, as Google Docs.
    expect(parseMargin("1.234")).toBe(1.23);
    expect(parseMargin("")).toBeNull();
    expect(parseMargin("one")).toBeNull();
    expect(parseMargin("1.5cm")).toBeNull();
    expect(parseMargin("-1")).toBeNull();
  });

  it("says what's wrong with a margin", () => {
    expect(marginProblem(1)).toBeNull();
    expect(marginProblem(0.25)).toBeNull();
    expect(marginProblem(4)).toBeNull();
    expect(marginProblem(0.2)).toBe("Enter 0.25 to 4 inches.");
    expect(marginProblem(4.01)).toBe("Enter 0.25 to 4 inches.");
    expect(marginProblem(null)).toBe("Enter 0.25 to 4 inches.");
  });

  it("says when the margins leave less than an inch of text", () => {
    expect(pageSetupProblem(DEFAULT_PAGE_SETUP)).toBeNull();
    expect(pageSetupProblem(setup({ margins: margins(1, 3.75, 1, 3.75) }))).toBeNull();
    expect(pageSetupProblem(setup({ margins: margins(1, 3.8, 1, 3.75) }))).toBe(
      "The left and right margins leave less than an inch for the text.",
    );
    expect(
      pageSetupProblem(setup({ orientation: "landscape", margins: margins(4, 1, 3.75, 1) })),
    ).toBe("The top and bottom margins leave less than an inch for the text.");
    // Pageless has no page to fit, but the margins are kept for when the pages come back.
    expect(pageSetupProblem(setup({ pageless: true, margins: margins(1, 3.8, 1, 3.75) }))).toBe(
      "The left and right margins leave less than an inch for the text.",
    );
  });
});
