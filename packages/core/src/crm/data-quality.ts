/*
 * The data quality list's formatting rules (Task 33c): what's badly written in a client's or a person's
 * properties, and how it would be written instead. Each is only ever a suggestion: a person accepts it, and
 * the edit goes through the same checks as any other. They're careful by design: a client's name in capitals
 * may be an acronym, a phone number from abroad is left as it is, and nothing guesses at Mc or Mac.
 */

export type FormatRule = "spacing" | "capitals" | "email_case" | "phone_format";

/** A lead with no activity for this many days is listed as quiet. */
export const QUIET_LEAD_DAYS = 90;
/** A client with no open matter and no activity for this many days is listed as quiet. */
export const QUIET_CLIENT_DAYS = 365;

/** One suggested fix to one property. */
export interface FormatFix {
  property: string;
  from: string;
  to: string;
  /** Every rule the suggestion applies, in the order they were applied. */
  rules: FormatRule[];
}

/** The suffixes a firm writes in capitals. Inc, Corp, Co and Ltd take only a capital first letter. */
const SUFFIXES = /(?<!\p{L})(llc|llp|pllc|lp|pc)(?!\p{L})/giu;

/** "o'neil" → "O'Neil", "MARY-KATE" → "Mary-Kate"; with `suffixes`, "acme llc" → "Acme LLC". */
export function capitalized(text: string, options: { suffixes?: boolean } = {}): string {
  const out = text.toLocaleLowerCase("en-US").replace(/(^|[\s\-'’(&,./])(\p{L})/gu, (_, before: string, letter: string) => before + letter.toLocaleUpperCase("en-US"));
  return options.suffixes ? out.replace(SUFFIXES, (suffix) => suffix.toUpperCase()) : out;
}

/** A US number written as "(555) 010-0142", or null when it isn't certainly one: abroad, an extension, too few digits. */
export function usPhone(text: string): string | null {
  const value = text.trim();
  if (!value || /[^\d\s().+-]/.test(value)) return null;
  let digits = value.replace(/\D/g, "");
  if (value.startsWith("+") && !digits.startsWith("1")) return null;
  if (digits.length === 11 && digits.startsWith("1")) digits = digits.slice(1);
  if (digits.length !== 10 || /^[01]/.test(digits)) return null;
  return `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}`;
}

const letters = (text: string) => text.replace(/[^\p{L}]/gu, "");
const lower = (text: string) => text === text.toLocaleLowerCase("en-US");
const upper = (text: string) => text === text.toLocaleUpperCase("en-US");

type Rules = (value: string) => [string, FormatRule[]];

const spacing: Rules = (v) => {
  const to = v.replace(/\s+/g, " ").trim();
  return to === v ? [v, []] : [to, ["spacing"]];
};
/** A person's name in one case only, as typed in a hurry or copied from a form. */
const personName: Rules = (v) => {
  const [spaced, rules] = spacing(v);
  if (letters(spaced).length < 2 || !(lower(spaced) || upper(spaced))) return [spaced, rules];
  const to = capitalized(spaced);
  return to === spaced ? [spaced, rules] : [to, [...rules, "capitals"]];
};
/** A client's name all in lower case; all capitals may be the client's own ("IBM"). */
const clientName: Rules = (v) => {
  const [spaced, rules] = spacing(v);
  if (letters(spaced).length < 2 || !lower(spaced)) return [spaced, rules];
  return [capitalized(spaced, { suffixes: true }), [...rules, "capitals"]];
};
const emailCase: Rules = (v) => (lower(v) ? [v, []] : [v.toLocaleLowerCase("en-US"), ["email_case"]]);
const phoneFormat: Rules = (v) => {
  const to = usPhone(v);
  return to && to !== v ? [to, ["phone_format"]] : [v, []];
};

const PROPERTIES: Record<"client" | "person", [string, Rules][]> = {
  client: [
    ["name", clientName],
    ["email", emailCase],
    ["phone", phoneFormat],
  ],
  person: [
    ["first_name", personName],
    ["last_name", personName],
    ["email", emailCase],
    ["phone", phoneFormat],
    ["title", spacing],
    ["company", spacing],
  ],
};

/** The formatting a client's or a person's properties could do with, one suggestion per property. */
export function formatFixes(object: "client" | "person", values: Record<string, unknown>): FormatFix[] {
  return PROPERTIES[object].flatMap(([property, rules]) => {
    const from = values[property];
    if (typeof from !== "string" || !from) return [];
    const [to, applied] = rules(from);
    return applied.length && to !== from ? [{ property, from, to, rules: applied }] : [];
  });
}
