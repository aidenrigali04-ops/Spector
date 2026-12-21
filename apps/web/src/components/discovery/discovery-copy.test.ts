import type { DiscoveryItem } from "@spector/db";
import { describe, expect, it } from "vitest";
import { filterCounts, filterDiscoveryItems, formatDay, subpartLine } from "./discovery-copy";

const item = (label: string, over: Partial<DiscoveryItem> = {}): DiscoveryItem => ({
  id: label,
  setId: "set",
  parentId: null,
  number: Number.parseInt(label, 10),
  subpart: null,
  label,
  body: `Request ${label}`,
  assignedToId: null,
  assignedToName: null,
  dueOn: "2026-12-02",
  state: "requested",
  answered: false,
  late: false,
  subpartCount: 0,
  subpartsAnswered: 0,
  responses: [],
  objections: [],
  reviews: [],
  extensions: [],
  productions: [],
  subparts: [],
  ...over,
});

// Request 3 has three subparts; (c) is still owed and late. Request 4 is disputed; request 5 is reviewed.
const three = item("3", {
  state: "partly_answered",
  late: true,
  subpartCount: 3,
  subpartsAnswered: 2,
  subparts: [
    item("3(a)", { parentId: "3", state: "answered", answered: true }),
    item("3(b)", { parentId: "3", state: "supplemented", answered: true }),
    item("3(c)", { parentId: "3", late: true }),
  ],
});
const items = [three, item("4", { state: "disputed", answered: true }), item("5", { state: "reviewed", answered: true })];

describe("the discovery register's filters", () => {
  it("show a request with only its matching subparts", () => {
    const pick = (f: Parameters<typeof filterDiscoveryItems>[1]) => filterDiscoveryItems(items, f).map((i) => [i.label, i.subparts.map((s) => s.label)]);
    expect(pick("late")).toEqual([["3", ["3(c)"]]]);
    expect(pick("incomplete")).toEqual([["3", ["3(c)"]]]);
    expect(pick("disputed")).toEqual([["4", []]]);
    expect(filterDiscoveryItems(items, "all")).toBe(items);
  });

  it("count requests and subparts alike", () => {
    expect(filterCounts(items)).toEqual({ all: 6, late: 2, incomplete: 2, disputed: 1 });
  });

  it("words a day as a calendar day, and the subparts answered", () => {
    expect(formatDay("2026-12-02")).toBe("Dec 2, 2026");
    expect(formatDay(null)).toBe("—");
    expect(subpartLine(three)).toBe("2 of 3 subparts answered");
    expect(subpartLine(item("5"))).toBeNull();
  });
});
