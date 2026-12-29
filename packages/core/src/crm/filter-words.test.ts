import { describe, expect, it } from "vitest";
import { leavesOutNeverActive, placeClientFilters, placeMatterFilters, placePersonFilters, saysWhatToShow } from "./filter-words";
import type { Condition } from "./filters";
import { clientQueryToParams, DEFAULT_CLIENT_QUERY, DEFAULT_MATTER_QUERY, DEFAULT_PERSON_QUERY, parseClientQuery } from "./index-query";

const DANA = "11111111-1111-4111-8111-111111111111";
const LITIGATION: Condition = { property: "practice_area", op: "any", value: ["Litigation"] };
const FORMER: Condition = { property: "status", op: "any", value: ["former"] };
const REFERRAL: Condition = { property: "source", op: "contains", value: "referral" };
const quiet = (days: number): Condition => ({ property: "last_activity_at", op: "over_days", value: days });

describe("filters made from words", () => {
  it("go where a person would put them: a quick filter that says the same, else a chip", () => {
    const got = placeClientFilters({ ...DEFAULT_CLIENT_QUERY, q: "litigation clients from a referral", page: 3 }, [[LITIGATION, { property: "responsible_id", op: "any", value: [DANA] }, quiet(30), REFERRAL]])!;
    expect(got).toMatchObject({ replaced: false, query: { q: "", page: 1, practice: ["Litigation"], attorney: [DANA], activity: "over30d", more: [REFERRAL], adv: [] } });
    // The address keeps them, so a reload and a copied link show the same.
    expect(parseClientQuery(clientQueryToParams(got.query))).toEqual(got.query);
    expect(placeMatterFilters(DEFAULT_MATTER_QUERY, [[LITIGATION, { property: "lead_id", op: "any", value: [DANA] }, { property: "status", op: "any", value: ["open"] }]])!.query).toMatchObject({ practice: ["Litigation"], lead: [DANA], status: ["open"], more: [] });
    expect(placePersonFilters(DEFAULT_PERSON_QUERY, [[{ property: "contact_roles", op: "any", value: ["billing_contact"] }]])!.query.more).toHaveLength(1);
  });

  it("are chips when a quick filter can't say them: Me, none of, a period it doesn't have, two on one property", () => {
    const more = (...conditions: Condition[]) => {
      const { query } = placeClientFilters(DEFAULT_CLIENT_QUERY, [conditions])!;
      expect(query).toMatchObject({ attorney: [], status: [], practice: [], activity: null });
      return query.more;
    };
    const cases: Condition[][] = [
      [{ property: "responsible_id", op: "any", value: ["me"] }],
      [{ property: "status", op: "none", value: ["former"] }],
      [quiet(45)],
      [{ property: "last_activity_at", op: "after", value: "2026-03-01" }, { property: "last_activity_at", op: "before", value: "2026-06-01" }],
    ];
    for (const conditions of cases) expect(more(...conditions)).toEqual(conditions);
  });

  it("take the place of what was on the same property, and leave the rest on", () => {
    const was = { ...DEFAULT_CLIENT_QUERY, status: ["client" as const], practice: ["Maritime"], more: [REFERRAL, { property: "status", op: "none", value: ["lead"] } as Condition], view: "mine" as const };
    const { query } = placeClientFilters(was, [[FORMER]])!;
    expect(query).toMatchObject({ view: "mine", status: ["former"], practice: ["Maritime"], more: [REFERRAL] });
    // Said another way than its quick filter can, that one goes off.
    expect(placeClientFilters(was, [[{ property: "practice_area", op: "none", value: ["Litigation"] }]])!.query).toMatchObject({ practice: [], status: ["client"] });
  });

  it("in more than one group are Advanced filters, and say when others gave way", () => {
    const groups = [[LITIGATION], [FORMER, REFERRAL]];
    expect(placeClientFilters({ ...DEFAULT_CLIENT_QUERY, more: [REFERRAL] }, groups)).toMatchObject({ replaced: false, query: { adv: groups, more: [REFERRAL] } });
    expect(placeClientFilters({ ...DEFAULT_CLIENT_QUERY, adv: [[FORMER]] }, groups)).toMatchObject({ replaced: true, query: { adv: groups } });
  });

  it("aren't put on in part when there's no room", () => {
    const full = Array.from({ length: 10 }, (_, i): Condition => ({ property: i % 2 ? "email" : "phone", op: "contains", value: String(i) }));
    expect(placeClientFilters({ ...DEFAULT_CLIENT_QUERY, more: full }, [[REFERRAL]])).toBeNull();
    expect(placeClientFilters({ ...DEFAULT_CLIENT_QUERY, more: full }, [[LITIGATION]])).not.toBeNull();
  });
});

describe("what's said beside them", () => {
  it("is that nobody without any activity is in it, when the filters are on when it last was", () => {
    expect(leavesOutNeverActive([[LITIGATION, quiet(60)]])).toBe(true);
    expect(leavesOutNeverActive([[quiet(60)], [{ property: "last_activity_at", op: "unknown" }]])).toBe(false);
    expect(leavesOutNeverActive([[{ property: "last_activity_at", op: "last_days", value: 7 }]])).toBe(false);
  });
});

describe("a search that says what to show", () => {
  it("is a few words, and not a name of one or two or a number", () => {
    for (const said of ["open litigation clients", "leads quiet for 30 days"]) expect(saysWhatToShow(said)).toBe(true);
    for (const name of ["", "Marcus Hale", "Bellhaven", "2026-0001", "(206) 555 0100 22"]) expect(saysWhatToShow(name)).toBe(false);
  });
});
