import { describe, expect, it } from "vitest";
import { changeCase } from "./letter-case";

const title = (text: string, before = "") => changeCase([text], "title", before)[0];

describe("changing a text's case", () => {
  it("makes it all small, or all capitals", () => {
    expect(changeCase(["The Tenant, ", "José"], "lower")).toEqual(["the tenant, ", "josé"]);
    expect(changeCase(["The Tenant, ", "José"], "upper")).toEqual(["THE TENANT, ", "JOSÉ"]);
  });

  it("raises each word's first letter for a title, leaving names and abbreviations as they are", () => {
    expect(title("limitation of liability")).toBe("Limitation Of Liability");
    expect(title("payments to Acme LLC and the FTC")).toBe("Payments To Acme LLC And The FTC");
    expect(title("the tenant's and the tenants’ non-disclosure")).toBe("The Tenant's And The Tenants’ Non-Disclosure");
    expect(title("élan, 3rd party")).toBe("Élan, 3rd Party");
  });

  it("brings a heading typed in capitals down to one capital a word", () => {
    expect(title("GOVERNING LAW; TENANT'S REMEDIES")).toBe("Governing Law; Tenant's Remedies");
  });

  it("leaves a reference's letter or numeral alone, and a heading's Roman numerals", () => {
    expect(title("under 4(a)(ii) (mix) and (vi)")).toBe("Under 4(a)(ii) (Mix) And (vi)");
    expect(title("ARTICLE IV: LIV'S VIXEN, I AND XII")).toBe("Article IV: Liv's Vixen, I And XII");
    expect(title("ix clause", "m")).toBe("ix Clause");
    expect(title("remedies under section 2(a) (the notice)")).toBe("Remedies Under Section 2(a) (The Notice)");
    expect(title("SECTION 2(A) REMEDIES")).toBe("Section 2(A) Remedies");
  });

  it("reads pieces formatted apart as one text, and doesn't start a word in the middle of one", () => {
    expect(changeCase(["in", "demnity and ", "h", "old harmless"], "title")).toEqual(["In", "demnity And ", "H", "old Harmless"]);
    expect(title("nity clause", "m")).toBe("nity Clause");
    expect(title("clause", " ")).toBe("Clause");
  });

  it("puts one capital on a letter that takes two places", () => {
    expect(title("ﬁrst ßa")).toBe("First Ssa");
  });

  it("gives back as many pieces as it was given, empty ones too", () => {
    expect(changeCase(["", "a", ""], "title")).toEqual(["", "A", ""]);
    expect(changeCase([], "upper")).toEqual([]);
  });
});
