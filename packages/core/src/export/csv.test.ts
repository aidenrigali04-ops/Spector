import { describe, expect, it } from "vitest";
import { toCsv } from "./csv";

describe("toCsv", () => {
  it("CSV quotes commas, quotes and newlines, and defuses formulas", () => {
    const csv = toCsv([
      ["Name", "Notes", "Phone"],
      ["Acme, Inc.", 'Said "yes"', "555-0100"],
      ["Line\nbreak", '=HYPERLINK("http://evil.example","x")', "+1 555-0101"],
      ["@SUM(A1)", "-2+3", "\tTabbed"],
      ["Smith-Jones", "", "\r=1"],
      ["＝1+1", "a=b", "x"],
    ]);
    expect(csv).toBe(
      [
        "Name,Notes,Phone",
        '"Acme, Inc.","Said ""yes""",555-0100',
        '"Line\nbreak","\'=HYPERLINK(""http://evil.example"",""x"")",\'+1 555-0101',
        "'@SUM(A1),'-2+3,'\tTabbed",
        "Smith-Jones,,\"'\r=1\"",
        "'＝1+1,a=b,x",
        "",
      ].join("\r\n"),
    );
  });
});
