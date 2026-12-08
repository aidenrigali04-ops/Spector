import { describe, expect, it } from "vitest";
import { findStyleViolations } from "./style";

describe("findStyleViolations: the owner's answer style, in code", () => {
  it("passes plain prose, lead-ins ending in a colon, one item per line, and numbered steps", () => {
    const plain = [
      "The lease ends on 31 March 2027.",
      "",
      "What's in it:",
      "Term: three years from 1 April 2024.",
      "Rent: due on the first of each month.",
      "",
      "1. Send the notice.",
      "2. Calendar the reply date.",
      "",
      "Decide whether to renew before 1 January 2027. Pages 309-31 are cited. *Roe* is named in italics.",
    ].join("\n");
    expect(findStyleViolations(plain)).toEqual([]);
  });

  it("flags a dash, bullet or asterisk at the start of a line", () => {
    for (const line of ["- one", "  * two", "+ three", "• four", "– five", "— six"]) {
      expect(findStyleViolations(`Intro.\n${line}`)).toContainEqual(expect.objectContaining({ rule: "line_marker" }));
    }
  });

  it("flags an em dash or en dash anywhere", () => {
    expect(findStyleViolations("The rent is due — on the first.")).toEqual([{ rule: "em_or_en_dash", text: "—" }]);
    expect(findStyleViolations("Pages 309–31.")).toEqual([{ rule: "em_or_en_dash", text: "–" }]);
  });

  it("flags a markdown heading", () => {
    expect(findStyleViolations("## Summary\nThe lease ends in 2027.")).toEqual([{ rule: "heading", text: "## " }]);
    expect(findStyleViolations("Issue #2 is open.")).toEqual([]);
  });

  it('flags "good law", in any case', () => {
    expect(findStyleViolations("Roe is no longer Good Law.")).toEqual([{ rule: "good_law", text: "Good Law" }]);
  });

  it("flags bold, and emoji or symbols used as icons (never ©, ® or ™)", () => {
    expect(findStyleViolations("The **deadline** is Friday.")).toEqual([{ rule: "bold", text: "**deadline**" }]);
    expect(findStyleViolations("The __deadline__ is Friday.")).toEqual([{ rule: "bold", text: "__deadline__" }]);
    expect(findStyleViolations("Filed ✅ and served 📄.")).toEqual([
      { rule: "emoji", text: "✅" },
      { rule: "emoji", text: "📄" },
    ]);
    expect(findStyleViolations("Acme® v. Widget™, © 2026, under the snake_case_name field.")).toEqual([]);
  });

  it("counts every violation", () => {
    expect(findStyleViolations("# A\n- b — c\n- d good law")).toHaveLength(5);
  });
});
