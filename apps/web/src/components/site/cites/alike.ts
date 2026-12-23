import { splitParties, words, wordsAgree, type Word } from "@spector/core/case-names";

/*
 * How alike two case names are, more forgivingly than the product's rule (@spector/core/case-names), which this page
 * asks first. Real briefs and real lists differ in ways that rule turns down: "EPA" for "United States Environmental
 * Protection Agency", "Shaw Pittman" listed as "Pittman", "Krys" scanned as "Keys". Measured on seven published opinions,
 * the strict rule alone called 25 real citations wrong. A page that says a case isn't there has to be surer than that.
 */

/** What kind of party it is, and never which one. */
const FORMS = new Set("company incorporated corporation limited llc llp lp pc plc sa nv ag in re ex parte rel et a an to on by as jr sr".split(" "));
/** In too many names to tell one case from another. */
const COMMON = new Set(
  "united states state people commonwealth city county town village township borough parish board commission commissioner department secretary government administration agency district school university national american international federal general insurance bank trust association service services system systems industry industries product products group holding holdings partnership partners estate matter new first north south east west northern southern eastern western union office bureau director warden attorney court".split(
    " ",
  ),
);

/** How many letters have to change to make one word the other; more than two is all the same to us. */
function lettersApart(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 2) return 3;
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length]!;
}

const nearWord = (a: Word, b: Word) => wordsAgree(a, b) || (Math.min(a.token.length, b.token.length) >= 4 && lettersApart(a.token, b.token) <= (Math.max(a.token.length, b.token.length) > 8 ? 2 : 1));
/** "EPA" for the words "environmental protection agency" standing together somewhere in the party. */
const initialsOf = (letters: string, party: readonly Word[]) =>
  letters.length >= 2 && letters.length <= 6 && party.some((_, i) => i + letters.length <= party.length && [...letters].every((letter, k) => party[i + k]!.token[0] === letter));
const telling = (party: readonly Word[]) => party.filter((w) => !FORMS.has(w.token));
/** A word that says which party it is. */
export const identifies = (w: Word) => w.token.length >= 3 && !COMMON.has(w.token) && !FORMS.has(w.token);
const joined = (party: readonly Word[]) => party.map((w) => w.token).join("");

interface Match {
  /** They share a word that says which party it is. */
  sure: boolean;
  /** Most of one is in the other, though it may be in words like "Department". */
  fits: boolean;
}

function compare(one: readonly Word[], other: readonly Word[]): Match {
  const [x, y] = [telling(one), telling(other)];
  if (x.length === 0 || y.length === 0) return { sure: false, fits: x.length === y.length };
  // "Japan Air Lines" and "Japan Airlines".
  if (joined(x) === joined(y)) return { sure: x.some(identifies), fits: true };
  const found = (from: readonly Word[], into: readonly Word[]) => from.filter((w) => into.some((v) => nearWord(w, v)) || initialsOf(w.raw, into));
  const [inY, inX] = [found(x, y), found(y, x)];
  const share = Math.max(inY.length / x.length, inX.length / y.length);
  return { sure: share >= 0.5 && [...inY, ...inX].some(identifies), fits: share > 0.5 };
}

/**
 * same: both sides fit, in either order (a petition puts the side that lost first), and one of them for sure.
 * part: one side is the same and the other isn't. none: nothing that tells one case from another is in both.
 */
export function alike(written: string, printed: string): "same" | "part" | "none" {
  const [a, b] = [splitParties(written).map(words), splitParties(printed).map(words)];
  if (a.length === 1 && b.length === 1) {
    const { sure, fits } = compare(a[0]!, b[0]!);
    return sure ? (fits ? "same" : "part") : "none";
  }
  if (a.length === 2 && b.length === 2) {
    let part = false;
    for (const [i, j] of [
      [0, 1],
      [1, 0],
    ] as const) {
      const [p, q] = [compare(a[0]!, b[i]!), compare(a[1]!, b[j]!)];
      if ((p.sure && (q.sure || q.fits)) || (q.sure && p.fits)) return "same";
      part ||= p.sure || q.sure;
    }
    return part ? "part" : "none";
  }
  return a.some((p) => b.some((q) => compare(p, q).sure)) ? "part" : "none";
}

/** Whether the side named first is the same: "Hill v. United States" isn't "United States v. Hill". */
export function sameFirst(written: string, printed: string): boolean {
  const { sure, fits } = compare(words(splitParties(written)[0]!), words(splitParties(printed)[0]!));
  return sure || fits;
}

/** Whether the words before a citation speak of the case: "In Hanna, 380 U.S. 460". */
export function spokenOf(before: string, printed: string): boolean {
  const said = words(before.slice(-160).replace(/\b[a-z][\w'’]*/g, " "));
  return words(printed).some((w) => identifies(w) && w.token.length >= 4 && said.some((s) => s.token === w.token));
}

/** Whether a name has anything in it to compare. */
export const names = (name: string | null) => name !== null && words(name).some((w) => !FORMS.has(w.token));
