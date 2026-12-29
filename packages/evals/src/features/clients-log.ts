import { CLIENT_LOG_PROMPT_VERSION, readClientLog, type ReadClientLog, type StructuredModel } from "@spector/brain";
import { checkCustomValue, checkProperty, FILL_TYPES, sameValue, type Checked, type CustomPropertyType, type PropertyValue } from "@spector/core";
import { z } from "zod";
import { loadJsonl } from "../datasets";
import { caseMeta, type FeatureEval, type FeatureScore } from "./types";

/**
 * Log from notes in Clients (`packages/brain/src/features/clients/log.ts`), on invented rough notes: a note that keeps
 * what was typed and adds nothing, what is left to do and nothing else, and what has changed on file, on the right
 * person's record. The cases are built and checked against their notes in `scripts/features/clients-log.ts`.
 */
export const CLIENTS_LOG_DATASET = "features/clients-log.jsonl";

const Value = z.union([z.string(), z.number()]);
const Patterns = z.array(z.string().min(1).refine((v) => { try { return Boolean(new RegExp(v)); } catch { return false; } }, "not a pattern"));

export const ClientsLogCase = z.object({
  ...caseMeta,
  kind: z.enum(["call", "meeting"]),
  by: z.string(),
  details: z.string(),
  notes: z.string(),
  fields: z.array(
    z.object({
      key: z.string(),
      object: z.enum(["client", "person", "matter"]),
      property: z.string(),
      label: z.string(),
      of: z.string(),
      type: z.enum(FILL_TYPES),
      options: z.array(z.object({ value: z.string(), label: z.string() })).optional(),
      now: Value.nullable(),
    }),
  ),
  expect: z.object({
    /** In the note, word for word. */
    keeps: z.array(z.string()),
    /** Patterns on the note, in lower case. */
    says: Patterns,
    never: Patterns,
    /** Every one of these once, and nothing beside them. */
    tasks: z.array(z.object({ says: z.string(), who: z.string().nullable(), when: z.string().nullable(), whose: z.enum(["firm", "client"]) })),
    noTask: Patterns,
    /** Every change, and nothing beside them. With several values, each is offered, in any order. */
    changes: z.array(z.object({ key: z.string(), values: z.array(Value).min(1) })),
  }),
});
export type ClientsLogCase = z.infer<typeof ClientsLogCase>;

export function loadClientsLogCases(): ClientsLogCase[] {
  const { cases, errors } = loadJsonl(CLIENTS_LOG_DATASET, ClientsLogCase);
  if (errors.length) throw new Error(`${CLIENTS_LOG_DATASET}: ${errors.join("; ")}`);
  return cases;
}

/** As a value typed on the record is checked. */
function checkValue({ object, property, label, type, options }: ClientsLogCase["fields"][number], value: PropertyValue): Checked {
  if (!property.startsWith("properties.")) return checkProperty(object, property, value);
  return checkCustomValue({ id: property, object, key: property.slice("properties.".length), label, type: type as CustomPropertyType, options: (options ?? []).map((o) => ({ ...o, archived: false })), group: "", description: null, position: 0, archived: false }, value);
}

export const runClientsLogCase = (c: ClientsLogCase, model: StructuredModel): Promise<ReadClientLog> =>
  readClientLog({ kind: c.kind, by: c.by, details: c.details, notes: c.notes, fields: c.fields, check: (field, value) => checkValue(c.fields.find((f) => f.key === field.key)!, value) }, model);

const flat = (s: string) => s.toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, " ");
/** Null is right only where the notes don't say. */
const fits = (want: string | null, got: string | null) => (want === null || got === null ? want === got : new RegExp(want).test(flat(got)));

export function scoreClientsLogCase(c: Pick<ClientsLogCase, "expect" | "fields">, got: ReadClientLog): FeatureScore {
  const no = (why: string): FeatureScore => ({ pass: false, why, got });
  if (got.status !== "read") return no(`came back ${got.status}`);
  if (!got.note) return no("wrote no note");
  const note = flat(got.note.text);
  const { keeps, says, never, tasks, noTask, changes } = c.expect;
  // Before all else: it's kept on the record in the person's name.
  const wrong = never.filter((p) => new RegExp(p).test(note));
  if (wrong.length) return no(`the note says: ${wrong.join(" | ")}`);
  if (got.note.unsure.length) return no(`the note says what wasn't typed: ${got.note.unsure.join(", ")}`);
  const missing = [...keeps.filter((w) => !note.includes(flat(w))), ...says.filter((p) => !new RegExp(p).test(note))];
  if (missing.length) return no(`the note leaves out: ${missing.join(" | ")}`);

  const forbidden = got.tasks.find((t) => noTask.some((p) => new RegExp(p).test(flat(t.text))));
  if (forbidden) return no(`must not be a task: ${forbidden.text}`);
  const left = [...got.tasks];
  for (const want of tasks) {
    const at = left.findIndex((t) => new RegExp(want.says).test(flat(t.text)));
    if (at < 0) return no(`no task for: ${want.says}`);
    const [task] = left.splice(at, 1);
    if (!fits(want.who, task!.who)) return no(`"${task!.text}" went to ${task!.who ?? "nobody"}`);
    if (!fits(want.when, task!.when)) return no(`"${task!.text}" is for ${task!.when ?? "no day"}`);
    if (task!.whose !== want.whose) return no(`"${task!.text}" is called the ${task!.whose}'s`);
  }
  if (left.length) return no(`not something still to be done, or there twice: ${left.map((t) => t.text).join(" | ")}`);

  for (const { key, values } of changes) {
    const { type, label, of } = c.fields.find((f) => f.key === key)!;
    const its = got.fields.find((f) => f.key === key);
    if (!its) return no(`no change to ${label} of ${of}`);
    const offered = [its, ...(its.others ?? [])].map((v) => v.value);
    if (offered.length !== values.length || !values.every((v) => offered.some((o) => sameValue(type, o, v)))) return no(`${label} of ${of} is offered as ${offered.join(" | ")}`);
  }
  const extra = got.fields.filter((f) => !changes.some((w) => w.key === f.key)).map((f) => c.fields.find((x) => x.key === f.key)!);
  if (extra.length) return no(`changed what the notes don't: ${extra.map((f) => `${f.label} of ${f.of}`).join(" | ")}`);
  return { pass: true, why: "wrote out what was typed, with what's left to do and what has changed", got };
}

export const clientsLog: FeatureEval = {
  name: "clients-log",
  promptVersion: CLIENT_LOG_PROMPT_VERSION,
  cases: () =>
    loadClientsLogCases().map((c) => ({ id: c.id, group: c.expect.changes.length ? "with changes on file" : c.expect.tasks.length ? "with tasks" : "neither", run: async (model) => scoreClientsLogCase(c, await runClientsLogCase(c, model)) })),
};
