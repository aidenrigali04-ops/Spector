import { describe, expect, it } from "vitest";
import { activityBounds, clientQueryToParams, DEFAULT_CLIENT_QUERY, parseClientQuery, type ClientQuery } from "./index-query";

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
  const now = new Date("2026-12-07T15:00:00Z");

  it("turn into bounds on the last activity time; 'more than 30 days ago' leaves out clients with none", () => {
    expect(activityBounds("7d", now)).toEqual({ after: "2026-11-30T15:00:00.000Z" });
    expect(activityBounds("30d", now)).toEqual({ after: "2026-11-07T15:00:00.000Z" });
    expect(activityBounds("over30d", now)).toEqual({ before: "2026-11-07T15:00:00.000Z" });
    expect(activityBounds("over90d", now)).toEqual({ before: "2026-09-08T15:00:00.000Z" });
    expect(activityBounds("never", now)).toEqual({ never: true });
  });
});
