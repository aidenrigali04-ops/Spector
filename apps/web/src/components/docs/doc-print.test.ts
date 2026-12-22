import { DEFAULT_PAGE_SETUP } from "@spector/core/docs";
import { describe, expect, it } from "vitest";
import { printCss } from "./doc-print";

const PAGED = ':root:has([data-doc-text] [data-paged="true"])';

describe("the print stylesheet", () => {
  it("prints the pages as drawn: the paper with no margin of its own, the desk between pages taken out", () => {
    const css = printCss({ ...DEFAULT_PAGE_SETUP, size: "legal", orientation: "landscape" });
    expect(css).toContain("@page spector-pages { size: 14in 8.5in; margin: 0; }");
    expect(css).toContain(`${PAGED} [data-doc-sheet] {\n  page: spector-pages;`);
    expect(css).toContain("top: var(--print-top) !important; height: 815px !important;");
    expect(css).toContain(`${PAGED} [data-doc-text] div[data-page-gap] { display: block !important; margin-bottom: -12px !important; }`);
    expect(css).toContain(`${PAGED} [data-doc-sheet] [data-page-notes] { display: block !important;`);
    expect(css).toContain(`${PAGED} [data-doc-sheet] [data-footnote-list] { display: none !important; }`);
  });

  it("leaves the chrome and the highlights off, and suggestions out", () => {
    const css = printCss(DEFAULT_PAGE_SETUP);
    expect(css).toContain("body *:not(:has([data-doc-sheet])):not([data-doc-sheet]):not([data-doc-sheet] *) { display: none !important; }");
    expect(css).toContain("[data-comment] { background: none !important;");
    expect(css).toContain("ins[data-suggestion] { display: none !important; }");
    expect(css).toContain("--ink: #0a0e18 !important;");
  });

  it("lets the browser make the pages on the document's margins when it isn't drawn on pages", () => {
    const css = printCss({ ...DEFAULT_PAGE_SETUP, margins: { top: 0.5, right: 1, bottom: 0.75, left: 1.25 } });
    expect(css).toContain("@page { size: 8.5in 11in; margin: 0.5in 1in 0.75in 1.25in; }");
    expect(css).toContain(':root:not(:has([data-doc-text] [data-paged="true"])) [data-doc-sheet] { width: auto !important;');
  });
});
