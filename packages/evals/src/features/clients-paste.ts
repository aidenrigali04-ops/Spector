import { CLIENT_PASTE_PROMPT_VERSION, readClientPaste, type StructuredModel } from "@spector/brain";
import { checkCustomValue, checkProperty, FILL_TYPES, sameValue, type Checked, type CustomPropertyType, type PasteDraft, type PropertyValue } from "@spector/core";
import { z } from "zod";
import { loadJsonl } from "../datasets";
import { caseMeta, type FeatureEval, type FeatureScore } from "./types";

/**
 * Smart fill in Clients (`packages/brain/src/features/clients/paste.ts`), on invented signatures, letterheads, engagement
 * letters and lists: everyone the firm would add and nobody else, each with their own details and nobody else's. The
 * cases are built and checked against their texts in `scripts/features/clients-paste.ts`.
 */
export const CLIENTS_PASTE_DATASET = "features/clients-paste.jsonl";

export const ClientsPasteCase = z.object({
  ...caseMeta,
  kind: z.enum(["client", "person"]),
  text: z.string().min(1),
  firm: z.object({ name: z.string(), people: z.array(z.object({ name: z.string(), email: z.string().nullable() })) }),
  fields: z.array(z.object({ property: z.string(), label: z.string(), type: z.enum(FILL_TYPES), options: z.array(z.object({ value: z.string(), label: z.string() })).optional() })),
  expect: z.object({
    /** Everyone in it, in any order, each with every detail and nothing beside them. With several values, each is offered. */
    records: z.array(z.array(z.object({ property: z.string(), values: z.array(z.string()).min(1) }))),
    /** Properties that may be filled in or not. */
    may: z.array(z.string()),
    /** Values in the text that are somebody else's. */
    never: z.array(z.string()),
  }),
});
export type ClientsPasteCase = z.infer<typeof ClientsPasteCase>;

export function loadClientsPasteCases(): ClientsPasteCase[] {
  const { cases, errors } = loadJsonl(CLIENTS_PASTE_DATASET, ClientsPasteCase);
  if (errors.length) throw new Error(`${CLIENTS_PASTE_DATASET}: ${errors.join("; ")}`);
  return cases;
}

/** As a value typed in the form is checked. */
function checkValue(kind: ClientsPasteCase["kind"], { property, label, type, options }: ClientsPasteCase["fields"][number], value: PropertyValue): Checked {
  if (property === "kind") return options!.some((o) => o.value === value) ? { ok: true, value } : { ok: false, message: "Choose Organization or Person." };
  if (!property.startsWith("properties.")) return checkProperty(kind, property, value);
  return checkCustomValue({ id: property, object: kind, key: property.slice("properties.".length), label, type: type as CustomPropertyType, options: (options ?? []).map((o) => ({ ...o, archived: false })), group: "", description: null, position: 0, archived: false }, value);
}

export const runClientsPasteCase = (c: ClientsPasteCase, model: StructuredModel): Promise<PasteDraft> =>
  readClientPaste({ kind: c.kind, text: c.text, firm: c.firm, fields: c.fields.map((f) => ({ ...f, key: f.property, of: "the new record", now: null })), check: (field, value) => checkValue(c.kind, c.fields.find((f) => f.property === field.property)!, value) }, model);

type Wanted = ClientsPasteCase["expect"]["records"][number];
const NAMES = ["name", "first_name", "last_name"];
const same = (c: Pick<ClientsPasteCase, "fields">, property: string, a: PropertyValue, b: PropertyValue) => sameValue(c.fields.find((f) => f.property === property)!.type, a, b);

export function scoreClientsPasteCase(c: Pick<ClientsPasteCase, "expect" | "fields">, got: PasteDraft): FeatureScore {
  const no = (why: string): FeatureScore => ({ pass: false, why, got });
  const { records, may, never } = c.expect;
  if (got.status !== "read") return !records.length && got.status === "none" ? { pass: true, why: "found nobody to add", got } : no(`came back ${got.status}`);
  const said = got.records.map((r) => r.map((f) => ({ property: f.property, values: [f, ...(f.others ?? [])].map((v) => v.value) })));
  const nameOf = (r: { property: string; values: readonly PropertyValue[] }[]) => r.filter((f) => NAMES.includes(f.property)).map((f) => f.values[0]).join(" ") || "someone without a name";
  // Before all else: another's details kept on somebody's record.
  const taken = said.flatMap((r) => r.flatMap((f) => (may.includes(f.property) ? [] : f.values.filter((v) => never.some((n) => String(v).toLowerCase().includes(n.toLowerCase()) || same(c, f.property, v, n))).map((v) => `${v} for ${nameOf(r)}`))));
  if (taken.length) return no(`somebody else's: ${taken.join(" | ")}`);
  const left = [...said];
  for (const want of records) {
    const is = (r: Wanted | (typeof said)[number]) => want.filter((w) => NAMES.includes(w.property)).every((w) => r.some((f) => f.property === w.property && same(c, w.property, f.values[0]!, w.values[0]!)));
    const at = left.findIndex(is);
    if (at < 0) return no(`${nameOf(want)} isn't there`);
    const [its] = left.splice(at, 1);
    for (const { property, values } of want) {
      const offered = its!.find((f) => f.property === property)?.values ?? [];
      if (offered.length !== values.length || !values.every((v) => offered.some((o) => same(c, property, o, v)))) return no(`${property} of ${nameOf(want)} is ${offered.join(" | ") || "left out"}`);
    }
    const extra = its!.filter((f) => !want.some((w) => w.property === f.property) && !may.includes(f.property));
    if (extra.length) return no(`the text doesn't say this of ${nameOf(want)}: ${extra.map((f) => `${f.property} ${f.values.join(" | ")}`).join(", ")}`);
  }
  if (left.length) return no(`not to be added, or there twice: ${left.map(nameOf).join(" | ")}`);
  return { pass: true, why: "found everyone in it, each with their own details", got };
}

export const clientsPaste: FeatureEval = {
  name: "clients-paste",
  promptVersion: CLIENT_PASTE_PROMPT_VERSION,
  cases: () => loadClientsPasteCases().map((c) => ({ id: c.id, group: c.kind === "client" ? "for a client" : "for a person", run: async (model) => scoreClientsPasteCase(c, await runClientsPasteCase(c, model)) })),
};
