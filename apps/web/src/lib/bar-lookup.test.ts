import { US_STATES } from "@spector/core";
import { describe, expect, it } from "vitest";
import { barLookup } from "./bar-lookup";

describe("barLookup", () => {
  it("opens the state's own search where we have it, over https", () => {
    expect(barLookup("CA")).toEqual({ href: "https://apps.calbar.ca.gov/attorney/LicenseeSearch/QuickSearch", official: true });
    for (const s of US_STATES) expect(new URL(barLookup(s.code).href).protocol).toBe("https:");
  });
  it("searches for the lookup elsewhere, naming only the state", () => {
    const l = barLookup("NH");
    expect(l.official).toBe(false);
    expect(new URL(l.href).searchParams.get("q")).toBe("New Hampshire state bar official attorney license lookup");
  });
});
