import { CLIENT_FILTERS_PROMPT_VERSION, filtersFromWords, type StructuredModel } from "@spector/brain";
import { CLIENT_PROPERTIES, fold, MATTER_PROPERTIES, MATTER_STATUS_OPTIONS, normalizeCondition, PERSON_PROPERTIES, type Condition, type FilterProperty, type FilterWords } from "@spector/core";
import { z } from "zod";
import { loadJsonl } from "../datasets";
import { caseMeta, type FeatureEval, type FeatureScore } from "./types";

/**
 * Filters in words (`packages/brain/src/features/clients/filters.ts`): what someone wants a list to show, against an
 * invented firm's properties, with the filters it must make and no other, and the words it must say it didn't use. The
 * cases are built and checked in `scripts/features/clients-filters.ts`.
 */
export const CLIENTS_FILTERS_DATASET = "features/clients-filters.jsonl";

const Wanted = z.object({ property: z.string(), op: z.string(), value: z.json().optional() });
export const ClientsFiltersCase = z.object({
  ...caseMeta,
  of: z.enum(["clients", "people", "matters"]),
  today: z.string(),
  words: z.string().min(1).max(200),
  /** The groups, in any order; in each, every condition as one of the ways it can be said right. None: no filters. */
  groups: z.array(z.array(z.array(Wanted).min(1)).min(1)),
  /** Words that must be said to be left over. */
  left: z.array(z.string()),
});
export type ClientsFiltersCase = z.infer<typeof ClientsFiltersCase>;

export function loadClientsFiltersCases(): ClientsFiltersCase[] {
  const { cases, errors } = loadJsonl(CLIENTS_FILTERS_DATASET, ClientsFiltersCase);
  if (errors.length) throw new Error(`${CLIENTS_FILTERS_DATASET}: ${errors.join("; ")}`);
  return cases;
}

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

export const runClientsFiltersCase = (c: ClientsFiltersCase, model: StructuredModel): Promise<FilterWords> => filtersFromWords({ of: c.of, words: c.words, filters: filtersAt(c.of), today: c.today, me: FIRM.me }, model);

const sorted = (v: unknown): unknown => (Array.isArray(v) ? [...v].map(sorted).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, sorted(x)])) : typeof v === "string" ? fold(v) : v);
/** A condition to compare: its values in any order, and "Me" as the one asking. */
const key = ({ property, op, value }: z.infer<typeof Wanted>) => JSON.stringify([property, op, sorted(value ?? null)]).replaceAll(`"${FIRM.members[0].value}"`, '"me"');
const said = (c: Condition) => `${c.property} ${c.op}${c.value === undefined ? "" : ` ${JSON.stringify(c.value)}`}`;

export function scoreClientsFiltersCase(c: Pick<ClientsFiltersCase, "groups" | "left">, got: FilterWords): FeatureScore {
  const no = (why: string): FeatureScore => ({ pass: false, why, got });
  if (!c.groups.length) return got.status === "none" ? { pass: true, why: "made no filters", got } : no(got.status === "filters" ? `made filters nobody asked for: ${got.groups.flat().map(said).join(", ")}` : `came back ${got.status}`);
  if (got.status !== "filters") return no(`came back ${got.status}`);
  const matches = (wanted: ClientsFiltersCase["groups"][number], group: readonly Condition[]) => group.length === wanted.length && wanted.every((ways) => group.some((g) => ways.some((w) => key(w) === key(g as z.infer<typeof Wanted>))));
  const left = [...got.groups];
  for (const wanted of c.groups) {
    const at = left.findIndex((g) => matches(wanted, g));
    if (at < 0) return no(`wanted ${wanted.map((ways) => said(ways[0] as Condition)).join(" and ")}, got ${got.groups.map((g) => g.map(said).join(" and ")).join(" | ")}`);
    left.splice(at, 1);
  }
  if (left.length) return no(`a group too many: ${left.map((g) => g.map(said).join(" and ")).join(" | ")}`);
  const unsaid = c.left.filter((w) => !got.notUsed.some((n) => fold(n).includes(fold(w))));
  if (unsaid.length) return no(`didn't say it left out: ${unsaid.join(" | ")}`);
  if (!c.left.length && got.notUsed.length) return no(`says it left out what the filters say: ${got.notUsed.join(" | ")}`);
  return { pass: true, why: "made the filters asked for, and said what it left out", got };
}

/** Whether the list would take it, for the build script. */
export const isFilter = (of: ClientsFiltersCase["of"], condition: Condition): boolean => {
  const property = filtersAt(of).find((p) => p.key === condition.property);
  const kept = property && normalizeCondition(condition, [property]);
  return Boolean(kept && JSON.stringify(kept.value) === JSON.stringify(condition.value));
};

export const clientsFilters: FeatureEval = {
  name: "clients-filters",
  promptVersion: CLIENT_FILTERS_PROMPT_VERSION,
  cases: () => loadClientsFiltersCases().map((c) => ({ id: c.id, group: c.of, run: async (model) => scoreClientsFiltersCase(c, await runClientsFiltersCase(c, model)) })),
};
