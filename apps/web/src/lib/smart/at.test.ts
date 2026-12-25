import { describe, expect, it } from "vitest";
import { atQuery } from "./at";
import { OBJ } from "./chips";

const at = (scan: string, from = scan.length) => atQuery(scan, { from, to: from, chip: null });

describe("atQuery", () => {
  it("is the @ before the caret and what follows it", () => {
    expect(at("@")).toEqual({ at: 0, text: "" });
    expect(at("Email @da")).toEqual({ at: 6, text: "da" });
    expect(at("Email @dana ell")).toEqual({ at: 6, text: "dana ell" });
    expect(at("Email @da about it", 9)).toEqual({ at: 6, text: "da" });
    expect(at(`Email ${OBJ} and @sa`)).toEqual({ at: 12, text: "sa" });
    expect(at("(@sam")).toEqual({ at: 1, text: "sam" });
  });

  it("leaves an address, a gap, another line and a chip after it alone", () => {
    expect(at("dana@ellis")).toBeNull();
    expect(at("Email @ da")).toBeNull();
    expect(at("Email @da\nand")).toBeNull();
    expect(at(`Email @${OBJ} now`)).toBeNull();
    expect(at(`@${"a".repeat(41)}`)).toBeNull();
  });

  it("needs a caret, not a selection", () => {
    expect(atQuery("Email @da", { from: 6, to: 9, chip: null })).toBeNull();
    expect(atQuery("Email @da", { from: 9, to: 9, chip: 9 })).toBeNull();
  });
});
