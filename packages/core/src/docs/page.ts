/*
 * A document's page setup, as Google Docs' File > Page setup: the paper (Letter, Legal or A4), its
 * orientation, the four margins in inches, and Pageless. Stored on the document as `page_setup`
 * (the database checks the same rules), drawn at 96 pixels an inch as browsers and Google Docs do.
 * Plain values and arithmetic, so the page, the ruler and the dialog only draw them.
 */

export type PaperSize = "letter" | "legal" | "a4";
export type PageOrientation = "portrait" | "landscape";
export type MarginSide = "top" | "right" | "bottom" | "left";
export type PageMargins = Record<MarginSide, number>;

export interface PageSetup {
  size: PaperSize;
  orientation: PageOrientation;
  /** In inches. */
  margins: PageMargins;
  /** No page breaks; the text as wide as the window allows, up to PAGELESS_TEXT_WIDTH_PX. */
  pageless: boolean;
}

/** The paper, upright, in inches. */
export const PAPER_SIZES: Record<PaperSize, { label: string; width: number; height: number }> = {
  letter: { label: "Letter", width: 8.5, height: 11 },
  legal: { label: "Legal", width: 8.5, height: 14 },
  a4: { label: "A4", width: 8.27, height: 11.69 },
};
export const PAPER_SIZE_IDS = ["letter", "legal", "a4"] as const satisfies readonly PaperSize[];

/** The dialog's order, as Google Docs': top, bottom, left, right. */
export const MARGIN_SIDES = [
  "top",
  "bottom",
  "left",
  "right",
] as const satisfies readonly MarginSide[];

export const DEFAULT_PAGE_SETUP: PageSetup = {
  size: "letter",
  orientation: "portrait",
  margins: { top: 1, right: 1, bottom: 1, left: 1 },
  pageless: false,
};

export const PX_PER_INCH = 96;
export const MIN_MARGIN = 0.25;
export const MAX_MARGIN = 4;
/** The least text a page keeps across and down, in inches. */
export const MIN_TEXT = 1;
/**
 * How wide pageless text gets, in pixels: Google Docs caps it too, so a line stays readable on a wide
 * screen. Ten inches, the text of Legal on its side with 2-inch margins.
 */
export const PAGELESS_TEXT_WIDTH_PX = 960;

/** Inches, without the float's dust (8.27 − 2 is 6.27, not 6.2699999). */
const tidy = (inches: number) => Math.round(inches * 1e6) / 1e6;
/** Inches as pixels, to the hundredth. */
const px = (inches: number) => Math.round(inches * PX_PER_INCH * 100) / 100;

/** The paper as it's turned, in inches. */
export function pageInches(setup: Pick<PageSetup, "size" | "orientation">): {
  width: number;
  height: number;
} {
  const { width, height } = PAPER_SIZES[setup.size];
  return setup.orientation === "landscape" ? { width: height, height: width } : { width, height };
}

/** The page in pixels at 96 dpi: its size, its margins, and the text between them. */
export interface PageBox {
  widthPx: number;
  heightPx: number;
  margins: PageMargins;
  textWidthPx: number;
  textHeightPx: number;
}

export function pageBox(setup: PageSetup): PageBox {
  const { width, height } = pageInches(setup);
  const { top, right, bottom, left } = setup.margins;
  return {
    widthPx: px(width),
    heightPx: px(height),
    margins: { top: px(top), right: px(right), bottom: px(bottom), left: px(left) },
    textWidthPx: px(tidy(width - left - right)),
    textHeightPx: px(tidy(height - top - bottom)),
  };
}

/** How wide the text is, in inches: between the margins, or pageless's cap. */
export function textWidthInches(setup: PageSetup): number {
  if (setup.pageless) return PAGELESS_TEXT_WIDTH_PX / PX_PER_INCH;
  const { width } = pageInches(setup);
  return tidy(width - setup.margins.left - setup.margins.right);
}

/** How many pages text this tall (in pixels at 100%) takes: whole pages, at least one. */
export function pageCount(textHeightPx: number, box: PageBox): number {
  if (!Number.isFinite(textHeightPx) || textHeightPx <= 0 || !(box.textHeightPx > 0)) return 1;
  // Half a pixel is rounding in the layout, not a line on the next page.
  return Math.max(1, Math.ceil((textHeightPx - 0.5) / box.textHeightPx));
}

/** The desk between two pages on the paged view, in pixels at 100%, as Google Docs' print layout leaves. */
export const PAGE_GAP_PX = 12;

/** From one page's text to the next page's: its foot margin, the desk between the sheets, the head margin. */
export function pageTextGap(box: PageBox): number {
  return box.margins.bottom + PAGE_GAP_PX + box.margins.top;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const fitsMargin = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value) && value >= MIN_MARGIN && value <= MAX_MARGIN;

/** Whether the margins leave an inch of text across and down this paper. */
function roomFor(setup: Pick<PageSetup, "size" | "orientation" | "margins">): {
  across: boolean;
  down: boolean;
} {
  const { width, height } = pageInches(setup);
  const { top, right, bottom, left } = setup.margins;
  return {
    across: tidy(width - left - right) >= MIN_TEXT,
    down: tidy(height - top - bottom) >= MIN_TEXT,
  };
}

/**
 * A stored setup, as the editor uses it. What's right is kept and what isn't is the default, field by
 * field; margins that leave less than an inch of text are the default margins.
 */
export function parsePageSetup(value: unknown): PageSetup {
  if (!isRecord(value))
    return { ...DEFAULT_PAGE_SETUP, margins: { ...DEFAULT_PAGE_SETUP.margins } };
  const size = (PAPER_SIZE_IDS as readonly unknown[]).includes(value.size)
    ? (value.size as PaperSize)
    : DEFAULT_PAGE_SETUP.size;
  const orientation = value.orientation === "landscape" ? "landscape" : "portrait";
  const stored = isRecord(value.margins) ? value.margins : {};
  const margins = { ...DEFAULT_PAGE_SETUP.margins };
  for (const side of MARGIN_SIDES) {
    const m = stored[side];
    if (fitsMargin(m)) margins[side] = m;
  }
  const room = roomFor({ size, orientation, margins });
  return {
    size,
    orientation,
    margins: room.across && room.down ? margins : { ...DEFAULT_PAGE_SETUP.margins },
    pageless: value.pageless === true,
  };
}

/* ───────────────────────────── the dialog's checks ───────────────────────────── */

/** A margin as typed ("1.5", ".75", "1.5 in", '1"'), to the hundredth of an inch; null if it isn't one. */
export function parseMargin(text: string): number | null {
  const m = /^\s*(\d+(?:\.\d*)?|\.\d+)\s*(?:in|inch|inches|")?\s*$/i.exec(text);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
}

/** What's wrong with a margin, or null. */
export function marginProblem(inches: number | null): string | null {
  return inches !== null && fitsMargin(inches)
    ? null
    : `Enter ${MIN_MARGIN} to ${MAX_MARGIN} inches.`;
}

/** What's wrong with the margins together, or null: each must leave an inch of text across and down. */
export function pageSetupProblem(setup: PageSetup): string | null {
  const room = roomFor(setup);
  if (!room.across) return "The left and right margins leave less than an inch for the text.";
  if (!room.down) return "The top and bottom margins leave less than an inch for the text.";
  return null;
}
