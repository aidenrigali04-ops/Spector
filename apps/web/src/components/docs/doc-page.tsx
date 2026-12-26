import {
  DEFAULT_PAGE_SETUP,
  HEADER_EDGE_PX,
  MENUS,
  PAGE_GAP_PX,
  PAGELESS_TEXT_WIDTH_PX,
  pageBox,
  type DocJSON,
  type HeaderFooterKind,
  type PageBox,
  type PageFrame,
} from "@spector/core/docs";
import { clsx } from "clsx";
import { memo } from "react";
import { ProductLogo } from "../brand/logos";
import { Skeleton } from "../ui";
import { RulerTrack } from "./ruler-track";

/*
 * Where a document is written, as in Google Docs: white pages the size its page setup says (US
 * Letter, 8.5 by 11 inches at 96 dpi, with 1-inch margins, unless set otherwise), lifted a little
 * off the app's neutral desk and centred on it, with the ruler above them. Each page is its own
 * sheet, the desk showing between them: the text is laid out on them by the editor
 * (extensions/page-layout.ts), which says how many there are, and the sheets are drawn behind it.
 * Pageless has no pages or ruler: the page is the desk's width, its text up to
 * PAGELESS_TEXT_WIDTH_PX across. Where there isn't room for the whole width, the page takes what
 * there is and its margins shrink, as Google Docs does on a phone, with no pages. The zoom scales the
 * whole page; one wider than the desk scrolls sideways. These are plain parts with no state, so the
 * route's loading skeleton (on the server) and the editor (in the browser) draw the same page and
 * chrome.
 */

/** A page set up as a new document is: Letter, upright, 1-inch margins. */
export const LETTER_BOX = pageBox(DEFAULT_PAGE_SETUP);
/** The desk's padding either side of the page on a wide screen: what Fit leaves. */
export const DESK_PADDING = 64;
/** The desk's width from which the page is drawn whole (the `@min-[880px]/doc` below). */
export const WHOLE_PAGE_WIDTH = 880;

/**
 * The desk around the page. It scrolls; the title bar and toolbar above it stay. Pageless, it's the page's white.
 * Its scroll padding is the ruler's height, which lies over its top: what scrolls into view stops under it.
 * The browser's scroll anchoring is off on it: the page layout moves the text by gaps of its own, hiding
 * some while it measures a block, and keeps the caret in view itself (extensions/page-layout.ts).
 * Anchoring would move the desk for those gaps too, and take the caret back out of view.
 */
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
        "scroll-quiet @container/doc min-h-0 min-w-0 flex-1 overflow-auto [overflow-anchor:none]",
        pageless ? "bg-paper" : "scroll-pt-12 bg-desk max-sm:bg-paper",
      )}
    >
      {/* On a phone the text runs the screen's width, with no sheet around it. */}
      <div className="flex min-h-full justify-center-safe px-3 py-3 max-sm:p-0 @min-[880px]/doc:px-8 @min-[880px]/doc:py-5">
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

/** What the pages draw over and under their text: page 1's header and footer, and every other page's. */
export interface SheetHeaders {
  first: Record<HeaderFooterKind, React.ReactNode>;
  rest: Record<HeaderFooterKind, React.ReactNode>;
  /** The one being edited in place: its page draws the editor instead. */
  editing: { page: number; kind: HeaderFooterKind } | null;
  /** False until the text has been laid out once: the last page so far isn't the last, and has text at its foot. */
  lastFooter: boolean;
}

/**
 * The pages, at the zoom asked for: as wide as the page setup's paper, with its margins, `pages`
 * sheets tall with the desk between them. While the layout is still going (`laidOut` false), the
 * text below the last laid-out page is on one more sheet that runs to its end. In a narrow window
 * it's one sheet the window's width with small margins. Its first child is the text; the sheets are
 * drawn behind it, each with its header and footer. `frame`: where page 1's text is, when its header
 * takes more room than the margin.
 */
export function DocSheet({
  children,
  className,
  zoom = 1,
  box = LETTER_BOX,
  pageless = false,
  pages = 1,
  laidOut = true,
  frame,
  headers,
  style,
  ...props
}: Omit<React.ComponentProps<"div">, "children"> & {
  children: React.ReactNode;
  zoom?: number;
  box?: PageBox;
  pageless?: boolean;
  pages?: number;
  laidOut?: boolean;
  frame?: PageFrame;
  headers?: SheetHeaders | null;
}) {
  const { margins } = box;
  const vars = {
    "--page-w": `${box.widthPx}px`,
    "--page-h": `${pages * box.heightPx + (pages - 1) * PAGE_GAP_PX}px`,
    "--page-text-h": `${pageless ? LETTER_BOX.textHeightPx : (frame?.first.textHeight ?? box.textHeightPx)}px`,
    "--page-mt": `${frame?.first.top ?? margins.top}px`,
    "--page-mr": `${margins.right}px`,
    "--page-mb": `${margins.bottom}px`,
    "--page-ml": `${margins.left}px`,
    "--pageless-w": `${PAGELESS_TEXT_WIDTH_PX}px`,
    "--doc-page-count": JSON.stringify(String(pages)),
    ...style,
  } as React.CSSProperties;
  return (
    <div
      {...props}
      data-doc-sheet=""
      className={clsx(
        // Its own stacking context, so the sheets drawn behind the text stay in front of the desk.
        "relative isolate h-fit w-full max-w-[816px] shrink-0 bg-paper px-6 py-8",
        // The pages' height changes whenever the text gains or loses a page, and a custom property
        // passes down to everything inside: the text doesn't take it, so a page more restyles the
        // sheet, not every paragraph of a long document.
        "[&>*]:[--page-h:initial]",
        // So for the page count, which only the sheets' headers and footers draw.
        "[&>[data-doc-text]]:[--doc-page-count:initial]",
        pageless
          ? "@min-[880px]/doc:max-w-none @min-[880px]/doc:px-12 @min-[880px]/doc:py-10 @min-[880px]/doc:[&>[data-doc-text]]:mx-auto @min-[880px]/doc:[&>[data-doc-text]]:max-w-[var(--pageless-w)]"
          : clsx(
              "shadow-raise ring-1 ring-line max-sm:shadow-none max-sm:ring-0 max-sm:px-5 max-sm:py-5",
              // Wide enough for whole pages: each page is its own sheet, behind the text.
              "@min-[880px]/doc:bg-transparent @min-[880px]/doc:shadow-none @min-[880px]/doc:ring-0",
              "@min-[880px]/doc:min-h-[var(--page-h)] @min-[880px]/doc:w-[var(--page-w)] @min-[880px]/doc:max-w-none",
              "@min-[880px]/doc:pt-[var(--page-mt)] @min-[880px]/doc:pr-[var(--page-mr)] @min-[880px]/doc:pb-[var(--page-mb)] @min-[880px]/doc:pl-[var(--page-ml)]",
            ),
        className,
      )}
      style={zoom === 1 ? vars : { ...vars, zoom }}
    >
      {children}
      {pageless ? null : (
        <Sheets
          box={box}
          pages={pages}
          more={!laidOut}
          frame={frame ?? null}
          headers={headers ?? null}
        />
      )}
    </div>
  );
}

/** A sheet behind the text: white, lifted off the desk. Only where the page has its own width. */
const SHEET =
  "pointer-events-none absolute inset-x-0 -z-10 hidden bg-paper shadow-raise ring-1 ring-line @min-[880px]/doc:block";

/**
 * Each page's sheet, the desk between them. `more`: the text past the last laid-out page isn't on
 * pages yet, so that page's sheet runs on to the end, with no gap the text could cross.
 */
function Sheets({
  box,
  pages,
  more,
  frame,
  headers,
}: {
  box: PageBox;
  pages: number;
  more: boolean;
  frame: PageFrame | null;
  headers: SheetHeaders | null;
}) {
  const step = box.heightPx + PAGE_GAP_PX;
  /** A header's or footer's room: from half an inch inside the page's edge to its text. */
  const room = (toText: number | undefined) =>
    toText === undefined ? undefined : Math.max(0, toText - HEADER_EDGE_PX);
  const last = Math.max(1, pages) - 1;
  return (
    <>
      {Array.from({ length: last + 1 }, (_, i) => {
        const own = i === 0 ? headers?.first : headers?.rest;
        const text = i === 0 ? frame?.first : frame?.rest;
        const editing = headers?.editing?.page === i ? headers.editing.kind : null;
        return (
          <Sheet
            key={i}
            index={i}
            top={i * step}
            height={box.heightPx}
            header={editing === "header" ? null : own?.header}
            footer={
              editing === "footer" || (i === last && !headers?.lastFooter) ? null : own?.footer
            }
            headerRoom={room(text?.top)}
            footerRoom={room(text?.bottom)}
          />
        );
      })}
      {more ? <div aria-hidden className={SHEET} style={{ top: last * step, bottom: 0 }} /> : null}
    </>
  );
}

/**
 * One page's sheet, its header half an inch from its top edge and its footer half an inch from its
 * bottom, each cut where the page's text starts: one too tall for its page never runs over the text or
 * the next page. The header's elements are the same for every page; its page number is the sheet's
 * own, from a variable (PAGE_FIELD), and the page count the document's, so a page more redraws no sheet
 * but its own.
 */
const Sheet = memo(function Sheet({
  index,
  top,
  height,
  header,
  footer,
  headerRoom,
  footerRoom,
}: {
  index: number;
  top: number;
  height: number;
  header?: React.ReactNode;
  footer?: React.ReactNode;
  headerRoom?: number;
  footerRoom?: number;
}) {
  return (
    <div
      aria-hidden
      data-page=""
      className={SHEET}
      // Printed, the pages follow each other with no desk between them (doc-print.tsx).
      style={{ top, height, ...pageNumberStyle(index), ["--print-top" as string]: `${index * height}px` }}
    >
      {header ? (
        <div
          data-page-header=""
          className={clsx(
            HEADER_FOOTER_TEXT,
            "absolute right-[var(--page-mr)] left-[var(--page-ml)] overflow-y-clip",
          )}
          style={{ top: HEADER_EDGE_PX, maxHeight: headerRoom }}
        >
          {header}
        </div>
      ) : null}
      {footer ? (
        <div
          data-page-footer=""
          className={clsx(
            HEADER_FOOTER_TEXT,
            "absolute right-[var(--page-mr)] left-[var(--page-ml)] overflow-y-clip",
          )}
          style={{ bottom: HEADER_EDGE_PX, maxHeight: footerRoom }}
        >
          {footer}
        </div>
      ) : null}
    </div>
  );
});

/**
 * A header's or footer's type: Normal text's, as the page's variables say, its lines with no space
 * between them, its letters never joined (ProseMirror's rule for text being edited). The same where
 * it's drawn, measured and edited, so nothing moves between them. On screen only: printed, the
 * browser makes its own pages.
 */
export const HEADER_FOOTER_TEXT =
  "leading-[1.5] wrap-break-word whitespace-break-spaces outline-none [font-feature-settings:'liga'_0] [font-variant-ligatures:none] [font-family:var(--doc-style-normal-font)] [font-size:var(--doc-style-normal-size)] [font-weight:var(--doc-style-normal-weight)] [font-style:var(--doc-style-normal-style)] [color:var(--doc-style-normal-color)] print:hidden [&_[data-link]]:text-cta-ink [&_[data-link]]:underline [&_a]:text-cta-ink [&_a]:underline [&_p]:m-0";

/**
 * The page number and the page count, drawn from variables: the page's number is set on its sheet
 * and the count on them all, so neither is in the header's content. Plain declarations, not before:
 * utilities, as the text's labels are (doc-body.tsx).
 */
export const PAGE_FIELD = {
  pageNumber: "[&::before]:[content:var(--doc-page-number,'1')]",
  pageCount: "[&::before]:[content:var(--doc-page-count,'1')]",
} as const;

/** Page `index`'s number (from 0), as its fields draw it. */
export const pageNumberStyle = (index: number) =>
  ({ "--doc-page-number": JSON.stringify(String(index + 1)) }) as React.CSSProperties;

/** A header or footer as it's drawn on every page it's on: what its editor shows, not to edit. */
export function HeaderFooterText({ content }: { content: DocJSON }) {
  return content.content?.map((paragraph, i) => (
    <p key={i} style={{ textAlign: paragraph.attrs?.textAlign as "center" | "right" | undefined }}>
      {paragraph.content?.length ? (
        paragraph.content.map((node, k) => <HeaderInline key={k} node={node} />)
      ) : (
        <br />
      )}
    </p>
  ));
}

function HeaderInline({ node }: { node: DocJSON }) {
  const field = node.type === "pageNumber" || node.type === "pageCount" ? node.type : null;
  let drawn: React.ReactNode = field ? (
    <span data-page-field={field} className={PAGE_FIELD[field]} />
  ) : (
    node.text
  );
  for (const mark of node.marks ?? []) {
    if (mark.type === "bold") drawn = <strong>{drawn}</strong>;
    else if (mark.type === "italic") drawn = <em>{drawn}</em>;
    else if (mark.type === "underline") drawn = <u>{drawn}</u>;
    // Not a link to follow here: the sheet isn't reached by the pointer or the keyboard.
    else if (mark.type === "link") drawn = <span data-link="">{drawn}</span>;
  }
  return drawn;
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
// On a phone the menus and the toolbar give way (phone-menu.tsx), and the title bar takes their line under it.
export const TITLE_BAR =
  "flex h-14 shrink-0 items-center gap-2 bg-paper pr-3 pl-2 md:pr-4 max-sm:gap-1 max-sm:border-b max-sm:border-line max-sm:pr-1";

/** The menus' band under the title bar, the menus lined up with the title, as in Google Docs. */
export const MENUBAR = "-mt-2.5 flex h-8 shrink-0 items-center bg-paper pr-3 pl-[54px] md:pr-4 max-sm:hidden";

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
export const TOOLBAR_STRIP = "shrink-0 border-b border-line bg-paper px-2 pb-2 md:px-3 max-sm:hidden";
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
