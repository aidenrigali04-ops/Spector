import type { PropertyValue } from "./crm/properties";
import { readDate } from "./crm/import/fields";

/*
 * Filling in a record's properties from something written: a call's notes, a letterhead, an agreement. A model says which
 * property, and which words give it; the value is read out of those words here, by how its type is written, so it's never
 * the model's own. Nothing is filled in until a person says so (docs/phases/ai-slices.md).
 */

export const FILL_TYPES = ["text", "email", "phone", "website", "number", "money", "date", "choice"] as const;
export type FillType = (typeof FILL_TYPES)[number];

/** A property that may be filled in. */
export interface FillField {
  /** The caller's own name for it, whichever record it's on. */
  key: string;
  label: string;
  /** The record it's a property of: "Lena Marsh". */
  of: string;
  type: FillType;
  /** A choice's options that can be chosen now. */
  options?: readonly { value: string; label: string }[];
  /** What it holds. */
  now: PropertyValue;
}

/** A value, and the words that give it. `from` is the number of the passage they're in. */
export interface FilledValue {
  value: PropertyValue;
  words: string;
  from: number;
}

export interface FilledField extends FilledValue {
  key: string;
  /** What it held when this was read. */
  was: PropertyValue;
  /** Other values given for it, each different: which is right is for a person to say. */
  others?: FilledValue[];
}

const EMAIL = /[^\s@<>()[\],;:"“”]+@[^\s@<>()[\],;:"“”]+\.[^\s@<>()[\],;:"“”]*[^\s@<>()[\],;:"“”.]/g;
const PHONE = /(?<![\w.])(?:\+\s?)?\(?\d[\d\s().–-]{5,}\d(?:\s*(?:x|ext\.?|extension)\s*\d{1,6})?(?!\w)/gi;
const WEBSITE = /(?<![\w@.-])(?:https?:\/\/)?[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*\.[a-z]{2,}(?:\/[^\s<>()"“”]*)?(?![\w@])/gi;
/** Not one that goes on in words ("$20k", "3 million"), which is another amount. */
const NUMBER = /(?<![\w.,/:$-])(?:-?\$?|\$-)\d[\d,]*(?:\.\d+)?(?![\w/:]|[.,]\d|\s*(?:k|m|mm|bn|hundred|thousand|million|billion)\b)/gi;
const DATE = /(?<![\w/-])(?:\d{4}-\d{1,2}-\d{1,2}|\d{1,2}[/-]\d{1,2}[/-](?:\d{4}|\d{2})|[a-z]{3,9}\.?\s+\d{1,2}(?:st|nd|rd|th)?,?\s+\d{4}|\d{1,2}(?:st|nd|rd|th)?(?:\s+of)?\s+[a-z]{3,9}\.?,?\s+\d{4})(?![\w/-])/gi;

/** The one that's there; null when there are none, or more than one to choose from. */
const only = (words: string, pattern: RegExp): string | null => {
  const found = new Set((words.match(pattern) ?? []).map((s) => s.trim()));
  return found.size === 1 ? [...found][0]! : null;
};

const digits = (s: string) => s.replace(/(?:x|ext\.?|extension)\s*\d+$/i, "").replace(/\D/g, "");

/**
 * The value of that type the words give, as it's then checked like one someone typed. Null when they don't give one, or
 * give several. A choice's is an option, and isn't read from here.
 */
export function valueIn(type: FillType, words: string): string | number | null {
  const said = words.replace(/\s+/g, " ").trim();
  switch (type) {
    case "text": {
      const text = said.replace(/^["“](.*)["”]$/, "$1").replace(/[\s,;:]+$/, "");
      // The sentence's own full stop, and not the one in "Inc." or "Ave."
      return text.replace(/(?<=\p{L}{5}|\d)\.$/u, "") || null;
    }
    case "email":
      return only(said, EMAIL);
    case "phone": {
      const number = only(said, PHONE);
      const count = number ? digits(number).length : 0;
      return number && count >= 7 && count <= 15 && !readDate(number) ? number : null;
    }
    case "website":
      return only(said, WEBSITE);
    case "number":
    case "money": {
      const number = only(said, NUMBER);
      if (number === null || (type === "number" && number.includes("$"))) return null;
      return Number(number.replace(/[$,]/g, ""));
    }
    case "date": {
      const day = only(said, DATE);
      return day && readDate(day.replace(/(?<=\d(?:st|nd|rd|th)?) of (?=[a-z])/i, " "));
    }
    case "choice":
      return null;
  }
}

/** Whether two values are the same one, however each is written: "(206) 555-0101" and "206.555.0101". */
export function sameValue(type: FillType, a: PropertyValue, b: PropertyValue): boolean {
  if (typeof a !== "string" || typeof b !== "string") return a === b;
  const as = (s: string) => (type === "phone" ? digits(s).replace(/^1(?=\d{10}$)/, "") : s.replace(/\s+/g, " ").trim().toLowerCase());
  return as(a) === as(b);
}
