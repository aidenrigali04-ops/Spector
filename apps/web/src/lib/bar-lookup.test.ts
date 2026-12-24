import { US_STATES } from "@spector/core";
import { describe, expect, it } from "vitest";
import { TILES } from "@/components/site/check/map";
import { BAR_RECORDS, barLookup } from "./bar-lookup";

const TERRITORIES = ["AS", "GU", "MP", "PR", "VI"];

describe("barLookup", () => {
  it("opens the state's own record in every state and D.C.", () => {
    expect(barLookup("CA")).toEqual({ href: "https://apps.calbar.ca.gov/attorney/LicenseeSearch/QuickSearch", official: true, as: "search" });
    const states = US_STATES.map((s) => s.code).filter((s) => !TERRITORIES.includes(s));
    expect(Object.keys(BAR_RECORDS).toSorted()).toEqual(states.toSorted());
    // Rhode Island's own site links to its search over plain http; everyone else's is https.
    for (const s of states) expect(new URL(barLookup(s).href).protocol, s).toBe(s === "RI" ? "http:" : "https:");
  });
  it("says when there's no search to open, only a list or someone to ask", () => {
    const other = Object.entries(BAR_RECORDS).flatMap(([s, r]) => (r.as ? [`${s} ${r.as}`] : []));
    expect(other).toEqual(["NH ask", "SD ask", "VT list"]);
  });
  it("searches the web for a territory's lookup, naming only the place", () => {
    const l = barLookup("GU");
    expect(l.official).toBe(false);
    expect(new URL(l.href).searchParams.get("q")).toBe("Guam state bar official attorney license lookup");
  });
});

describe("the map on /check-a-lawyer", () => {
  it("has one tile for each record, none on top of another", () => {
    expect(TILES.map((t) => t.code).toSorted()).toEqual(Object.keys(BAR_RECORDS).toSorted());
    expect(new Set(TILES.map((t) => `${t.col} ${t.row}`)).size).toBe(TILES.length);
  });
});
