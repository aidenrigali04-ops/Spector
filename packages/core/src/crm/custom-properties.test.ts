import { describe, expect, it } from "vitest";
import { CLIENT_TABLE, shownColumns } from "./columns";
import {
  aboutKeys,
  groupProblem,
  layoutToSave,
  removedOption,
  sectionName,
  checkCustomValue,
  customColumns,
  customFilterProperties,
  customKey,
  customValueText,
  propertyKey,
  propertyOptions,
  withCustomColumns,
  type CustomProperty,
} from "./custom-properties";
import { CLIENT_PROPERTIES, filterToSql, OPS_BY_TYPE, parseConditions, parseGroups, sameState, type Bind, type Condition, type FilterContext } from "./filters";
import { clientQueryToParams, openSavedView, parseClientQuery } from "./index-query";

const ME = "00000000-0000-4000-8000-0000000000a1";
const MARCUS = "00000000-0000-4000-8000-0000000000a2";

const def = (over: Partial<CustomProperty> & Pick<CustomProperty, "key" | "type">): CustomProperty => ({
  id: `def-${over.key}`,
  object: "client",
  label: over.key,
  options: [],
  group: "Custom properties",
  description: null,
  position: 0,
  archived: false,
  ...over,
});

const referral = def({ key: "referral", label: "Referral", type: "text" });
const headcount = def({ key: "headcount", label: "Headcount", type: "number" });
const dealValue = def({ key: "deal_value", label: "Deal value", type: "money" });
const renewal = def({ key: "renewal", label: "Renewal", type: "date" });
const tier = def({
  key: "tier",
  label: "Tier",
  type: "choice",
  options: [
    { value: "gold", label: "Gold" },
    { value: "silver", label: "Silver" },
  ],
});
const partner = def({ key: "partner", label: "Relationship partner", type: "person" });
const ALL = [referral, headcount, dealValue, renewal, tier, partner];

const ok = (value: unknown) => ({ ok: true, value });
const no = (message: string) => ({ ok: false, message });

describe("a custom value", () => {
  it("text is trimmed, up to 500 characters", () => {
    expect(checkCustomValue(referral, "  Bar association ")).toEqual(ok("Bar association"));
    expect(checkCustomValue(referral, "x".repeat(500))).toEqual(ok("x".repeat(500)));
    expect(checkCustomValue(referral, "x".repeat(501))).toEqual(no("Keep it under 500 characters."));
    expect(checkCustomValue(referral, 5)).toEqual(no("Enter text."));
    // One line, as the database holds it.
    expect(checkCustomValue(referral, "Bar\nassociation")).toEqual(no("Keep it to one line."));
    expect(checkCustomValue(referral, "Bar\r\nassociation")).toEqual(no("Keep it to one line."));
    expect(checkCustomValue(referral, "\tBar association\n")).toEqual(ok("Bar association"));
  });

  it("a number is any number, written with or without commas", () => {
    expect(checkCustomValue(headcount, 42)).toEqual(ok(42));
    expect(checkCustomValue(headcount, " 1,234.5 ")).toEqual(ok(1234.5));
    expect(checkCustomValue(headcount, "-3")).toEqual(ok(-3));
    expect(checkCustomValue(headcount, "abc")).toEqual(no("Enter a number, like 42 or 3.5."));
    expect(checkCustomValue(headcount, "1e3")).toEqual(no("Enter a number, like 42 or 3.5."));
    expect(checkCustomValue(headcount, Number.NaN)).toEqual(no("Enter a number, like 42 or 3.5."));
    expect(checkCustomValue(headcount, 1e15)).toEqual(no("Enter a smaller number."));
  });

  it("money is dollars, to the cent", () => {
    expect(checkCustomValue(dealValue, "$1,250.50")).toEqual(ok(1250.5));
    expect(checkCustomValue(dealValue, 1250)).toEqual(ok(1250));
    expect(checkCustomValue(dealValue, "-$40")).toEqual(ok(-40));
    expect(checkCustomValue(dealValue, "12.345")).toEqual(no("Enter an amount to the cent, like 1,250.50."));
    expect(checkCustomValue(dealValue, 12.345)).toEqual(no("Enter an amount to the cent, like 1,250.50."));
    expect(checkCustomValue(dealValue, "ten")).toEqual(no("Enter an amount in dollars, like 1,250.50."));
    expect(checkCustomValue(dealValue, 1e13)).toEqual(no("Enter a smaller amount."));
  });

  it("a date is a real day", () => {
    expect(checkCustomValue(renewal, "2026-02-28")).toEqual(ok("2026-02-28"));
    expect(checkCustomValue(renewal, "2026-02-30")).toEqual(no("Enter a date like 2021-03-15."));
    expect(checkCustomValue(renewal, "Feb 2")).toEqual(no("Enter a date like 2021-03-15."));
  });

  it("a choice is one of its options, named in the message", () => {
    expect(checkCustomValue(tier, "gold")).toEqual(ok("gold"));
    expect(checkCustomValue(tier, "bronze")).toEqual(no("Choose Gold or Silver."));
    const many = def({
      key: "region",
      type: "choice",
      options: ["a", "b", "c", "d", "e", "f", "g"].map((v) => ({ value: v, label: v.toUpperCase() })),
    });
    expect(checkCustomValue(many, "z")).toEqual(no("Choose one of the options."));
  });

  it("a choice isn't changed to an archived option, and the message names only the live ones", () => {
    const retired = def({ ...tier, options: [...tier.options, { value: "bronze", label: "Bronze", archived: true }] });
    expect(checkCustomValue(retired, "bronze")).toEqual(no("Choose Gold or Silver."));
    expect(checkCustomValue(retired, "silver")).toEqual(ok("silver"));
  });

  it("a person is someone's id", () => {
    expect(checkCustomValue(partner, MARCUS.toUpperCase())).toEqual(ok(MARCUS));
    expect(checkCustomValue(partner, "Marcus")).toEqual(no("Choose someone in your firm."));
  });

  it("an empty value clears it, whatever the type", () => {
    for (const d of ALL) {
      expect(checkCustomValue(d, null)).toEqual(ok(null));
      expect(checkCustomValue(d, undefined)).toEqual(ok(null));
      expect(checkCustomValue(d, "  ")).toEqual(ok(null));
    }
  });

  it("an archived property's values can't be changed", () => {
    expect(checkCustomValue({ ...referral, archived: true }, "Bar association")).toEqual(no("Restore this property to change its values."));
  });
});

describe("a property's key", () => {
  it("is read from the address only when the database would take it", () => {
    expect(customKey("properties.tier")).toBe("tier");
    expect(customKey("properties.deal_value_2")).toBe("deal_value_2");
    expect(customKey("properties.Tier")).toBeNull();
    expect(customKey("properties.x') or true --")).toBeNull();
    expect(customKey(`properties.${"a".repeat(41)}`)).toBeNull();
    expect(customKey("tier")).toBeNull();
    expect(customKey("properties.")).toBeNull();
  });

  it("is made from the label, unique among the kind's keys, archived ones too", () => {
    expect(propertyKey("Deal value", [])).toBe("deal_value");
    expect(propertyKey("Référé date", [])).toBe("refere_date");
    expect(propertyKey("2nd chair", [])).toBe("p_2nd_chair");
    expect(propertyKey("!!!", [])).toBe("property");
    expect(propertyKey("Deal value", ["deal_value", "deal_value_2"])).toBe("deal_value_3");
    const long = propertyKey("A very long label that goes on and on past forty characters", []);
    expect(long).toMatch(/^[a-z][a-z0-9_]{0,39}$/);
    expect(propertyKey("A very long label that goes on and on past forty characters", [long])).toMatch(/^[a-z][a-z0-9_]{0,37}_2$/);
  });
});

// Monday, December 7, 2026, 9 AM in New York.
const ctx: FilterContext = { now: new Date("2026-12-07T14:00:00Z"), timeZone: "America/New_York", me: ME, segments: new Map() };
const show: Bind = (v) => `⟨${typeof v === "string" ? v : JSON.stringify(v)}⟩`;
const custom = customFilterProperties(ALL);
const one = (condition: Condition) => filterToSql({ more: [condition], adv: [] }, [...CLIENT_PROPERTIES, ...custom], ctx, show);

describe("filtering on a custom property", () => {
  it("offers each live property, by a key the address can't confuse with a built-in one", () => {
    expect(custom.map((p) => [p.key, p.label, p.type])).toEqual([
      ["properties.referral", "Referral", "text"],
      ["properties.headcount", "Headcount", "decimal"],
      ["properties.deal_value", "Deal value", "decimal"],
      ["properties.renewal", "Renewal", "date"],
      ["properties.tier", "Tier", "choice"],
      ["properties.partner", "Relationship partner", "member"],
    ]);
    expect(custom.find((p) => p.key === "properties.tier")?.options).toEqual(tier.options);
    // An archived option is still found by a filter, after the live ones and marked, to find the records that hold it.
    const retired = def({ ...tier, options: [{ value: "bronze", label: "Bronze", archived: true }, ...tier.options] });
    expect(customFilterProperties([retired])[0]?.options).toEqual([...tier.options, { value: "bronze", label: "Bronze (archived)" }]);
    expect(OPS_BY_TYPE.decimal).toEqual(["eq", "gt", "lt", "known", "unknown"]);
  });

  it("is one SQL condition per type, over the record's own values", () => {
    expect(one({ property: "properties.referral", op: "contains", value: "Bar" })).toBe("((properties ->> 'referral') ~* ⟨Bar⟩)");
    expect(one({ property: "properties.headcount", op: "gt", value: 2.5 })).toBe(
      "((case when jsonb_typeof(properties -> 'headcount') = 'number' then (properties ->> 'headcount')::numeric end) > ⟨2.5⟩)",
    );
    expect(one({ property: "properties.deal_value", op: "eq", value: "1250.5" })).toBe(
      "((case when jsonb_typeof(properties -> 'deal_value') = 'number' then (properties ->> 'deal_value')::numeric end) = ⟨1250.5⟩)",
    );
    expect(one({ property: "properties.deal_value", op: "unknown" })).toBe(
      "((case when jsonb_typeof(properties -> 'deal_value') = 'number' then (properties ->> 'deal_value')::numeric end) is null)",
    );
    expect(one({ property: "properties.renewal", op: "before", value: "2027-01-01" })).toBe(
      "((case when jsonb_typeof(properties -> 'renewal') = 'string' then (properties ->> 'renewal')::date end) < ⟨2027-01-01⟩::date)",
    );
    expect(one({ property: "properties.tier", op: "any", value: ["gold", "bronze"] })).toBe("((properties ->> 'tier')::text = any(⟨[\"gold\"]⟩::text[]))");
    expect(one({ property: "properties.partner", op: "none", value: ["me"] })).toBe(
      `((properties ->> 'partner') is null or not ((properties ->> 'partner')::text = any(⟨["${ME}"]⟩::text[])))`,
    );
  });

  it("never names a key the database wouldn't take, and drops a condition on one", () => {
    const hostile = def({ key: "x') or true --", type: "text" });
    const upper = def({ key: "Tier", type: "text" });
    expect(customFilterProperties([hostile, upper, referral]).map((p) => p.key)).toEqual(["properties.referral"]);
    const props = [...CLIENT_PROPERTIES, ...customFilterProperties([hostile, upper])];
    expect(filterToSql({ more: [{ property: "properties.x') or true --", op: "known" }], adv: [] }, props, ctx, show)).toBeNull();
    expect(parseConditions(JSON.stringify([["properties.x') or true --", "known"]]), props)).toEqual([]);
  });

  it("leaves an archived property out: it isn't filtered on", () => {
    expect(customFilterProperties([{ ...tier, archived: true }, referral]).map((p) => p.key)).toEqual(["properties.referral"]);
  });

  it("is kept in the address like any other filter", () => {
    const props = [...CLIENT_PROPERTIES, ...custom];
    expect(parseConditions(JSON.stringify([["properties.tier", "any", ["gold"]], ["properties.headcount", "lt", "12.5"]]), props)).toEqual([
      { property: "properties.tier", op: "any", value: ["gold"] },
      { property: "properties.headcount", op: "lt", value: 12.5 },
    ]);
  });
});

describe("a custom property in the address", () => {
  const address = (more: unknown[], extra: Record<string, string> = {}) => new URLSearchParams({ more: JSON.stringify(more), ...extra });

  it("keeps a custom filter by its shape, without the firm's properties, so a link or a view reads the same anywhere", () => {
    const query = parseClientQuery(address([["properties.tier", "any", ["gold"]], ["properties.deal_value_2", "gt", 5000], ["properties.renewal", "unknown"]]));
    expect(query.more).toEqual([
      { property: "properties.tier", op: "any", value: ["gold"] },
      { property: "properties.deal_value_2", op: "gt", value: 5000 },
      { property: "properties.renewal", op: "unknown" },
    ]);
    expect(parseClientQuery(clientQueryToParams(query)).more).toEqual(query.more);
    expect(parseGroups(JSON.stringify([[["properties.referral", "contains", "Bar"]]]), CLIENT_PROPERTIES)).toEqual([
      [{ property: "properties.referral", op: "contains", value: "Bar" }],
    ]);
  });

  it("drops a custom filter that isn't the shape of one", () => {
    const long = "x".repeat(501);
    const query = parseClientQuery(
      address([
        ["properties.Tier", "any", ["gold"]],
        ["properties.x') or true --", "known"],
        ["properties.tier", "drop table", ["gold"]],
        ["properties.tier", "any", { gold: true }],
        ["properties.tier", "any", [1, 2]],
        ["properties.tier", "any", []],
        ["properties.referral", "contains", long],
        ["properties.referral", "contains", "  "],
        ["properties.headcount", "gt", Number.POSITIVE_INFINITY],
        ["properties.tier", "any", Array.from({ length: 101 }, (_, i) => `o${i}`)],
        ["properties.tier", "segment"],
        ["custom.tier", "known"],
      ]),
    );
    expect(query.more).toEqual([]);
  });

  it("narrows nothing until the firm's live property checks it, and then only as its type allows", () => {
    const kept = parseClientQuery(address([["properties.tier", "any", ["gold"]], ["properties.tier", "gt", 5]])).more;
    // Without the property (it's archived, or never was): nothing narrowed, never the whole firm by mistake.
    expect(filterToSql({ more: kept, adv: [] }, CLIENT_PROPERTIES, ctx, show)).toBeNull();
    expect(filterToSql({ more: kept, adv: [] }, [...CLIENT_PROPERTIES, ...custom], ctx, show)).toBe(
      "((properties ->> 'tier')::text = any(⟨[\"gold\"]⟩::text[]))",
    );
    // An archived property's filter narrows nothing, and narrows again once it's restored.
    expect(filterToSql({ more: kept, adv: [] }, [...CLIENT_PROPERTIES, ...customFilterProperties([{ ...tier, archived: true }])], ctx, show)).toBeNull();
  });

  it("names a custom column in the address, digits and all", () => {
    const query = parseClientQuery(new URLSearchParams({ cols: "status,properties.deal_value_2:200,properties.Bad,properties.tier" }));
    expect(query.cols).toEqual([
      { key: "status", width: null },
      { key: "properties.deal_value_2", width: 200 },
      { key: "properties.tier", width: null },
    ]);
    expect(clientQueryToParams(query).get("cols")).toBe("status,properties.deal_value_2:200,properties.tier");
  });

  it("leaves a saved view with a custom filter unchanged as it's opened", () => {
    const params = "more=" + encodeURIComponent(JSON.stringify([["properties.tier", "any", ["gold"]]])) + "&cols=properties.tier";
    const query = openSavedView(parseClientQuery, { id: "6f1c1d1e-5b8a-4c3e-9a51-3d0b2a7c9e11", params }, new URLSearchParams());
    expect(query.more).toEqual([{ property: "properties.tier", op: "any", value: ["gold"] }]);
    expect(sameState(query, parseClientQuery(new URLSearchParams(params)))).toBe(true);
    expect(clientQueryToParams(query).toString()).toBe("view=6f1c1d1e-5b8a-4c3e-9a51-3d0b2a7c9e11");
  });
});

describe("a custom column", () => {
  it("is one per live property, sized for its type", () => {
    expect(customColumns(ALL)).toEqual([
      { key: "properties.referral", label: "Referral", width: 200 },
      { key: "properties.headcount", label: "Headcount", width: 144, align: "right" },
      { key: "properties.deal_value", label: "Deal value", width: 144, align: "right" },
      { key: "properties.renewal", label: "Renewal", width: 128 },
      { key: "properties.tier", label: "Tier", width: 168 },
      { key: "properties.partner", label: "Relationship partner", width: 184 },
    ]);
    expect(customColumns([{ ...tier, archived: true }, def({ key: "Bad key", type: "text" })])).toEqual([]);
  });

  it("is offered after the table's own, and shown where the address names it", () => {
    const table = withCustomColumns(CLIENT_TABLE, [tier]);
    expect(table.columns.at(-1)?.key).toBe("properties.tier");
    expect(table.defaults).toBe(CLIENT_TABLE.defaults);
    expect(shownColumns(table, [{ key: "properties.tier", width: null }]).map((c) => c.key)).toEqual(["name", "properties.tier"]);
    // A column for a property that's gone (or archived) is left out, as any unknown column is.
    expect(shownColumns(withCustomColumns(CLIENT_TABLE, []), [{ key: "properties.tier", width: null }]).map((c) => c.key)).toEqual(["name"]);
  });
});

describe("a custom value as text", () => {
  const names = new Map([[MARCUS, "Marcus Hale"]]);
  const text = (d: CustomProperty, v: unknown) => customValueText(d, v, { nameOf: (id) => names.get(id) });

  it("reads as people write it", () => {
    expect(text(dealValue, 1250.5)).toBe("$1,250.50");
    expect(text(dealValue, -40)).toBe("-$40.00");
    expect(text(headcount, 1234.5)).toBe("1,234.5");
    expect(text(tier, "gold")).toBe("Gold");
    expect(text(partner, MARCUS)).toBe("Marcus Hale");
    expect(text(referral, "Bar association")).toBe("Bar association");
    expect(text(renewal, "2026-03-15")).toBe("2026-03-15");
    expect(customValueText(renewal, "2026-03-15", { day: (d) => `day ${d}` })).toBe("day 2026-03-15");
  });

  it("is nothing when there's no value, and says so when its person or option is gone", () => {
    for (const d of ALL) expect(text(d, null)).toBeNull();
    expect(text(partner, "00000000-0000-4000-8000-0000000000ff")).toBe("Former member");
    expect(text(tier, "platinum")).toBe("platinum");
    // An archived option is still shown on the records that hold it.
    expect(text(def({ ...tier, options: [{ value: "bronze", label: "Bronze", archived: true }] }), "bronze")).toBe("Bronze");
  });
});

describe("a choice's options", () => {
  it("are its labels, trimmed, each with a value the records keep", () => {
    expect(propertyOptions([{ label: " Gold " }, { label: "" }, { label: "Silver tier" }, { label: "Café" }])).toEqual({
      ok: true,
      options: [
        { value: "gold", label: "Gold" },
        { value: "silver_tier", label: "Silver tier" },
        { value: "cafe", label: "Café" },
      ],
    });
  });

  it("keep the values they have, so renaming an option keeps the records that hold it", () => {
    expect(propertyOptions([{ label: "Platinum", value: "gold" }, { label: "Gold" }])).toEqual({
      ok: true,
      options: [
        { value: "gold", label: "Platinum" },
        { value: "gold_2", label: "Gold" },
      ],
    });
    // A value the database wouldn't take is made anew.
    expect(propertyOptions([{ label: "Gold", value: "Gold!" }])).toEqual({ ok: true, options: [{ value: "gold", label: "Gold" }] });
    expect(propertyOptions([{ label: "???" }, { label: "2027" }])).toEqual({
      ok: true,
      options: [
        { value: "option", label: "???" },
        { value: "2027", label: "2027" },
      ],
    });
  });

  it("are at least one, at most 100, each named once and briefly", () => {
    expect(propertyOptions([{ label: " " }])).toEqual({ ok: false, message: "Add at least one option." });
    expect(propertyOptions(Array.from({ length: 101 }, (_, i) => ({ label: `Option ${i}` })))).toEqual({
      ok: false,
      message: "A choice holds at most 100 options.",
    });
    expect(propertyOptions([{ label: "Gold" }, { label: "gold " }])).toEqual({ ok: false, message: "Gold is listed twice." });
    expect(propertyOptions([{ label: "x".repeat(81) }])).toEqual({ ok: false, message: "Keep each option under 80 characters." });
  });

  it("keep an archived option archived, with its value, and at least one that people can choose", () => {
    expect(propertyOptions([{ label: "Gold", value: "gold", archived: true }, { label: "Silver", value: "silver" }, { label: "Bronze" }])).toEqual({
      ok: true,
      options: [
        { value: "gold", label: "Gold", archived: true },
        { value: "silver", label: "Silver" },
        { value: "bronze", label: "Bronze" },
      ],
    });
    // Only an option the property has can be archived; a new row is just an option.
    expect(propertyOptions([{ label: "Gold", archived: true }])).toEqual({ ok: true, options: [{ value: "gold", label: "Gold" }] });
    expect(propertyOptions([{ label: "Gold", value: "gold", archived: true }])).toEqual({ ok: false, message: "Keep at least one option people can choose." });
    // 100 live ones, and archived ones past that.
    const many = Array.from({ length: 100 }, (_, i) => ({ label: `Option ${i}` }));
    expect(propertyOptions([...many, { label: "Old", value: "old", archived: true }]).ok).toBe(true);
    // A new option named as an archived one: that one is restored instead.
    expect(propertyOptions([{ label: "Gold", value: "gold", archived: true }, { label: "gold" }])).toEqual({
      ok: false,
      message: "Gold is archived. Restore it rather than adding it again.",
    });
  });

  it("are archived rather than taken away", () => {
    const saved = [
      { value: "gold", label: "Gold" },
      { value: "silver", label: "Silver", archived: true },
    ];
    expect(removedOption(saved, [{ value: "gold", label: "Gold partner" }, { value: "silver", label: "Silver" }, { value: "new", label: "New" }])).toBeNull();
    expect(removedOption(saved, [{ value: "gold", label: "Gold" }])).toBe("Silver");
    expect(removedOption(saved, [{ value: "silver", label: "Silver", archived: true }])).toBe("Gold");
  });
});

describe("a record's About card", () => {
  const fax = def({ key: "fax", type: "text", archived: true });
  const defs = [referral, headcount, tier, fax];

  it("shows every live property in its group's order while the firm has no layout", () => {
    expect(aboutKeys(defs, null)).toEqual(["referral", "headcount", "tier"]);
  });

  it("shows the layout's properties in its order, leaving out one archived or gone since", () => {
    expect(aboutKeys(defs, ["tier", "fax", "deleted_since", "referral"])).toEqual(["tier", "referral"]);
    // An empty layout is a choice: About shows none of the firm's own.
    expect(aboutKeys(defs, [])).toEqual([]);
  });
});

describe("a layout as it's saved", () => {
  it("keeps an archived property where it was, so it's back in its place once restored", () => {
    // Saved: fax (archived since), tier, referral. Chosen now: referral, tier, then headcount added.
    expect(layoutToSave(["fax", "tier", "referral"], ["referral", "tier", "headcount"], ["fax"])).toEqual(["fax", "referral", "tier", "headcount"]);
    expect(layoutToSave(["tier", "fax", "referral"], ["referral"], ["fax"])).toEqual(["referral", "fax"]);
  });

  it("keeps archived slots up to 1000 keys, dropping the last of them past that, never one chosen", () => {
    const old = Array.from({ length: 1000 }, (_, i) => `old_${i}`);
    const saved = layoutToSave(old, ["tier", "referral"], old);
    expect(saved).toHaveLength(1000);
    expect(saved.slice(-3)).toEqual(["old_997", "tier", "referral"]);
  });

  it("is what was chosen when nothing was saved, or nothing saved is archived", () => {
    expect(layoutToSave(null, ["tier", "referral"], ["fax"])).toEqual(["tier", "referral"]);
    expect(layoutToSave(["referral", "tier"], ["tier"], [])).toEqual(["tier"]);
  });
});

describe("a property's group", () => {
  it("can't be named as Spector's own section of that kind of record", () => {
    expect(sectionName("client")).toBe("Client information");
    expect(sectionName("person")).toBe("Contact information");
    expect(sectionName("matter")).toBe("Matter information");
    expect(groupProblem("client", " client INFORMATION ")).toBe("Client information is Spector's own section. Name the group something else.");
    expect(groupProblem("client", "Matter information")).toBeNull();
    expect(groupProblem("matter", "Deal terms")).toBeNull();
  });
});
