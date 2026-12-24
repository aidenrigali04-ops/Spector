import { describe, expect, it } from "vitest";
import { ARTICLES } from "../site/help/articles";
import { GROUPS } from "../site/help/cards";
import { helpHref } from "./help-link";

describe("Help, from a page of the app", () => {
  it.each([
    ["/invoices", "/help#invoices"],
    ["/invoices/time", "/help#invoices"],
    ["/matters/5eed0000/file", "/help#clients"],
    ["/docs/5eed0000", "/help#documents"],
    ["/meetings", "/help#calendar"],
    ["/settings/cover", "/help#start"],
    ["/dashboard", "/help"],
    ["/", "/help"],
    [null, "/help"],
  ])("%s opens %s", (from, to) => {
    expect(helpHref(from)).toBe(to);
  });

  it("only opens at a subject the page has", () => {
    for (const page of ["clients", "docs", "agreements", "invoices", "calendar", "checks", "settings"]) {
      const subject = helpHref(`/${page}`).split("#")[1]!;
      expect(Object.keys(GROUPS)).toContain(subject);
      expect(ARTICLES.some((a) => a.group === subject)).toBe(true);
    }
  });
});
