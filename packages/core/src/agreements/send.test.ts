import { describe, expect, it } from "vitest";
import { markupToDoc } from "./markup";
import { blanksLeft } from "./blanks";
import { fieldsIn } from "./fields";
import { agreementPassages } from "./readable";
import { sendTodos } from "./send";
import { missingVariables } from "./variables";

/* What stops a draft going out: here, a blank Spector left in its text for something nobody gave it. */

const ready = { recipients: [{ name: "Jordan Pike", role: "signer" as const, role_key: "client" }], fields: [{ role: "client" }], missing: [] };

describe("a blank left in the text", () => {
  const doc = markupToDoc("# Fees\n\nThe retainer is [NEEDED: the retainer], due by **[NEEDED: the due date]**.\n\n- See [AUTHORITY NEEDED: the notice rule] and [NEEDED: the retainer].");

  it("stops it, once for each thing it asks for, and says where it's put right", () => {
    expect(blanksLeft(doc)).toEqual(["the retainer", "the due date", "the notice rule"]);
    expect(sendTodos({ ...ready, content: doc })).toEqual([
      { problem: "The text still has a blank for the retainer.", fix: "text", blank: "the retainer" },
      { problem: "The text still has a blank for the due date.", fix: "text", blank: "the due date" },
      { problem: "The text still has a blank for the notice rule.", fix: "text", blank: "the notice rule" },
    ]);
  });

  it("is found when part of it is bold, and other brackets aren't one", () => {
    expect(blanksLeft(markupToDoc("Due [NEEDED: the **closing** date]."))).toEqual(["the closing date"]);
    expect(sendTodos({ ...ready, content: markupToDoc("The Client [the \"Tenant\"] agrees [sic].") })).toEqual([]);
  });

  /** What Spector reads of a draft, put back as words. */
  const asRead = (markup: string) => {
    const { passages } = agreementPassages(markupToDoc(markup), { "Fee.HourlyRate": "$450" }, { client: "Jordan Pike" });
    return { type: "doc" as const, content: passages.map((p) => ({ type: "paragraph", content: [{ type: "text", text: p.text }] })) };
  };

  it("stops it where an empty value or a signer's field was written out as words, in whatever it reads as", () => {
    const left = asRead("{{Client.Name}} pays {{Fee.HourlyRate}} an hour.\n\nAgreed: [[initials:client]] and [[signature:firm]]");
    expect(blanksLeft(left)).toEqual(["Client name", "Initials from Jordan Pike", expect.stringMatching(/^Signature from /)]);
    expect(sendTodos({ ...ready, content: left })[0]).toEqual({ problem: "The text still has a blank for Client name.", fix: "text", blank: "Client name" });
    // One of the firm's own is known by the agreement that has it.
    expect(blanksLeft(asRead("Rent is {{Lease.MonthlyRent}}."))).toEqual([]);
    const own = asRead("Rent is {{Lease.MonthlyRent}}.");
    expect(blanksLeft({ ...own, content: [...own.content, ...markupToDoc("Pay {{Lease.MonthlyRent}}.").content] })).toEqual(["Monthly Rent"]);
  });

  it("sends as before with the values and the fields themselves, and with brackets of its own", () => {
    const doc = markupToDoc("{{Client.Name}} pays {{Fee.HourlyRate}}, as in [Exhibit A] [sic]. On [date], the [Client] gives notice.\n\n[[signature:client]] [[initials:client]]");
    const missing = missingVariables(doc, { "Client.Name": "Tidewell", "Fee.HourlyRate": "$450" });
    expect(sendTodos({ ...ready, fields: fieldsIn(doc), missing, content: doc })).toEqual([]);
    // An empty one is still said once, as the value to fill in.
    expect(sendTodos({ ...ready, fields: fieldsIn(doc), missing: missingVariables(doc, { "Client.Name": "Tidewell" }), content: doc })).toEqual([{ problem: "Fee.HourlyRate is empty.", fix: "variables", variable: "Fee.HourlyRate" }]);
  });
});
