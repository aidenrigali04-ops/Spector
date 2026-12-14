import { describe, expect, it } from "vitest";
import {
  activityBounds,
  askedView,
  clientQueryToParams,
  clientViewParams,
  DEFAULT_CLIENT_QUERY,
  DEFAULT_MATTER_QUERY,
  DEFAULT_PERSON_QUERY,
  normalizeSearch,
  matterQueryToParams,
  matterViewParams,
  openSavedView,
  parseClientQuery,
  parseMatterQuery,
  parsePersonQuery,
  personQueryToParams,
  personViewParams,
  toggleSort,
  type ClientQuery,
  type ClientSort,
  type ClientStatus,
  type MatterQuery,
  type PersonQuery,
} from "./index-query";

const parse = (search: string) => parseClientQuery(new URLSearchParams(search));
const parsePersonSort = (search: string) => parsePersonQuery(new URLSearchParams(search)).sort;
const parseMatterSort = (search: string) => parseMatterQuery(new URLSearchParams(search)).sort;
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
      more: [{ property: "source", op: "contains", value: "Referral, (old)" }],
      adv: [[{ property: "matters", op: "has", value: { status: ["open"], practice: ["Litigation"] } }], [{ property: "email", op: "unknown" }]],
      cols: [
        { key: "name", width: 240 },
        { key: "status", width: null },
      ],
      saved: null,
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

  it("keeps a sort on a custom property by its shape, and drops one that isn't a property's key", () => {
    expect(parse("sort=-properties.fee_cap,name").sort).toEqual([
      { key: "properties.fee_cap", dir: "desc" },
      { key: "name", dir: "asc" },
    ]);
    expect(parse("sort=properties.Tier,properties.,properties.a-b,properties.tier").sort).toEqual([{ key: "properties.tier", dir: "asc" }]);
    expect(parse("sort=properties.tier,-properties.tier,properties.fee,name").sort).toEqual([
      { key: "properties.tier", dir: "asc" },
      { key: "properties.fee", dir: "asc" },
    ]);
    expect(parsePersonSort("sort=-properties.region")).toEqual([{ key: "properties.region", dir: "desc" }]);
    expect(parseMatterSort("sort=properties.court")).toEqual([{ key: "properties.court", dir: "asc" }]);
    expect(clientQueryToParams({ ...DEFAULT_CLIENT_QUERY, sort: [{ key: "properties.fee_cap", dir: "desc" }] }).get("sort")).toBe("-properties.fee_cap");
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
    expect(DEFAULT_PERSON_QUERY).toEqual({
      view: "all",
      q: "",
      role: [],
      sort: [{ key: "name", dir: "asc" }],
      page: 1,
      pageSize: 25,
      more: [],
      adv: [],
      cols: null,
      saved: null,
    });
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
      more: [{ property: "party_roles", op: "any", value: ["adverse_party"] }],
      adv: [],
      cols: null,
      saved: null,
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
      more: [],
      adv: [],
      cols: null,
      saved: null,
      card: null,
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
      more: [],
      adv: [[{ property: "fee_terms", op: "any", value: ["hourly", "flat_fee"] }]],
      cols: [{ key: "number", width: 120 }],
      saved: null,
      card: ["client", "next_task"],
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

describe("a saved view's address", () => {
  const VIEW = "00000000-0000-4000-8000-0000000000d1";
  const saved = { id: VIEW, params: "status=lead&practice=Commercial&sort=-last_activity" };
  const opened = (address: string) => openSavedView(parseClientQuery, saved, new URLSearchParams(address));

  it("is just the view while it shows what was saved, with the search, the page and the page size", () => {
    const q = opened(`view=${VIEW}&q=smith&page=2&pageSize=50&status=former`);
    expect(q).toEqual({
      ...DEFAULT_CLIENT_QUERY,
      saved,
      status: ["lead"],
      practice: ["Commercial"],
      sort: [{ key: "last_activity", dir: "desc" }],
      q: "smith",
      page: 2,
      pageSize: 50,
    });
    expect(clientQueryToParams(q).toString()).toBe(`view=${VIEW}&q=smith&page=2&pageSize=50`);
  });

  it("carries everything once it's changed, reads back as changed, and is just the view again once changed back", () => {
    const changed: ClientQuery = { ...opened(`view=${VIEW}`), status: ["lead", "client"] as ClientStatus[] };
    const address = clientQueryToParams(changed).toString();
    expect(address).toBe(`view=${VIEW}&status=lead&status=client&practice=Commercial&sort=-last_activity&edited=1`);
    expect(opened(address)).toEqual(changed);
    expect(clientQueryToParams({ ...changed, status: ["lead"] }).toString()).toBe(`view=${VIEW}`);
  });

  it("is asked for by its id, never by a built-in view's key, and parsing alone never applies it", () => {
    expect(askedView(new URLSearchParams(`view=${VIEW.toUpperCase()}&edited=1`))).toEqual({ id: VIEW, edited: true });
    expect(askedView(new URLSearchParams(`view=${VIEW}`))).toEqual({ id: VIEW, edited: false });
    expect(askedView(new URLSearchParams("view=leads"))).toBeNull();
    expect(askedView(new URLSearchParams("view=not-a-view"))).toBeNull();
    expect(parseClientQuery(new URLSearchParams(`view=${VIEW}&edited=1`))).toEqual(DEFAULT_CLIENT_QUERY);
  });
});

describe("what a view keeps when it's saved", () => {
  const kept = (params: string | null) => (params === null ? null : [...new URLSearchParams(params).keys()]);
  const more = (params: string | null) => JSON.parse(new URLSearchParams(params ?? "").get("more") ?? "[]");

  it("is its filters, columns and sort, without the search, the page, the page size or the view", () => {
    const q: ClientQuery = { ...DEFAULT_CLIENT_QUERY, q: "smith", page: 3, pageSize: 50, practice: ["Commercial"], sort: [{ key: "created", dir: "desc" }] };
    expect(kept(clientViewParams(q))).toEqual(["practice", "sort"]);
    const saved = { ...q, saved: { id: "00000000-0000-4000-8000-0000000000d1", params: "" } };
    expect(kept(clientViewParams(saved))).toEqual(["practice", "sort"]);
  });

  it("makes a built-in view's own filter a More chip, so the saved view shows the same records", () => {
    expect(more(clientViewParams({ ...DEFAULT_CLIENT_QUERY, view: "mine" }))).toEqual([["responsible_id", "any", ["me"]]]);
    expect(more(clientViewParams({ ...DEFAULT_CLIENT_QUERY, view: "leads" }))).toEqual([["status", "any", ["lead"]]]);
    expect(more(clientViewParams({ ...DEFAULT_CLIENT_QUERY, view: "attention" }))).toEqual([["attention", "is", true]]);
    expect(more(personViewParams({ ...DEFAULT_PERSON_QUERY, view: "contacts" }))).toEqual([["client_name", "known"]]);
    expect(more(personViewParams({ ...DEFAULT_PERSON_QUERY, view: "individuals" }))).toEqual([["record", "any", ["client"]]]);
    expect(more(personViewParams({ ...DEFAULT_PERSON_QUERY, view: "parties" }))).toEqual([["party_roles", "known"]]);
    expect(more(matterViewParams({ ...DEFAULT_MATTER_QUERY, view: "mine" }))).toEqual([["lead_id", "any", ["me"]]]);
    expect(more(matterViewParams({ ...DEFAULT_MATTER_QUERY, view: "intake" }))).toEqual([["status", "any", ["intake"]]]);
    expect(more(matterViewParams({ ...DEFAULT_MATTER_QUERY, view: "stalled" }))).toEqual([["stalled", "is", true]]);
    // Added after the chips already there.
    const chip = { property: "source", op: "contains" as const, value: "referral" };
    expect(more(clientViewParams({ ...DEFAULT_CLIENT_QUERY, view: "leads", more: [chip] }))).toEqual([["source", "contains", "referral"], ["status", "any", ["lead"]]]);
  });

  it("can't be kept when More is already full and the view would add a chip", () => {
    const full = Array.from({ length: 10 }, (_, i) => ({ property: "source", op: "contains" as const, value: `s${i}` }));
    expect(clientViewParams({ ...DEFAULT_CLIENT_QUERY, view: "leads", more: full })).toBeNull();
    expect(more(clientViewParams({ ...DEFAULT_CLIENT_QUERY, view: "all", more: full }))).toHaveLength(10);
  });
});

describe("Table or Board, and the board's pipeline", () => {
  const PIPELINE = "00000000-0000-4000-8000-0000000000c2";
  const VIEW = "00000000-0000-4000-8000-0000000000d2";

  it("are the person's, kept across views, and never a view's", () => {
    const board: MatterQuery = { ...DEFAULT_MATTER_QUERY, view: "intake", layout: "board", pipeline: PIPELINE, practice: ["Litigation"] };
    expect([...new URLSearchParams(matterViewParams(board) ?? "").keys()]).toEqual(["practice", "more"]);
    const saved = { id: VIEW, params: "practice=Litigation" };
    const opened = openSavedView(parseMatterQuery, saved, new URLSearchParams(`view=${VIEW}&layout=board&pipeline=${PIPELINE}`));
    expect(opened).toMatchObject({ layout: "board", pipeline: PIPELINE, practice: ["Litigation"] });
    expect(matterQueryToParams(opened).toString()).toBe(`view=${VIEW}&layout=board&pipeline=${PIPELINE}`);
  });
});
