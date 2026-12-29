import { describe, expect, it } from "vitest";
import {
  CLIENT_TABLE,
  clientTable,
  colsFor,
  defaultColumns,
  MATTER_TABLE,
  PERSON_TABLE,
  shownColumns,
  type TableColumns,
} from "./columns";
import { clientViewParams, DEFAULT_CLIENT_QUERY, parseClientQuery } from "./index-query";

const keys = (table: TableColumns, cols: Parameters<typeof shownColumns>[1], view?: string) => shownColumns(table, cols, view).map((c) => c.key);

describe("the columns a table shows", () => {
  it("shows the fixed columns first, then the defaults, when the address names none", () => {
    expect(keys(CLIENT_TABLE, null)).toEqual(["name", "status", "attorney", "practice", "matters", "last_activity", "email", "phone", "created"]);
    expect(keys(MATTER_TABLE, null)).toEqual(["number", "name", "client", "stage", "lead", "practice", "opened", "last_activity"]);
    expect(keys(PERSON_TABLE, null)).toEqual(["name", "email", "phone", "client", "roles", "last_activity", "created"]);
  });

  it("puts why a client needs attention beside its status on the Needs attention view", () => {
    expect(keys(CLIENT_TABLE, null, "attention").slice(0, 4)).toEqual(["name", "status", "attention", "attorney"]);
  });

  it("has Amount due only for someone who sees billing, and only when they choose it", () => {
    const chosen = [{ key: "due", width: null }, { key: "status", width: null }];
    expect(keys(clientTable(true), chosen)).toEqual(["name", "due", "status"]);
    expect(keys(clientTable(false), chosen)).toEqual(["name", "status"]);
    expect(clientTable(false).columns.some((c) => c.key === "due")).toBe(false);
    expect(keys(clientTable(true), null)).toEqual(keys(clientTable(false), null));
  });

  it("shows what the address names, in its order, with known columns only and fixed ones in their place", () => {
    const shown = shownColumns(MATTER_TABLE, [
      { key: "opened", width: 200 },
      { key: "name", width: 320 },
      { key: "gone", width: null },
      { key: "client", width: null },
    ]);
    expect(shown.map((c) => [c.key, c.width])).toEqual([
      ["number", 104],
      ["name", 320],
      ["opened", 200],
      ["client", 232],
    ]);
  });

  it("gives every catalog column a label, a default width in range, and a unique key", () => {
    for (const table of [CLIENT_TABLE, PERSON_TABLE, MATTER_TABLE]) {
      const all = table.columns.map((c) => c.key);
      expect(new Set(all).size).toBe(all.length);
      for (const c of table.columns) {
        expect(c.label).not.toBe("");
        expect(c.width).toBeGreaterThanOrEqual(96);
        expect(c.width).toBeLessThanOrEqual(480);
      }
      for (const key of defaultColumns(table)) expect(all).toContain(key);
    }
  });
});

describe("the address's columns for what's shown", () => {
  const widths = (table: TableColumns, view?: string) => shownColumns(table, null, view).map((c) => ({ key: c.key, width: c.width }));

  it("is null for the defaults at their widths, so the plain index stays plain", () => {
    expect(colsFor(CLIENT_TABLE, widths(CLIENT_TABLE))).toBeNull();
    expect(colsFor(CLIENT_TABLE, widths(CLIENT_TABLE, "attention"), "attention")).toBeNull();
  });

  it("names every chosen column in order, and a width only where it isn't the column's own", () => {
    const shown = widths(CLIENT_TABLE).filter((c) => c.key !== "phone");
    shown.splice(7, 0, { key: "industry", width: 200 });
    expect(colsFor(CLIENT_TABLE, shown)).toEqual([
      { key: "status", width: null },
      { key: "attorney", width: null },
      { key: "practice", width: null },
      { key: "matters", width: null },
      { key: "last_activity", width: null },
      { key: "email", width: null },
      { key: "industry", width: 200 },
      { key: "created", width: null },
    ]);
  });

  it("keeps a fixed column's width, and only its width", () => {
    const shown = widths(CLIENT_TABLE).map((c) => (c.key === "name" ? { ...c, width: 320 } : c));
    expect(colsFor(CLIENT_TABLE, shown)?.slice(0, 2)).toEqual([
      { key: "name", width: 320 },
      { key: "status", width: null },
    ]);
  });

  it("keeps widths between 96 and 480 pixels", () => {
    const shown = widths(PERSON_TABLE).map((c) => (c.key === "email" ? { ...c, width: 20 } : c.key === "phone" ? { ...c, width: 9000 } : c));
    expect(colsFor(PERSON_TABLE, shown)?.slice(0, 2)).toEqual([
      { key: "email", width: 96 },
      { key: "phone", width: 480 },
    ]);
  });
});

describe("a Needs attention view saved as a new view", () => {
  it("keeps its columns, why included, since the view it becomes shows the plain defaults", () => {
    const params = new URLSearchParams(clientViewParams({ ...DEFAULT_CLIENT_QUERY, view: "attention" })!);
    expect(params.get("cols")).toBe("status,attention,attorney,practice,matters,last_activity,email,phone,created");
    expect(keys(CLIENT_TABLE, parseClientQuery(params).cols)).toContain("attention");
  });
});
