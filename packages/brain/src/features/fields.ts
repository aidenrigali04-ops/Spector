import { sameValue, valueIn, type Checked, type FilledField, type FilledValue, type FillField, type PropertyValue } from "@spector/core";
import type { DocPassage } from "@spector/core/docs";
import { z } from "zod";
import { escapeAttr, escapeText } from "../citecheck/prompts/escape";
import { flat, says } from "./words";

/**
 * Filling in properties from something written, for any product (docs/phases/ai-slices.md): the fields as a prompt lists
 * them, how they're to be answered, the shape that comes back, and what is kept of it. The model says which field and
 * which words; the value is read out of those words in code (@spector/core, `valueIn`), and a person says it's right.
 */

export const FIELD_TAGS = ["fields", "field", "option"] as const;

/** The fields a turn may fill in, each by the number it's answered with. */
export const fieldsBlock = (fields: readonly FillField[], tags: readonly string[]): string =>
  [
    "<fields>",
    ...fields.map(({ of, label, type, options }, i) => {
      const attrs = `n="${i + 1}" of="${escapeAttr(of)}" label="${escapeAttr(label)}" type="${type}"`;
      return options?.length ? `<field ${attrs}>${options.map((o) => `<option>${escapeText(o.label, tags)}</option>`).join("")}</field>` : `<field ${attrs}></field>`;
    }),
    "</fields>",
  ].join("\n");

/** `read` is what is read ("notes"). `few`: the last word, where most of what's read has none to give. */
export const howToFill = (read: string, few = " Usually there are none, and fields is empty.") => `- Each <field> is a property of one record at the firm: of is whose it is, label what it is called, and type how its value is written. Fill one in only when the ${read} give a value for that property of that same person, client or matter.
- field is the field's n, and passage the n of the one passage that gives the value.
- words is copied exactly from that passage: the value itself, whole and with nothing else ("(206) 555-0144", "March 4, 2026").
- option is the chosen <option>, exactly as listed, for a field that has them, and null for every other. words is then what makes it that one.
- What someone used to have, may have, or is asked for is not a value. Someone else's phone number, email or address is not theirs, whoever mentions it.
- When the ${read} give two different values for one field, give both, the one they rely on first. Do not choose for the reader.
- Fill in nothing you have to work out, and nothing the ${read} do not say.${few}`;

export const RawFields = z.array(z.object({ field: z.number(), passage: z.number(), words: z.string(), option: z.string().nullable() }));
export type RawFields = z.infer<typeof RawFields>;

/** The most values given for one field that a person is asked to choose between. */
const VALUES_MAX = 4;

/** A passage as it stands: words only suggested aren't in it yet. */
const standing = (p: DocPassage) => p.runs.filter((r) => r.change !== "added").map((r) => r.text).join("");

/**
 * What holds up of what came back, in the fields' own order: a field that was listed, words that are in the passage as
 * they're written, a value `check` takes (the same rules as one typed by hand), and not what the field already holds.
 */
export function filledFrom(raw: RawFields, fields: readonly FillField[], passages: readonly DocPassage[], check: (field: FillField, value: PropertyValue) => Checked): FilledField[] {
  const byIndex = new Map(passages.map((p) => [p.index, standing(p)]));
  const given = new Map<FillField, FilledValue[]>();
  for (const { field: n, passage, words, option } of raw) {
    const field = fields[n - 1];
    const text = byIndex.get(passage);
    if (!field || text === undefined || !says(text, words)) continue;
    const chosen = field.type === "choice" ? (field.options?.find((o) => option !== null && flat(o.label) === flat(option))?.value ?? null) : valueIn(field.type, words);
    if (chosen === null) continue;
    const checked = check(field, chosen);
    if (!checked.ok || checked.value === null) continue;
    const { value } = checked;
    const values = given.get(field) ?? [];
    if (values.length === VALUES_MAX || values.some((v) => sameValue(field.type, v.value, value))) continue;
    given.set(field, [...values, { value, words: words.trim(), from: passage }]);
  }
  return fields.flatMap((field) => {
    const [first, ...others] = given.get(field) ?? [];
    // It says so already. A second, different value beside the one it holds is still worth asking about.
    if (!first || (!others.length && sameValue(field.type, first.value, field.now))) return [];
    return [{ key: field.key, was: field.now, ...first, ...(others.length ? { others } : {}) }];
  });
}
