import { describe, expect, it } from "vitest";
import { markupToDoc } from "./markup";
import { fieldPlaces } from "./places";

const places = (markup: string, values = {}) => Object.values(fieldPlaces(markupToDoc(markup), values));

describe("where a field sits", () => {
  it("is the heading it comes under, and the signature block is at the end", () => {
    expect(
      places(
        [
          "# Hourly fee agreement",
          "This agreement is made between the Client and the Firm for the matter. [[text:client:Phone]]",
          "## Rates",
          "The Firm bills for time in tenths of an hour.",
          "## Invoices",
          "The Firm sends an invoice each month. Each is due within 30 days.",
          "[[initials:client]] Client has read and understands the rates above.",
          "**Client**",
          "[[signature:client]]",
          "[[date:client]]",
          "**{{Firm.Name}}**",
          "[[signature:firm]]",
        ].join("\n\n"),
        { "Firm.Name": "Marrow & Lisle LLP" },
      ),
      // Before any heading there's nothing to call it; the labels between signatures don't count as the last words.
    ).toEqual([null, "Invoices", "At the end", "At the end", "At the end"]);
  });

  it("reads a section set in bold at the start of its paragraph, without its full stop", () => {
    expect(
      places(
        [
          "# Engagement letter",
          "**2. Fees.** Our hourly rate is $450, and you agree to a retainer of $15,000. Initial here: [[initials:client]]",
          "**3. Billing.** We bill monthly, and invoices are due within 30 days of their date.",
          "By: [[signature:client]]",
        ].join("\n\n"),
      ),
    ).toEqual(["2. Fees", "At the end"]);
  });

  it("fills the variables a heading names, and says nothing when there's nothing to say", () => {
    expect(places("# Letter\n\n## Work for {{Client.Name}}\n\nWe will advise you on the lease and its renewal. [[initials:client]]", { "Client.Name": "Acme" })).toEqual([
      "Work for Acme",
    ]);
    expect(places("[[signature:client]]")).toEqual([null]);
  });

  it("knows the signature block by its labels, however long the firm's name or address is", () => {
    const values = { "Firm.Name": "Law Offices of Katherine Montgomery & Associates, PLLC", "Firm.Address": "1200 Third Avenue, Suite 1400, Seattle, Washington 98101" };
    expect(
      places(
        ["# Letter", "## Ending the engagement", "Either of us may end this engagement in writing at any time.", "[[signature:client]]", "**{{Firm.Name}}**", "{{Firm.Address}}", "[[signature:firm]]"].join("\n\n"),
        values,
      ),
    ).toEqual(["At the end", "At the end"]);
  });

  it("takes a bold opening for a section only when it is one", () => {
    const after = "Our hourly rate is $450, and you agree to a retainer of $15,000. [[initials:client]]";
    const end = "We bill monthly, and invoices are due within 30 days of their date.";
    const under = (lead: string, headings = "") => places(`# Letter\n\n${headings}${lead} ${after}\n\n${end}`, { "Client.Name": "Acme" });
    expect(under("**2. Work for {{Client.Name}}.**")).toEqual(["2. Work for Acme"]);
    expect(under("**Fees.**")).toEqual(["Fees"]);
    // A name, an aside, or a note under a real heading isn't the section's name.
    expect(under("**Acme Inc.** (the Client) engages the Firm.")).toEqual([null]);
    expect(under("**Please read this.**", "## Rates\n\n")).toEqual(["Rates"]);
  });

  it("finds a field in a list", () => {
    expect(places("# Letter\n\n## Options\n\n- Monthly billing [[checkbox:client:Monthly]]\n- Quarterly billing\n\n## Ending\n\nEither of us may end this in writing at any time.")).toEqual(["Options"]);
  });
});
