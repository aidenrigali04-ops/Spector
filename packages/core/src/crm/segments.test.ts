import { describe, expect, it } from "vitest";
import { CLIENT_PROPERTIES, MATTER_PROPERTIES, parseConditions, parseGroups, PERSON_PROPERTIES, type Condition, type FilterProperty } from "./filters";
import {
  clientSegmentParams,
  DEFAULT_CLIENT_QUERY,
  DEFAULT_MATTER_QUERY,
  DEFAULT_PERSON_QUERY,
  matterSegmentParams,
  personSegmentParams,
  segmentHref,
} from "./index-query";

const PRIYA = "00000000-0000-4000-8000-0000000000d3";
const read = (params: string | null, properties: readonly FilterProperty[]) => {
  const p = new URLSearchParams(params ?? "");
  return { keys: [...p.keys()].sort(), more: parseConditions(p.get("more"), properties), adv: parseGroups(p.get("adv"), properties) };
};

describe("what a segment from filters keeps", () => {
  it("keeps a client view's filter, the quick filters and the chips as chips, never the search", () => {
    const chip: Condition = { property: "industry", op: "contains", value: "Retail" };
    const kept = read(
      clientSegmentParams({
        ...DEFAULT_CLIENT_QUERY,
        view: "leads",
        q: "acme",
        attorney: [PRIYA],
        practice: ["Real estate"],
        activity: "over30d",
        more: [chip],
        adv: [[{ property: "status", op: "any", value: ["client"] }]],
        page: 3,
      }),
      CLIENT_PROPERTIES,
    );
    expect(kept.keys).toEqual(["adv", "more"]);
    expect(kept.more).toEqual([
      { property: "status", op: "any", value: ["lead"] },
      { property: "responsible_id", op: "any", value: [PRIYA] },
      { property: "practice_area", op: "any", value: ["Real estate"] },
      { property: "last_activity_at", op: "over_days", value: 30 },
      chip,
    ]);
    expect(kept.adv).toEqual([[{ property: "status", op: "any", value: ["client"] }]]);
  });

  it("keeps last activity's windows as the days they mean", () => {
    const more = (activity: typeof DEFAULT_CLIENT_QUERY.activity) => read(clientSegmentParams({ ...DEFAULT_CLIENT_QUERY, activity }), CLIENT_PROPERTIES).more;
    expect(more("7d")).toEqual([{ property: "last_activity_at", op: "last_days", value: 7 }]);
    expect(more("over90d")).toEqual([{ property: "last_activity_at", op: "over_days", value: 90 }]);
    expect(more("never")).toEqual([{ property: "last_activity_at", op: "unknown" }]);
  });

  it("splits People's roles of both kinds into groups, since either one matches", () => {
    const group: Condition[] = [{ property: "title", op: "contains", value: "Counsel" }];
    const kept = read(personSegmentParams({ ...DEFAULT_PERSON_QUERY, role: ["primary_contact", "adverse_party"], adv: [group] }), PERSON_PROPERTIES);
    expect(kept.more).toEqual([]);
    expect(kept.adv).toEqual([
      [...group, { property: "contact_roles", op: "any", value: ["primary_contact"] }],
      [...group, { property: "party_roles", op: "any", value: ["adverse_party"] }],
    ]);
    // One kind of role is one chip.
    expect(read(personSegmentParams({ ...DEFAULT_PERSON_QUERY, view: "parties", role: ["witness"] }), PERSON_PROPERTIES).more).toEqual([
      { property: "party_roles", op: "known" },
      { property: "party_roles", op: "any", value: ["witness"] },
    ]);
  });

  it("keeps a matter view's filter and quick filters", () => {
    expect(read(matterSegmentParams({ ...DEFAULT_MATTER_QUERY, view: "stalled", lead: [PRIYA], status: ["open"] }), MATTER_PROPERTIES).more).toEqual([
      { property: "stalled", op: "is", value: true },
      { property: "lead_id", op: "any", value: [PRIYA] },
      { property: "status", op: "any", value: ["open"] },
    ]);
  });

  it("is empty when nothing narrows, and null when the filters don't fit", () => {
    expect(clientSegmentParams({ ...DEFAULT_CLIENT_QUERY, q: "acme" })).toBe("");
    const ten: Condition[] = Array.from({ length: 10 }, (_, i) => ({ property: "industry", op: "contains", value: `Retail ${i}` }));
    expect(clientSegmentParams({ ...DEFAULT_CLIENT_QUERY, status: ["lead"], more: ten })).toBeNull();
  });
});

describe("where a segment opens", () => {
  it("opens its own index, filtered by it: clients, people under Clients, or matters", () => {
    const id = "00000000-0000-4000-8000-00000000c0de";
    const more = (href: string) => parseConditions(new URL(href, "https://spector.example").searchParams.get("more"), CLIENT_PROPERTIES);
    expect(segmentHref("client", id)).toMatch(/^\/clients\?more=/);
    expect(segmentHref("person", id)).toMatch(/^\/clients\/people\?more=/);
    expect(segmentHref("matter", id)).toMatch(/^\/matters\?more=/);
    expect(more(segmentHref("person", id))).toEqual([{ property: "segment", op: "in", value: id }]);
  });
});
