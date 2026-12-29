import { CLIENT_PROPERTIES, MATTER_PROPERTIES, MATTER_STATUS_OPTIONS, normalizeCondition, PERSON_PROPERTIES, type Condition, type FilterProperty } from "@spector/core";
import type { ClientsFiltersCase } from "./clients-filters";

/*
 * The invented firm the cases for Filters in words are about. Apart from the eval itself, which needs the brain: the
 * script that builds the cases runs outside the server, where the brain can't be loaded.
 */

/** The invented firm: who is asking first, its practice areas, a segment of its clients, and a property of its own. */
export const FIRM = {
  me: "Nora Field",
  members: [
    { value: "11111111-1111-4111-8111-111111111111", label: "Nora Field" },
    { value: "22222222-2222-4222-8222-222222222222", label: "Owen Park" },
  ],
  areas: ["Employment", "Litigation", "Real estate"],
  segments: [{ value: "33333333-3333-4333-8333-333333333333", label: "Holiday card list" }],
  own: { key: "properties.retainer", label: "Retainer", type: "decimal" } satisfies FilterProperty,
} as const;

/** What a list can be filtered by there, as the server lists it. */
export function filtersAt(of: ClientsFiltersCase["of"]): FilterProperty[] {
  const areas = FIRM.areas.map((a) => ({ value: a, label: a }));
  const with_ = (p: FilterProperty): FilterProperty => {
    if (p.type === "member") return { ...p, options: [{ value: "me", label: "Me" }, ...FIRM.members] };
    if (p.type === "matter") return { ...p, options: [...MATTER_STATUS_OPTIONS, ...areas] };
    if (p.type === "segment") return { ...p, options: FIRM.segments };
    return p.type === "choice" && !p.options ? { ...p, options: areas } : p;
  };
  const its = { clients: CLIENT_PROPERTIES, people: PERSON_PROPERTIES, matters: MATTER_PROPERTIES }[of];
  return [...its.filter((p) => p.type !== "segment" || of === "clients").map(with_), ...(of === "clients" ? [FIRM.own] : [])];
}

/** Whether the list would take it, for the build script. */
export const isFilter = (of: ClientsFiltersCase["of"], condition: Condition): boolean => {
  const property = filtersAt(of).find((p) => p.key === condition.property);
  const kept = property && normalizeCondition(condition, [property]);
  return Boolean(kept && JSON.stringify(kept.value) === JSON.stringify(condition.value));
};
