import {
  DEFAULT_PAGE_SETUP,
  MENUS,
  PAGELESS_TEXT_WIDTH_PX,
  pageBox,
  type PageBox,
} from "@spector/core/docs";
import { clsx } from "clsx";
import { ProductLogo } from "../brand/logos";
import { Skeleton } from "../ui";
import { RulerTrack } from "./ruler-track";

/*
 * Where a document is written, as in Google Docs: a white page the size its page setup says (US
 * Letter, 8.5 by 11 inches at 96 dpi, with 1-inch margins, unless set otherwise), lifted a little
 * off the app's neutral desk and centred on it, with the ruler above it. The text flows on one long
 * page; a dashed line marks where each page's text ends, and the page is always a whole number of
 * pages tall. Pageless has no page breaks or ruler: the page is the desk's width, its text up to
 * PAGELESS_TEXT_WIDTH_PX across. Where there isn't room for the whole width, the page takes what
 * there is and its margins shrink, as Google Docs does on a phone. The zoom scales the whole page;
 * one wider than the desk scrolls sideways. These are plain parts with no state, so the route's
 * loading skeleton (on the server) and the editor (in the browser) draw the same page and chrome.
 */

/** A page set up as a new document is: Letter, upright, 1-inch margins. */
export const LETTER_BOX = pageBox(DEFAULT_PAGE_SETUP);
/** The desk's padding either side of the page on a wide screen: what Fit leaves. */
export const DESK_PADDING = 64;
/** The desk's width from which the page is drawn whole (the `@min-[880px]/doc` below). */
export const WHOLE_PAGE_WIDTH = 880;

/** The desk around the page. It scrolls; the title bar and toolbar above it stay. Pageless, it's the page's white. */
export function DocCanvas({
  children,
  ref,
  pageless = false,
}: {
  children: React.ReactNode;
  ref?: React.Ref<HTMLDivElement>;
  pageless?: boolean;
}) {
  return (
    <div
      ref={ref}
      data-doc-desk=""
      className={clsx(
        "scroll-quiet @container/doc min-h-0 min-w-0 flex-1 overflow-auto",
        pageless ? "bg-paper" : "bg-desk",
      )}
    >
      <div className="flex min-h-full justify-center-safe px-3 py-3 @min-[880px]/doc:px-8 @min-[880px]/doc:py-5">
        {children}
      </div>
    </div>
  );
}

/** The ruler and the page under it, as one column on the desk: it scrolls sideways as one. */
export function DocColumn({
  children,
  pageless = false,
}: {
  children: React.ReactNode;
  pageless?: boolean;
}) {
  return (
    <div
      className={clsx(
        "flex w-full shrink-0 flex-col items-center",
        !pageless && "@min-[880px]/doc:w-auto",
      )}
    >
      {children}
    </div>
  );
}

/**
 * The page itself, at the zoom asked for: as wide as the page setup's paper, with its margins, and
 * `pages` pages tall. In a narrow window it's the window's width with small margins. Its first child
 * is the text; the page breaks are drawn over it.
 */
export function DocSheet({
  children,
  className,
  zoom = 1,
  box = LETTER_BOX,
  pageless = false,
  pages = 1,
  ref,
}: {
  children: React.ReactNode;
  className?: string;
  zoom?: number;
  box?: PageBox;
  pageless?: boolean;
  pages?: number;
  ref?: React.Ref<HTMLDivElement>;
}) {
  const { margins } = box;
  const vars = {
    "--page-w": `${box.widthPx}px`,
    "--page-h": `${margins.top + pages * box.textHeightPx + margins.bottom}px`,
    "--page-text-h": `${pageless ? LETTER_BOX.textHeightPx : box.textHeightPx}px`,
    "--page-mt": `${margins.top}px`,
    "--page-mr": `${margins.right}px`,
    "--page-mb": `${margins.bottom}px`,
    "--page-ml": `${margins.left}px`,
    "--pageless-w": `${PAGELESS_TEXT_WIDTH_PX}px`,
  } as React.CSSProperties;
  return (
    <div
      ref={ref}
      className={clsx(
        "relative h-fit w-full max-w-[816px] shrink-0 bg-paper px-6 py-8",
        // The page's height changes whenever the text gains or loses a page, and a custom property
        // passes down to everything inside: the text doesn't take it, so a page more restyles the
        // sheet, not every paragraph of a long document.
        "[&>*]:[--page-h:initial]",
        pageless
          ? "@min-[880px]/doc:max-w-none @min-[880px]/doc:px-12 @min-[880px]/doc:py-10 @min-[880px]/doc:[&>[data-doc-text]]:mx-auto @min-[880px]/doc:[&>[data-doc-text]]:max-w-[var(--pageless-w)]"
          : clsx(
              "shadow-raise ring-1 ring-line",
              "@min-[880px]/doc:min-h-[var(--page-h)] @min-[880px]/doc:w-[var(--page-w)] @min-[880px]/doc:max-w-none",
              "@min-[880px]/doc:pt-[var(--page-mt)] @min-[880px]/doc:pr-[var(--page-mr)] @min-[880px]/doc:pb-[var(--page-mb)] @min-[880px]/doc:pl-[var(--page-ml)]",
            ),
        className,
      )}
      style={zoom === 1 ? vars : { ...vars, zoom }}
    >
      {children}
      {pageless ? null : <PageBreaks box={box} pages={pages} />}
    </div>
  );
}

/** A dashed line across the page where each page's text ends, as print layout shows them. Only where the page has its own width. */
function PageBreaks({ box, pages }: { box: PageBox; pages: number }) {
  return Array.from({ length: Math.max(0, pages - 1) }, (_, i) => (
    <div
      key={i}
      aria-hidden
      data-page-end=""
      className="pointer-events-none absolute inset-x-0 hidden border-t border-dashed border-line-ink @min-[880px]/doc:block"
      style={{ top: box.margins.top + (i + 1) * box.textHeightPx }}
    />
  ));
}

/** Lines of text while the editor loads: a heading, then paragraphs of ragged lines. */
export function DocBodySkeleton() {
  const paragraphs = [
    ["w-full", "w-full", "w-11/12", "w-2/3"],
    ["w-full", "w-full", "w-full", "w-5/6", "w-1/2"],
    ["w-full", "w-11/12", "w-3/4"],
  ];
  return (
    <div aria-hidden className="flex flex-col gap-6">
      <Skeleton className="h-6 w-1/2" />
      {paragraphs.map((lines, p) => (
        <div key={p} className="flex flex-col gap-2.5">
          {lines.map((w, i) => (
            <Skeleton key={i} className={clsx("h-3.5", w)} />
          ))}
        </div>
      ))}
    </div>
  );
}

/** The title bar's height and place, shared with the real one so nothing moves when it loads. */
export const TITLE_BAR = "flex h-14 shrink-0 items-center gap-2 bg-paper pr-3 pl-2 md:pr-4";

/** The menus' band under the title bar, the menus lined up with the title, as in Google Docs. */
export const MENUBAR = "-mt-2.5 flex h-8 shrink-0 items-center bg-paper pr-3 pl-[54px] md:pr-4";

/** The menus' place while the page loads: their names, not working yet. */
export function MenubarSkeleton() {
  return (
    <div aria-hidden className={MENUBAR}>
      <div className="flex items-center gap-0.5">
        {MENUS.map((menu) => (
          <span key={menu.id} className="px-2 text-sm text-faint">
            {menu.label}
          </span>
        ))}
      </div>
    </div>
  );
}

/** The toolbar's band under the title bar, and the rounded bar in it, as in Google Docs. */
export const TOOLBAR_STRIP = "shrink-0 border-b border-line bg-paper px-2 pb-2 md:px-3";
export const TOOLBAR_PILL = "flex h-10 min-w-0 items-center rounded-lg bg-surface px-1.5";

/** The toolbar's place while it loads. */
export function DocToolbarSkeleton() {
  return (
    <div className={TOOLBAR_STRIP}>
      <div aria-hidden className={TOOLBAR_PILL} />
    </div>
  );
}

/** A document's shape while it loads: the title bar, menus and toolbar, then the page with lines of text on it. */
export function DocSkeleton() {
  return (
    <div aria-busy="true" className="flex min-h-0 flex-1 flex-col">
      <span role="status" className="sr-only">
        Loading
      </span>
      <div className={TITLE_BAR}>
        <span className="flex size-10 items-center justify-center">
          <ProductLogo product="docs" size={28} />
        </span>
        <Skeleton className="h-5 w-64" />
        <Skeleton className="ml-1 size-5" />
        <Skeleton className="ml-2 h-6 w-40 rounded-sm" />
      </div>
      <MenubarSkeleton />
      <DocToolbarSkeleton />
      <DocCanvas>
        <DocColumn>
          <DocSheet>
            <DocBodySkeleton />
          </DocSheet>
          <RulerTrack box={LETTER_BOX} scale={1} />
        </DocColumn>
      </DocCanvas>
    </div>
  );
}
