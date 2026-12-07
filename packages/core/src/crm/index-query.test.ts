import { describe, expect, it } from "vitest";
import {
  activityBounds,
  clientQueryToParams,
  DEFAULT_CLIENT_QUERY,
  DEFAULT_MATTER_QUERY,
  DEFAULT_PERSON_QUERY,
  normalizeSearch,
  matterQueryToParams,
  parseClientQuery,
  parseMatterQuery,
  parsePersonQuery,
  personQueryToParams,
  toggleSort,
  type ClientQuery,
  type ClientSort,
  type MatterQuery,
  type PersonQuery,
} from "./index-query";

const parse = (search: string) => parseClientQuery(new URLSearchParams(search));
const RACHEL = "00000000-0000-4000-8000-0000000000a1";
const MARCUS = "00000000-0000-4000-8000-0000000000a2";

describe("the clients index URL", () => {
  it("is plain for the default view, and an empty URL reads back as the default", () => {
    expect(clientQueryToParams(DEFAULT_CLIENT_QUERY).toString()).toBe("");
    expect(parse("")).toEqual(DEFAULT_CLIENT_QUERY);
    expect(DEFAULT_CLIENT_QUERY.sort).toEqual([{ key: "name", dir: "asc" }]);
  });

  it("can't have its default changed by code that edits a query in place", () => {
    expect(() => (DEFAULT_CLIENT_QUERY.status as string[]).push("lead")).toThrow();
    expect(() => {
      DEFAULT_CLIENT_QUERY.sort[0]!.dir = "desc";
    }).toThrow();
    expect(parse("").status).toEqual([]);
  });

  it("round-trips every field", () => {
    const query: ClientQuery = {
      view: "mine",
      q: "O'Brien & Co, (NY)",
      attorney: [RACHEL, MARCUS],
      status: ["lead", "former"],
      practice: ["Trusts & estates", "Litigation"],
      activity: "over30d",
      sort: [
        { key: "last_activity", dir: "desc" },
        { key: "name", dir: "asc" },
      ],
      page: 3,
      pageSize: 50,
    };
    expect(parse(clientQueryToParams(query).toString())).toEqual(query);
  });

  it("falls back to page 1 and 25 rows for values it can't use", () => {
    for (const page of ["abc", "0", "-2", "2.5", ""]) expect(parse(`page=${page}`).page).toBe(1);
    expect(parse("pageSize=30").pageSize).toBe(25);
    expect(parse("pageSize=100").pageSize).toBe(100);
  });

  it("drops views, sort keys, statuses, windows and attorneys it doesn't know, and keeps two sorts at most", () => {
    expect(parse("view=everything").view).toBe("all");
    expect(parse("sort=-bogus,name").sort).toEqual([{ key: "name", dir: "asc" }]);
    expect(parse("sort=status,-matters,created").sort).toEqual([
      { key: "status", dir: "asc" },
      { key: "matters", dir: "desc" },
    ]);
    expect(parse("sort=name,-name").sort).toEqual([{ key: "name", dir: "asc" }]);
    expect(parse("sort=bogus").sort).toEqual(DEFAULT_CLIENT_QUERY.sort);
    expect(parse("status=lead&status=prospect&status=lead").status).toEqual(["lead"]);
    expect(parse("activity=yesterday").activity).toBeNull();
    expect(parse(`attorney=${RACHEL}&attorney=not-a-member&attorney=${RACHEL}`).attorney).toEqual([RACHEL]);
    expect(parse("practice=%20&practice=Litigation").practice).toEqual(["Litigation"]);
  });

  it("keeps the search as typed, without the spaces around it", () => {
    expect(parse("q=%20%20acme%20").q).toBe("acme");
    expect(parse(`q=${"x".repeat(500)}`).q).toHaveLength(200);
  });
});

describe("last activity windows", () => {
  const NY = "America/New_York";
  /** 10:00 AM on Monday, December 7, 2026, in New York. */
  const now = new Date("2026-12-07T15:00:00Z");

  it("count whole days in the firm's time zone: the last 7 days start at midnight on November 30 in New York", () => {
    expect(activityBounds("7d", now, NY)).toEqual({ after: "2026-11-30T05:00:00.000Z" });
    expect(activityBounds("30d", now, NY)).toEqual({ after: "2026-11-07T05:00:00.000Z" });
    expect(activityBounds("over30d", now, NY)).toEqual({ before: "2026-11-07T05:00:00.000Z" });
    // Early September is still daylight time in New York.
    expect(activityBounds("over90d", now, NY)).toEqual({ before: "2026-09-08T04:00:00.000Z" });
    expect(activityBounds("never", now, NY)).toEqual({ never: true });
  });

  it("follow the firm's calendar, not the server's", () => {
    // 10:30 PM on December 7 in New York is already December 8 in UTC.
    const evening = new Date("2026-12-08T03:30:00Z");
    expect(activityBounds("7d", evening, NY)).toEqual({ after: "2026-11-30T05:00:00.000Z" });
    expect(activityBounds("7d", evening, "UTC")).toEqual({ after: "2026-12-01T00:00:00.000Z" });
    // 12:30 AM on December 8 in New York.
    expect(activityBounds("7d", new Date("2026-12-08T05:30:00Z"), NY)).toEqual({ after: "2026-12-01T05:00:00.000Z" });
  });
});

describe("clicking a column header", () => {
  const byLast: ClientSort = { key: "last_activity", dir: "desc" };
  const byStatus: ClientSort = { key: "status", dir: "asc" };

  it("sorts by that column alone, the way it sorts first", () => {
    expect(toggleSort([{ key: "name", dir: "asc" }], "last_activity", "desc", false)).toEqual([byLast]);
  });

  it("turns the first sort around and keeps the second", () => {
    expect(toggleSort([byLast, byStatus], "last_activity", "desc", false)).toEqual([{ key: "last_activity", dir: "asc" }, byStatus]);
  });

  it("on the second sort's column, makes it the only sort", () => {
    expect(toggleSort([byLast, byStatus], "status", "asc", false)).toEqual([byStatus]);
  });

  it("with shift, adds a second sort, replaces the second, or turns a sorted column around", () => {
    expect(toggleSort([byLast], "status", "asc", true)).toEqual([byLast, byStatus]);
    expect(toggleSort([byLast, byStatus], "name", "asc", true)).toEqual([byLast, { key: "name", dir: "asc" }]);
    expect(toggleSort([byLast, byStatus], "status", "asc", true)).toEqual([byLast, { key: "status", dir: "desc" }]);
    expect(toggleSort([byLast, byStatus], "last_activity", "desc", true)).toEqual([{ key: "last_activity", dir: "asc" }, byStatus]);
  });
});

describe("normalizeSearch", () => {
  it("trims and caps a search at 200 characters, as the index reads q from the address", () => {
    expect(normalizeSearch("  smith  ")).toBe("smith");
    expect(normalizeSearch("smith dental")).toBe("smith dental");
    expect(normalizeSearch(`${"a".repeat(199)} b`)).toBe("a".repeat(199));
    for (const typed of ["smith ", " O'Brien (NY) ", "x".repeat(250)]) {
      expect(parseClientQuery(new URLSearchParams({ q: typed })).q).toBe(normalizeSearch(typed));
    }
  });
});

describe("the People index URL", () => {
  const parsePeople = (search: string) => parsePersonQuery(new URLSearchParams(search));

  it("is plain for the default view, and an empty URL reads back as the default", () => {
    expect(personQueryToParams(DEFAULT_PERSON_QUERY).toString()).toBe("");
    expect(parsePeople("")).toEqual(DEFAULT_PERSON_QUERY);
    expect(DEFAULT_PERSON_QUERY).toEqual({ view: "all", q: "", role: [], sort: [{ key: "name", dir: "asc" }], page: 1, pageSize: 25 });
    expect(() => (DEFAULT_PERSON_QUERY.role as string[]).push("witness")).toThrow();
  });

  it("round-trips every field", () => {
    const query: PersonQuery = {
      view: "parties",
      q: "O'Brien & Co, (NY)",
      role: ["opposing_counsel", "adverse_party"],
      sort: [
        { key: "client", dir: "asc" },
        { key: "last_activity", dir: "desc" },
      ],
      page: 4,
      pageSize: 100,
    };
    expect(parsePeople(personQueryToParams(query).toString())).toEqual(query);
  });

  it("falls back to the default for views, roles, sorts, pages and sizes it can't use", () => {
    expect(parsePeople("view=leads").view).toBe("all");
    expect(parsePeople("view=individuals").view).toBe("individuals");
    expect(parsePeople("role=attorney&role=witness&role=witness&role=primary_contact").role).toEqual(["witness", "primary_contact"]);
    expect(parsePeople("sort=status,-client,created").sort).toEqual([
      { key: "client", dir: "desc" },
      { key: "created", dir: "asc" },
    ]);
    expect(parsePeople("sort=matters").sort).toEqual(DEFAULT_PERSON_QUERY.sort);
    for (const page of ["abc", "0", "-2", "2.5", ""]) expect(parsePeople(`page=${page}`).page).toBe(1);
    expect(parsePeople("pageSize=30").pageSize).toBe(25);
    expect(parsePeople("q=%20%20jordan%20").q).toBe("jordan");
  });
});

describe("the Matters index URL", () => {
  const parseMatters = (search: string) => parseMatterQuery(new URLSearchParams(search));
  const INTAKE = "00000000-0000-4000-8000-0000000000c1";

  it("is plain for the default view, and an empty URL reads back as the default", () => {
    expect(matterQueryToParams(DEFAULT_MATTER_QUERY).toString()).toBe("");
    expect(parseMatters("")).toEqual(DEFAULT_MATTER_QUERY);
    expect(DEFAULT_MATTER_QUERY).toEqual({
      view: "all",
      q: "",
      lead: [],
      practice: [],
      status: [],
      sort: [{ key: "number", dir: "asc" }],
      page: 1,
      pageSize: 25,
      layout: "table",
      pipeline: null,
    });
    expect(() => (DEFAULT_MATTER_QUERY.status as string[]).push("open")).toThrow();
  });

  it("round-trips every field", () => {
    const query: MatterQuery = {
      view: "stalled",
      q: "O'Brien & Co, (NY) 1001.014",
      lead: [RACHEL, MARCUS],
      practice: ["Trusts & estates", "Litigation"],
      status: ["intake", "closed"],
      sort: [
        { key: "last_activity", dir: "desc" },
        { key: "client", dir: "asc" },
      ],
      page: 2,
      pageSize: 50,
      layout: "board",
      pipeline: INTAKE,
    };
    expect(parseMatters(matterQueryToParams(query).toString())).toEqual(query);
  });

  it("falls back to the default for leads, statuses, layouts and pipelines it can't use", () => {
    expect(parseMatters(`lead=not-a-member&lead=${RACHEL.toUpperCase()}&lead=${RACHEL}`).lead).toEqual([RACHEL]);
    expect(parseMatters("status=won&status=open&status=open").status).toEqual(["open"]);
    expect(parseMatters("layout=grid").layout).toBe("table");
    expect(parseMatters("layout=board").layout).toBe("board");
    expect(parseMatters("pipeline=x").pipeline).toBeNull();
    expect(parseMatters(`pipeline=${INTAKE}`).pipeline).toBe(INTAKE);
    expect(parseMatters("view=leads").view).toBe("all");
    expect(parseMatters("view=intake").view).toBe("intake");
    expect(parseMatters("sort=attorney").sort).toEqual(DEFAULT_MATTER_QUERY.sort);
    expect(parseMatters("sort=-opened,name,client").sort).toEqual([
      { key: "opened", dir: "desc" },
      { key: "name", dir: "asc" },
    ]);
    for (const page of ["abc", "0", "-2", "2.5", ""]) expect(parseMatters(`page=${page}`).page).toBe(1);
    expect(parseMatters("pageSize=30").pageSize).toBe(25);
    expect(parseMatters("practice=%20&practice=Litigation").practice).toEqual(["Litigation"]);
    expect(parseMatters("q=%20%201001.014%20").q).toBe("1001.014");
  });
});
