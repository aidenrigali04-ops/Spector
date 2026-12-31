import { describe, expect, it } from "vitest";
import { foundFromText, leadCitation } from "./case-text";

describe("leadCitation", () => {
  it("leads with the United States Reports, past a subject reporter and a database number the store lists first", () => {
    expect(leadCitation(["2 Fed. R. Serv. 3d 221", "86 L. Ed. 2d 411", "105 S. Ct. 2806", "472 U.S. 511", "1985 U.S. LEXIS 113", "53 U.S.L.W. 4798"])).toBe("472 U.S. 511");
    expect(leadCitation(["2 Fed. R. Serv. 3d 221", "1985 U.S. LEXIS 113", "765 F.2d 1090"])).toBe("765 F.2d 1090");
  });

  it("leads with the official reporter, not a reprint", () => {
    expect(leadCitation(["661 N.E.2d 694", "637 N.Y.S.2d 964", "87 N.Y.2d 130"])).toBe("87 N.Y.2d 130");
    expect(leadCitation(["74 S. Ct. 686", "98 L. Ed. 873", "347 U.S. 483"])).toBe("347 U.S. 483");
    expect(leadCitation(["500 F.3d 1"])).toBe("500 F.3d 1");
    // New York's Appellate Division reports are official; the Atlantic and Pacific reporters are not.
    expect(leadCitation(["2013 N.Y. Slip Op. 1234", "961 N.Y.S.2d 81", "104 A.D.3d 513"])).toBe("104 A.D.3d 513");
    expect(leadCitation(["100 A.2d 5", "200 A. 7", "50 P.3d 9", "10 Conn. 1"])).toBe("10 Conn. 1");
  });

  it("falls back to the first citation when every one is a reprint, and to nothing when there is none", () => {
    expect(leadCitation(["661 N.E.2d 694", "637 N.Y.S.2d 964"])).toBe("661 N.E.2d 694");
    expect(leadCitation([])).toBe("");
  });
});

describe("foundFromText", () => {
  const hit = { clusterId: 77, caseName: "A v. B", dateFiled: "1995-12-07", courtId: "ny", citations: ["661 N.E.2d 694", "87 N.Y.2d 130"], snippet: "words" };

  it("makes a found case with the official citation first and every citation kept once", () => {
    expect(foundFromText(hit)).toEqual({
      clusterId: 77,
      caseName: "A v. B",
      citation: "87 N.Y.2d 130",
      citations: ["87 N.Y.2d 130", "661 N.E.2d 694"],
      courtId: "ny",
      dateFiled: "1995-12-07",
      snippet: "words",
      url: "https://www.courtlistener.com/opinion/77/-/",
    });
  });

  it("is null for a case with no citation", () => {
    expect(foundFromText({ ...hit, citations: [] })).toBeNull();
  });
});
