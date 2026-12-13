import { cautionLine, COVERAGE_LIMIT, type TreatmentStatus } from "@spector/core";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { TreatmentDetail } from "./treatment-detail";

const status: TreatmentStatus = {
  status: "caution",
  line: cautionLine(1),
  asOf: "2026-12-07",
  sources: ["courtlistener"],
  findings: [
    {
      label: "caution",
      signal: "questioned",
      line: "Questioned in Doe v. Roe (2015)",
      caseName: "Doe v. Roe",
      citation: "600 F.3d 1",
      year: "2015",
      url: "https://www.courtlistener.com/opinion/1/doe-v-roe/",
      quote: "We question the reasoning of Smith.",
      from: "courtlistener",
    },
  ],
  read: 6,
  found: 40,
  limits: [COVERAGE_LIMIT, "Read 6 of 40 later opinions in CourtListener that cite this case with words like overruled or questioned, most recent and most cited first."],
};

describe("TreatmentDetail", () => {
  it("shows each later authority as a linked plain line, its passage word for word, and the limits", () => {
    const html = renderToString(<TreatmentDetail treatment={status} />);
    expect(html).toContain('href="https://www.courtlistener.com/opinion/1/doe-v-roe/"');
    expect(html).toContain("Questioned in Doe v. Roe (2015)");
    expect(html).toContain("We question the reasoning of Smith.");
    expect(html).toContain("data-treatment-passage");
    expect(html).toContain("CourtListener&#x27;s coverage has gaps");
    expect(html).toContain("Read 6 of 40 later opinions");
    expect(html).not.toMatch(/good law/i);
    expect(html).not.toContain("<svg");
  });

  it("names the table for a table finding with no passage", () => {
    const table: TreatmentStatus = {
      ...status,
      status: "overruled",
      line: "Overruled by Lawrence v. Texas, 539 U.S. 558 (2003)",
      findings: [{ ...status.findings[0]!, label: "negative", line: "Overruled by Lawrence v. Texas, 539 U.S. 558 (2003)", quote: "", from: "loc_table" }],
    };
    const html = renderToString(<TreatmentDetail treatment={table} />);
    expect(html).toContain("(Library of Congress table)");
    expect(html).not.toContain("<blockquote");
  });
});
