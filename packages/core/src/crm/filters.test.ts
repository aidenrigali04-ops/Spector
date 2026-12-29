import { describe, expect, it } from "vitest";
import {
  CLIENT_PROPERTIES,
  conditionsParam,
  filterToSql,
  groupsParam,
  MATTER_PROPERTIES,
  namedSegments,
  normalizeCondition,
  OPS_BY_TYPE,
  parseConditions,
  parseGroups,
  PERSON_PROPERTIES,
  sameState,
  segmentKeepProblem,
  type Bind,
  type Condition,
  type FilterContext,
  type FilterProperty,
  type Segment,
} from "./filters";
import { parseClientQuery, parseMatterQuery } from "./index-query";

const ME = "00000000-0000-4000-8000-0000000000a1";
const MARCUS = "00000000-0000-4000-8000-0000000000a2";
const SPRING = "00000000-0000-4000-8000-00000000c001";
const FOLLOWED = "00000000-0000-4000-8000-00000000c002";
const NESTED = "00000000-0000-4000-8000-00000000c003";
const EMPTY = "00000000-0000-4000-8000-00000000c004";
const DEEP = "00000000-0000-4000-8000-00000000c005";
const GONE = "00000000-0000-4000-8000-00000000c0ff";

const segments = new Map<string, Segment>([
  [SPRING, { id: SPRING, kind: "fixed", params: null }],
  [FOLLOWED, { id: FOLLOWED, kind: "filter", params: `more=${encodeURIComponent('[["status","any",["lead"]],["source","contains","Referral"]]')}` }],
  [NESTED, { id: NESTED, kind: "filter", params: `more=${encodeURIComponent(`[["status","any",["client"]],["segment","in","${SPRING}"]]`)}` }],
  [EMPTY, { id: EMPTY, kind: "filter", params: "" }],
  [DEEP, { id: DEEP, kind: "filter", params: `more=${encodeURIComponent(`[["status","any",["client"]],["segment","in","${FOLLOWED}"]]`)}` }],
]);
// Monday, December 7, 2026, 9 AM in New York.
const ctx: FilterContext = { now: new Date("2026-12-07T14:00:00Z"), timeZone: "America/New_York", me: ME, segments };

/** Shows each value where its placeholder goes: a string as itself, anything else as JSON. */
const show: Bind = (v) => `⟨${typeof v === "string" ? v : JSON.stringify(v)}⟩`;
const sql = (filters: { more: Condition[]; adv: Condition[][] }, properties: readonly FilterProperty[] = CLIENT_PROPERTIES) =>
  filterToSql(filters, properties, ctx, show);

/** The SQL for one condition, without the parentheses around it. */
function tree(condition: Condition, properties: readonly FilterProperty[] = CLIENT_PROPERTIES, at: FilterContext = ctx): string | null {
  const out = filterToSql({ more: [condition], adv: [] }, properties, at, show);
  if (out === null) return null;
  expect(out.startsWith("(") && out.endsWith(")")).toBe(true);
  return out.slice(1, -1);
}

describe("the operators", () => {
  it("are the ones each type allows", () => {
    expect(OPS_BY_TYPE.text).toEqual(["contains", "not_contains", "is", "is_not", "known", "unknown"]);
    expect(OPS_BY_TYPE.choice).toEqual(["any", "none", "known", "unknown"]);
    expect(OPS_BY_TYPE.member).toEqual(["any", "none", "known", "unknown"]);
    expect(OPS_BY_TYPE.number).toEqual(["eq", "gt", "lt"]);
    expect(OPS_BY_TYPE.date).toEqual(["on", "before", "after", "last_days", "over_days", "known", "unknown"]);
    expect(OPS_BY_TYPE.datetime).toEqual(OPS_BY_TYPE.date);
    expect(OPS_BY_TYPE.boolean).toEqual(["is"]);
    expect(OPS_BY_TYPE.tags).toEqual(["any", "all", "none", "known", "unknown"]);
    expect(OPS_BY_TYPE.matter).toEqual(["has", "has_none"]);
    expect(OPS_BY_TYPE.segment).toEqual(["in", "not_in"]);
    // Each list's properties are unique, and each one's type is one the operators know.
    for (const list of [CLIENT_PROPERTIES, PERSON_PROPERTIES, MATTER_PROPERTIES]) {
      expect(new Set(list.map((p) => p.key)).size).toBe(list.length);
      for (const p of list) expect(OPS_BY_TYPE[p.type]).toBeDefined();
    }
  });

  it("text: contains, is, their opposites (which keep empty values), known and unknown", () => {
    expect(tree({ property: "name", op: "contains", value: "Acme" })).toBe("name ~* ⟨Acme⟩");
    expect(tree({ property: "name", op: "not_contains", value: "Acme" })).toBe("name is null or name !~* ⟨Acme⟩");
    expect(tree({ property: "name", op: "is", value: "Acme Corp" })).toBe("name ~* ⟨^Acme Corp$⟩");
    expect(tree({ property: "name", op: "is_not", value: "Acme Corp" })).toBe("name is null or name !~* ⟨^Acme Corp$⟩");
    expect(tree({ property: "email", op: "known" })).toBe("email is not null");
    expect(tree({ property: "email", op: "unknown" })).toBe("email is null");
  });

  it("choices and members: any of, none of (which keeps empty values), and me", () => {
    expect(tree({ property: "status", op: "any", value: ["lead", "client"] })).toBe('status::text = any(⟨["lead","client"]⟩::text[])');
    expect(tree({ property: "status", op: "none", value: ["lead"] })).toBe('status is null or not (status::text = any(⟨["lead"]⟩::text[]))');
    expect(tree({ property: "responsible_id", op: "any", value: ["me", MARCUS] })).toBe(`responsible_id::text = any(⟨["${ME}","${MARCUS}"]⟩::text[])`);
    expect(tree({ property: "responsible_id", op: "unknown" })).toBe("responsible_id is null");
    // A choice outside the list, or someone who isn't an id, is left out; with nothing left, so is the condition.
    expect(tree({ property: "status", op: "any", value: ["lead", "partner"] })).toBe('status::text = any(⟨["lead"]⟩::text[])');
    expect(tree({ property: "status", op: "any", value: ["partner"] })).toBeNull();
    expect(tree({ property: "responsible_id", op: "any", value: ["rachel"] })).toBeNull();
  });

  it("numbers and booleans", () => {
    expect(tree({ property: "open_matters", op: "eq", value: 0 })).toBe("open_matters = ⟨0⟩");
    expect(tree({ property: "open_matters", op: "gt", value: 2 })).toBe("open_matters > ⟨2⟩");
    expect(tree({ property: "overdue_tasks", op: "lt", value: "3" })).toBe("overdue_tasks < ⟨3⟩");
    expect(tree({ property: "open_matters", op: "gt", value: "lots" })).toBeNull();
    expect(tree({ property: "ai_consent", op: "is", value: true })).toBe("ai_consent is true");
    expect(tree({ property: "ai_consent", op: "is", value: false })).toBe("ai_consent is false");
    expect(tree({ property: "ai_consent", op: "is", value: "yes" })).toBeNull();
  });

  it("counts are whole numbers: a decimal reads exactly, never as an error", () => {
    expect(tree({ property: "open_matters", op: "gt", value: 2.5 })).toBe("open_matters > ⟨2⟩");
    expect(tree({ property: "open_matters", op: "lt", value: 2.5 })).toBe("open_matters < ⟨3⟩");
    expect(tree({ property: "open_matters", op: "lt", value: "-0.5" })).toBe("open_matters < ⟨0⟩");
    expect(tree({ property: "open_matters", op: "eq", value: 2.5 })).toBe("false");
  });

  it("tags: any of, all of, none of, and whether there are any", () => {
    const p = PERSON_PROPERTIES;
    expect(tree({ property: "party_roles", op: "known" }, p)).toBe("party_roles <> '{}'");
    expect(tree({ property: "party_roles", op: "unknown" }, p)).toBe("party_roles is null or party_roles = '{}'");
    expect(tree({ property: "party_roles", op: "any", value: ["adverse_party"] }, p)).toBe('party_roles && ⟨["adverse_party"]⟩::text[]');
    expect(tree({ property: "party_roles", op: "all", value: ["adverse_party", "witness"] }, p)).toBe('party_roles @> ⟨["adverse_party","witness"]⟩::text[]');
    expect(tree({ property: "party_roles", op: "none", value: ["adverse_party"] }, p)).toBe('not (party_roles && ⟨["adverse_party"]⟩::text[])');
    expect(tree({ property: "party_roles", op: "any", value: ["judge"] }, p)).toBeNull();
  });

  it("a client's matters: by status and practice area together, either alone, or any at all", () => {
    expect(tree({ property: "matters", op: "has", value: { status: ["open"], practice: ["Litigation"] } })).toBe('matter_kinds && ⟨["open|litigation"]⟩::text[]');
    expect(tree({ property: "matters", op: "has", value: { status: ["open", "intake"], practice: [] } })).toBe('matter_statuses && ⟨["open","intake"]⟩::text[]');
    expect(tree({ property: "matters", op: "has", value: { status: [], practice: ["Real Estate", "Trusts & estates"] } })).toBe(
      'matter_practices && ⟨["real estate","trusts & estates"]⟩::text[]',
    );
    expect(tree({ property: "matters", op: "has_none", value: { status: ["open"], practice: ["Litigation", "Employment"] } })).toBe(
      'not (matter_kinds && ⟨["open|litigation","open|employment"]⟩::text[])',
    );
    expect(tree({ property: "matters", op: "has", value: { status: [], practice: [] } })).toBe("matter_statuses <> '{}'");
    expect(tree({ property: "matters", op: "has_none", value: {} })).toBe("matter_statuses = '{}'");
    // A quote, a backslash or a brace is just a character: the areas travel as one parameter.
    expect(tree({ property: "matters", op: "has", value: { status: [], practice: ['Say "hi" \\ bye', "{odd}"] } })).toBe(
      'matter_practices && ⟨["say \\"hi\\" \\\\ bye","{odd}"]⟩::text[]',
    );
  });

  it("segments: a fixed one by its members, one from filters by its own filters, with a fixed one inside it", () => {
    expect(tree({ property: "segment", op: "in", value: SPRING })).toBe(`segment_ids @> array[⟨${SPRING}⟩]::uuid[]`);
    expect(tree({ property: "segment", op: "not_in", value: SPRING })).toBe(`not (segment_ids @> array[⟨${SPRING}⟩]::uuid[])`);
    expect(tree({ property: "segment", op: "in", value: FOLLOWED })).toBe('(status::text = any(⟨["lead"]⟩::text[])) and (source ~* ⟨Referral⟩)');
    expect(tree({ property: "segment", op: "not_in", value: FOLLOWED })).toBe('not ((status::text = any(⟨["lead"]⟩::text[])) and (source ~* ⟨Referral⟩))');
    // A fixed segment inside a segment from filters counts. One from filters inside another can't be read, so it holds no one.
    expect(tree({ property: "segment", op: "in", value: NESTED })).toBe(`(status::text = any(⟨["client"]⟩::text[])) and (segment_ids @> array[⟨${SPRING}⟩]::uuid[])`);
    expect(tree({ property: "segment", op: "in", value: DEEP })).toBe('(status::text = any(⟨["client"]⟩::text[])) and (false)');
    // A segment with no filters holds everything, so not being in it holds nothing.
    expect(tree({ property: "segment", op: "in", value: EMPTY })).toBeNull();
    expect(tree({ property: "segment", op: "not_in", value: EMPTY })).toBe("false");
  });

  it("a segment that's gone, or isn't this firm's, holds no one: never everyone", () => {
    expect(tree({ property: "segment", op: "in", value: GONE })).toBe("false");
    expect(tree({ property: "segment", op: "not_in", value: GONE })).toBeNull();
    expect(sql({ more: [{ property: "status", op: "any", value: ["lead"] }], adv: [[{ property: "segment", op: "in", value: GONE }]] })).toBe(
      '(status::text = any(⟨["lead"]⟩::text[])) and (((false)))',
    );
  });
});

describe("the segments a list names", () => {
  it("a deleted segment, or one from filters, can't go inside a new segment from filters; a fixed one can", () => {
    expect(segmentKeepProblem([{ property: "status", op: "any", value: ["lead"] }, { property: "segment", op: "in", value: SPRING }], segments)).toBeNull();
    expect(segmentKeepProblem([{ property: "segment", op: "not_in", value: FOLLOWED }], segments)).toBe(
      "A segment from filters can't include another segment from filters. Add its filters instead.",
    );
    expect(segmentKeepProblem([{ property: "segment", op: "in", value: GONE }], segments)).toBe("A segment in these filters was deleted. Remove it, then save.");
    expect(namedSegments([{ property: "segment", op: "in", value: GONE }, { property: "segment", op: "in", value: FOLLOWED }], segments)).toEqual({ deleted: true, fromFilters: true });
    expect(namedSegments([{ property: "segment", op: "in", value: SPRING }], segments)).toEqual({ deleted: false, fromFilters: false });
  });
});

describe("dates, in the firm's days", () => {
  it("a time is on, before or after the firm's whole day, or within whole days back", () => {
    expect(tree({ property: "last_activity_at", op: "on", value: "2026-12-04" })).toBe(
      "last_activity_at >= ⟨2026-12-04T05:00:00.000Z⟩::timestamptz and last_activity_at < ⟨2026-12-05T05:00:00.000Z⟩::timestamptz",
    );
    expect(tree({ property: "last_activity_at", op: "before", value: "2026-12-04" })).toBe("last_activity_at < ⟨2026-12-04T05:00:00.000Z⟩::timestamptz");
    expect(tree({ property: "last_activity_at", op: "after", value: "2026-12-04" })).toBe("last_activity_at >= ⟨2026-12-05T05:00:00.000Z⟩::timestamptz");
    // In the last 30 days: from midnight 30 days back, through today.
    expect(tree({ property: "last_activity_at", op: "last_days", value: 30 })).toBe(
      "last_activity_at >= ⟨2026-11-07T05:00:00.000Z⟩::timestamptz and last_activity_at < ⟨2026-12-08T05:00:00.000Z⟩::timestamptz",
    );
    // More than 90 days ago: before midnight 90 days back, in daylight time then.
    expect(tree({ property: "last_activity_at", op: "over_days", value: 90 })).toBe("last_activity_at < ⟨2026-09-08T04:00:00.000Z⟩::timestamptz");
    expect(tree({ property: "last_activity_at", op: "unknown" })).toBe("last_activity_at is null");
  });

  it("a date-only property compares days, and today is the firm's today", () => {
    expect(tree({ property: "client_since", op: "on", value: "2026-12-04" })).toBe("client_since = ⟨2026-12-04⟩::date");
    expect(tree({ property: "client_since", op: "before", value: "2026-12-04" })).toBe("client_since < ⟨2026-12-04⟩::date");
    expect(tree({ property: "client_since", op: "after", value: "2026-12-04" })).toBe("client_since > ⟨2026-12-04⟩::date");
    expect(tree({ property: "client_since", op: "last_days", value: 30 })).toBe("client_since >= ⟨2026-11-07⟩::date and client_since <= ⟨2026-12-07⟩::date");
    expect(tree({ property: "client_since", op: "over_days", value: 30 })).toBe("client_since < ⟨2026-11-07⟩::date");
    // 10 PM on December 7 in New York is already December 8 in UTC.
    const late = { ...ctx, now: new Date("2026-12-08T03:00:00Z") };
    expect(tree({ property: "client_since", op: "last_days", value: 30 }, CLIENT_PROPERTIES, late)).toBe(
      "client_since >= ⟨2026-11-07⟩::date and client_since <= ⟨2026-12-07⟩::date",
    );
  });

  it("a day that doesn't exist, or a count of days out of range, is left out", () => {
    for (const value of ["2026-02-30", "12/04/2026", "2026-12-4", ""]) expect(tree({ property: "client_since", op: "on", value })).toBeNull();
    for (const value of [0, -3, 2.5, 4000, "x"]) expect(tree({ property: "client_since", op: "last_days", value })).toBeNull();
  });
});

describe("hostile values", () => {
  it("match literally: commas, parentheses, quotes, backslashes, stars and percent signs", () => {
    expect(tree({ property: "name", op: "contains", value: "a,b)" })).toBe("name ~* ⟨a,b\\)⟩");
    expect(tree({ property: "name", op: "contains", value: 'say "hi"' })).toBe('name ~* ⟨say "hi"⟩');
    expect(tree({ property: "name", op: "contains", value: "back\\slash" })).toBe("name ~* ⟨back\\\\slash⟩");
    expect(tree({ property: "name", op: "contains", value: "a*b" })).toBe("name ~* ⟨a\\*b⟩");
    expect(tree({ property: "name", op: "contains", value: "50% off_" })).toBe("name ~* ⟨50% off_⟩");
    expect(tree({ property: "name", op: "contains", value: "(?i).*" })).toBe("name ~* ⟨\\(\\?i\\)\\.\\*⟩");
    expect(tree({ property: "status", op: "any", value: ["lead'); drop table clients; --"] })).toBeNull();
    expect(tree({ property: "source", op: "is", value: "x' or '1'='1" })).toBe("source ~* ⟨^x' or '1'='1$⟩");
  });

  it("every value is a parameter: none is ever written into the SQL", () => {
    const values: unknown[] = [];
    const bind: Bind = (v) => (values.push(v), `$${values.length}`);
    const out = filterToSql(
      {
        more: [
          { property: "source", op: "is", value: "x' or '1'='1" },
          { property: "status", op: "none", value: ["lead"] },
        ],
        adv: [[{ property: "client_since", op: "on", value: "2026-12-04" }], [{ property: "segment", op: "in", value: SPRING }]],
      },
      CLIENT_PROPERTIES,
      ctx,
      bind,
    );
    expect(out).toBe(
      "(source ~* $1) and (status is null or not (status::text = any($2::text[]))) and (((client_since = $3::date)) or ((segment_ids @> array[$4]::uuid[])))",
    );
    expect(values).toEqual(["^x' or '1'='1$", ["lead"], "2026-12-04", SPRING]);
  });

  it("a pattern matches the text itself and nothing longer, special characters and all", () => {
    for (const text of ["a,b)", "(?i).*", "a*b+c?", "back\\slash", "[x]{2}|y", "$5.00 ^ up"]) {
      const values: unknown[] = [];
      filterToSql({ more: [{ property: "name", op: "is", value: text }], adv: [] }, CLIENT_PROPERTIES, ctx, (v) => (values.push(v), "$1"));
      const pattern = new RegExp(values[0] as string, "i");
      expect(pattern.test(text.toUpperCase())).toBe(true);
      expect(pattern.test(`${text}!`)).toBe(false);
    }
  });

  it("a value that's too long, a property that doesn't exist, or an operator its type doesn't have, is dropped", () => {
    expect(tree({ property: "name", op: "contains", value: "x".repeat(5000) })).toBeNull();
    expect(tree({ property: "name", op: "contains", value: "   " })).toBeNull();
    expect(tree({ property: "password", op: "known" })).toBeNull();
    expect(tree({ property: "__proto__", op: "known" })).toBeNull();
    expect(tree({ property: "name", op: "gt", value: 3 })).toBeNull();
    expect(tree({ property: "segment", op: "in", value: "not-an-id" })).toBeNull();
  });
});

describe("the address", () => {
  const more: Condition[] = [
    { property: "status", op: "any", value: ["lead"] },
    { property: "source", op: "contains", value: "Referral, (old)" },
    { property: "client_since", op: "last_days", value: 30 },
    { property: "email", op: "unknown" },
  ];
  const adv: Condition[][] = [
    [{ property: "matters", op: "has", value: { status: ["open"], practice: ["Litigation"] } }],
    [
      { property: "status", op: "any", value: ["lead"] },
      { property: "practice_area", op: "any", value: ["Employment"] },
    ],
  ];

  it("round-trips conditions and groups as compact JSON, and leaves out what's empty", () => {
    const raw = conditionsParam(more)!;
    expect(raw).toBe('[["status","any",["lead"]],["source","contains","Referral, (old)"],["client_since","last_days",30],["email","unknown"]]');
    expect(parseConditions(raw, CLIENT_PROPERTIES)).toEqual(more);
    expect(parseGroups(groupsParam(adv), CLIENT_PROPERTIES)).toEqual(adv);
    expect(conditionsParam([])).toBeNull();
    expect(groupsParam([])).toBeNull();
    expect(groupsParam([[]])).toBeNull();
    // Through a real address and back.
    const query = parseClientQuery(new URLSearchParams({ more: raw, adv: groupsParam(adv)! }));
    expect([query.more, query.adv]).toEqual([more, adv]);
  });

  it("drops tampered JSON and anything it can't use, and keeps the rest", () => {
    for (const raw of ["not json", "{}", '{"0":["name","known"]}', "[1,2]", '"x"', "null", "[[[[[]]]]]"]) {
      expect(parseConditions(raw, CLIENT_PROPERTIES)).toEqual([]);
      expect(parseGroups(raw, CLIENT_PROPERTIES)).toEqual([]);
    }
    expect(parseConditions('[["name","contains"],["name","known",1],["nope","known"],["status","any","lead"]]', CLIENT_PROPERTIES)).toEqual([
      { property: "name", op: "known" },
      { property: "status", op: "any", value: ["lead"] },
    ]);
    expect(parseGroups('[[["nope","known"]],[["email","known"]],"x"]', CLIENT_PROPERTIES)).toEqual([[{ property: "email", op: "known" }]]);
    expect(parseConditions("[".repeat(20000), CLIENT_PROPERTIES)).toEqual([]);
  });

  it("keeps at most 10 conditions in a group and 5 groups", () => {
    const eleven = Array.from({ length: 11 }, (_, i) => ["open_matters", "gt", i]);
    expect(parseConditions(JSON.stringify(eleven), CLIENT_PROPERTIES)).toHaveLength(10);
    const six = Array.from({ length: 6 }, () => eleven);
    const groups = parseGroups(JSON.stringify(six), CLIENT_PROPERTIES);
    expect(groups.map((g) => g.length)).toEqual([10, 10, 10, 10, 10]);
  });

  it("joins the More chips and the groups: every chip, and any one group", () => {
    const lead = 'status::text = any(⟨["lead"]⟩::text[])';
    const employment = 'practice_area::text = any(⟨["Employment"]⟩::text[])';
    expect(sql({ more: more.slice(0, 1), adv })).toBe(
      `(${lead}) and (((matter_kinds && ⟨["open|litigation"]⟩::text[])) or ((${lead}) and (${employment})))`,
    );
    // Groups alone still come as one condition, so nothing around them can split them.
    expect(sql({ more: [], adv: adv.slice(1) })).toBe(`(((${lead}) and (${employment})))`);
    expect(sql({ more: [], adv: [] })).toBeNull();
    expect(sql({ more: [{ property: "nope", op: "known" }], adv: [[{ property: "nope", op: "known" }]] })).toBeNull();
  });
});

describe("sameState", () => {
  it("compares what a view saves, not the search, the page or which view is open", () => {
    const saved = parseMatterQuery(new URLSearchParams("status=open&lead=" + ME + "&more=" + encodeURIComponent('[["fee_terms","any",["hourly"]]]')));
    const same = parseMatterQuery(new URLSearchParams(`view=mine&q=smith&page=3&edited=1&lead=${ME}&status=open&more=${encodeURIComponent('[["fee_terms","any",["hourly"]]]')}`));
    expect(sameState(saved, same)).toBe(true);
    expect(sameState(saved, { ...same, status: ["open", "intake"] })).toBe(false);
    expect(sameState(saved, { ...same, more: [] })).toBe(false);
    expect(sameState(saved, { ...same, sort: [{ key: "name", dir: "asc" }] })).toBe(false);
    expect(sameState(saved, { ...same, cols: [{ key: "name", width: 240 }] })).toBe(false);
    expect(sameState(saved, { ...same, card: ["client"] })).toBe(false);
    // The order filters were picked in isn't a change; the order of columns and sorts is.
    const two = parseClientQuery(new URLSearchParams(`status=lead&status=client`));
    expect(sameState(two, { ...two, status: ["client", "lead"] })).toBe(true);
    expect(sameState({ ...two, cols: [{ key: "name", width: null }, { key: "status", width: null }] }, { ...two, cols: [{ key: "status", width: null }, { key: "name", width: null }] })).toBe(false);
  });
});

describe("columns and card fields", () => {
  it("parse forgivingly and round-trip", () => {
    const q = parseMatterQuery(new URLSearchParams("cols=name:240,client,,stage:9999,lead:20,bad key,name&card=client,lead,bogus,opened,next_task,conflicts&edited=1"));
    expect(q.cols).toEqual([
      { key: "name", width: 240 },
      { key: "client", width: null },
      { key: "stage", width: 480 },
      { key: "lead", width: 96 },
    ]);
    expect(q.card).toEqual(["client", "lead", "opened", "next_task"]);
    expect(parseMatterQuery(new URLSearchParams("")).cols).toBeNull();
    expect(parseMatterQuery(new URLSearchParams("")).card).toBeNull();
    expect(parseMatterQuery(new URLSearchParams("card=")).card).toEqual([]);
  });
});

describe("a condition being built", () => {
  it("is used only once it's whole, and is kept as the address keeps it", () => {
    expect(normalizeCondition({ property: "source", op: "contains" }, CLIENT_PROPERTIES)).toBeNull();
    expect(normalizeCondition({ property: "source", op: "contains", value: "   " }, CLIENT_PROPERTIES)).toBeNull();
    expect(normalizeCondition({ property: "status", op: "any", value: [] }, CLIENT_PROPERTIES)).toBeNull();
    expect(normalizeCondition({ property: "last_activity_at", op: "over_days", value: 0 }, CLIENT_PROPERTIES)).toBeNull();
    expect(normalizeCondition({ property: "source", op: "contains", value: "  referral " }, CLIENT_PROPERTIES)).toEqual({
      property: "source",
      op: "contains",
      value: "referral",
    });
    expect(normalizeCondition({ property: "email", op: "known", value: "ignored" }, CLIENT_PROPERTIES)).toEqual({ property: "email", op: "known" });
    expect(normalizeCondition({ property: "responsible_id", op: "any", value: ["ME", "me"] }, CLIENT_PROPERTIES)).toEqual({
      property: "responsible_id",
      op: "any",
      value: ["me"],
    });
  });

  it("keeps one on a firm's own property the list doesn't offer, as the address keeps it", () => {
    expect(normalizeCondition({ property: "properties.fax", op: "known" }, CLIENT_PROPERTIES)).toEqual({ property: "properties.fax", op: "known" });
    expect(normalizeCondition({ property: "properties.court", op: "is", value: "SDNY" }, CLIENT_PROPERTIES)).toEqual({
      property: "properties.court",
      op: "is",
      value: "SDNY",
    });
    expect(normalizeCondition({ property: "nonsense", op: "known" }, CLIENT_PROPERTIES)).toBeNull();
    expect(normalizeCondition({ property: "properties.court", op: "between", value: 1 } as unknown as Condition, CLIENT_PROPERTIES)).toBeNull();
  });
});

describe("properties that stand for a built-in view", () => {
  it("Needs attention: an overdue task, an unanswered email, a stalled matter or an overdue invoice, or none of them", () => {
    expect(tree({ property: "attention", op: "is", value: true }, CLIENT_PROPERTIES)).toBe("overdue_tasks > 0 or unanswered_emails > 0 or stalled_matters > 0 or overdue_invoices > 0");
    expect(tree({ property: "attention", op: "is", value: false }, CLIENT_PROPERTIES)).toBe("overdue_tasks = 0 and unanswered_emails = 0 and stalled_matters = 0 and overdue_invoices = 0");
  });

  it("a person's type: an individual client, or anyone else", () => {
    expect(tree({ property: "record", op: "any", value: ["client"] }, PERSON_PROPERTIES)).toBe('record::text = any(⟨["client"]⟩::text[])');
    expect(tree({ property: "record", op: "any", value: ["company"] }, PERSON_PROPERTIES)).toBeNull();
  });

  it("aren't a change a view keeps when only the page size or the saved view differs", () => {
    const q = parseClientQuery(new URLSearchParams("status=lead"));
    expect(sameState(q, { ...q, pageSize: 100, saved: { id: "00000000-0000-4000-8000-0000000000d1", params: "status=lead" } })).toBe(true);
  });
});
