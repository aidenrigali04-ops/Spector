import { describe, expect, it } from "vitest";
import { markupToDoc } from "./markup";
import { blanksLeft, sendTodos } from "./send";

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
});
