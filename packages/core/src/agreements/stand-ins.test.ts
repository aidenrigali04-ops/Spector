import { describe, expect, it } from "vitest";
import { checkAgreementBody } from "./body";
import { FEE_TABLE } from "./fee-table";
import { markupToDoc, type PMDoc } from "./markup";
import { asBlank, leftBehind, liveIn, liveParts, standInsOf, withoutStandIns, type StandIns } from "./stand-ins";
import { clauseLines, writtenNodes } from "./written";

/* What an empty variable and a signer's field read as, told apart again in words written from them. */

const VALUES = { "Client.Name": "Tidewell", "Fee.HourlyRate": "$450", "Nda.TermYears": "7" };
const CLAUSE = markupToDoc("{{Client.Name}} pays {{Fee.HourlyRate}} an hour and {{Fee.Retainer}} first, for {{Nda.TermYears}} years. [[initials:client]] [[text:firm]]");
const stands = standInsOf(CLAUSE, VALUES, { client: "Jordan Pike" });
const NONE: StandIns = { variables: [], fields: [], fees: false };

describe("what stands for something else in an agreement's text", () => {
  it("is each variable by what it reads as, and each field with whose it is", () => {
    expect(stands.variables.filter((v) => v.empty)).toEqual([{ key: "Fee.Retainer", reads: "[Retainer]", empty: true }]);
    expect(stands.variables.find((v) => v.key === "Fee.HourlyRate")).toEqual({ key: "Fee.HourlyRate", reads: "$450", empty: false });
    expect(stands.fields[0]).toEqual({ reads: "[Initials, for Jordan Pike to fill in]", name: "Initials for Jordan Pike" });
    // They are the very words the clause reads as.
    const line = clauseLines(CLAUSE, VALUES, { client: "Jordan Pike" })[0]!.text;
    for (const { reads } of [...stands.variables, ...stands.fields]) expect(line).toContain(reads);
    const table: PMDoc = { type: "doc", content: [{ type: FEE_TABLE, attrs: { rows: [{ service: "Filing", detail: null, charge: "flat", cents: 90_000, quantity: 1 }] } }] };
    expect(leftBehind(standInsOf(table, {}))).toEqual(["its fee table"]);
    expect(leftBehind(stands)[0]).toBe("Initials for Jordan Pike");
  });

  it("goes from new words where it was a field, and stays a blank where it was a value, in any capitals; other brackets are the text's own", () => {
    expect(withoutStandIns("Pay [retainer]. [Initials, for Jordan Pike  to fill in] Then [sic] wait.", [stands])).toBe("Pay [Retainer]. Then [sic] wait.");
    expect(withoutStandIns("Pay [Retainer] in [NEEDED: retainer] days", [NONE, stands], asBlank)).toBe("Pay [NEEDED: Retainer] in [NEEDED: retainer] days");
    expect(withoutStandIns("Pay [Retainer]", [NONE])).toBe("Pay [Retainer]");
  });

  it("is a variable again where the clause has that value there, and not where it can't be told", () => {
    const text = clauseLines(CLAUSE, VALUES)[0]!.text;
    const live = (words: string) => liveIn(words, NONE, { stands, text }).map((v) => v.key);
    expect(live("Tidewell pays $450 an hour and [Retainer] first.")).toEqual(["Client.Name", "Fee.HourlyRate", "Fee.Retainer"]);
    // Another amount, a bare number, and an amount the clause has once and this has twice.
    expect(live("They pay $450,000, or $450.50, for 7 years.")).toEqual([]);
    expect(live("They pay $450 an hour and a $450 deposit.")).toEqual([]);
    // The agreement's own values, with no clause they came from, are words.
    expect(liveIn("Tidewell pays [Retainer].", stands).map((v) => v.key)).toEqual(["Fee.Retainer"]);
  });

  it("is that variable whatever space is between its words", () => {
    const named = standInsOf(markupToDoc("{{Client.Name}} pays {{Fee.Retainer}} and {{Fee.HourlyRate}}."), { "Client.Name": "Bellhaven Marine Supply Inc." });
    const text = "Bellhaven Marine\u00a0Supply  Inc. pays the [Hourly\u00a0rate].";
    const live = liveIn(text, NONE, { stands: named, text: "Bellhaven Marine Supply Inc. pays." });
    expect(live.map((v) => v.key)).toEqual(["Client.Name", "Fee.HourlyRate"]);
    expect(liveParts(text, live)).toEqual([expect.objectContaining({ key: "Client.Name" }), " pays the ", expect.objectContaining({ key: "Fee.HourlyRate" }), "."]);
  });

  it("goes into the agreement as the variable it is", () => {
    const live = [{ reads: "[Retainer]", key: "Fee.Retainer" }, { reads: "$450", key: "Fee.HourlyRate" }];
    expect(liveParts("Pay [Retainer], then $450.", live)).toEqual(["Pay ", live[0], ", then ", live[1], "."]);
    const nodes = writtenNodes([{ kind: "heading", text: "Fees" }, { kind: "numbered", text: "Pay [Retainer], then $450." }], 2, live);
    const checked = checkAgreementBody({ type: "doc", content: nodes });
    if (!checked.ok) throw new Error(checked.reason);
    expect(standInsOf(checked.doc, {}).variables.map((v) => v.key)).toEqual(["Fee.Retainer", "Fee.HourlyRate"]);
  });
});
