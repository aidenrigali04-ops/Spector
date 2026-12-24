/* Finding a template by what someone calls it: its name, its other names, its shelf, and what it's for. */

export interface Entry {
  slug: string;
  name: string;
  /** What else people call it, split by ";". */
  also: string;
  use: string;
  shelf: string;
}

/** Words that say nothing about which one is wanted. */
const EMPTY = new Set(["a", "an", "the", "for", "of", "my", "to", "with", "and", "or", "in", "on", "i", "we", "is", "do", "how", "need", "want", "write", "make", "template", "templates", "free", "legal", "document", "documents", "doc", "docx", "pdf", "word", "sample", "example", "printable", "blank", "simple", "basic", "standard", "online", "please"]);
/** Words people swap for one another, and the states: they help when they fit, and rule nothing out when they don't. */
const LOOSE = new Set(
  "agreement agreements contract contracts form forms letter letters notice paper papers paperwork alabama alaska arizona arkansas california colorado connecticut delaware florida georgia hawaii idaho illinois indiana iowa kansas kentucky louisiana maine maryland massachusetts michigan minnesota mississippi missouri montana nebraska nevada hampshire jersey mexico york carolina dakota north south new ohio oklahoma oregon pennsylvania rhode island tennessee texas utah vermont virginia west washington wisconsin wyoming state us usa".split(" "),
);
const wordsOf = (s: string) => s.toLowerCase().replace(/[’']/g, "").match(/[a-z0-9]+/g) ?? [];

/** One letter wrong, missing, extra or swapped with its neighbour. */
export function nearly(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i += 1;
  const restA = a.slice(i);
  const restB = b.slice(i);
  if (restA.slice(1) === restB.slice(1) || restA === restB.slice(1) || restA.slice(1) === restB) return true;
  return restA[0] === restB[1] && restA[1] === restB[0] && restA.slice(2) === restB.slice(2);
}

/** Two forms of one word: photographer and photography, indemnity and indemnification. */
export function akin(a: string, b: string): boolean {
  let i = 0;
  while (i < a.length && a[i] === b[i]) i += 1;
  return i >= 6 && i >= 0.72 * a.length;
}

interface Read {
  name: string[];
  also: string[];
  use: string[];
  shelf: string[];
  /** Its name and its other names, each as one run of words without the empty ones, to know a phrase by. */
  names: string[];
}
const cache = new WeakMap<Entry, Read>();
/** What's left once the words that say nothing are gone, or all of it if nothing is. */
const telling = (words: string[]) => {
  const said = words.filter((w) => !EMPTY.has(w));
  return said.length ? said : words;
};
/** Its words, and each pair of them run together: "non-disclosure" is found by "nondisclosure" too. */
const paired = (words: string[]) => [...words, ...words.slice(1).map((w, i) => words[i]! + w)];
function read(e: Entry): Read {
  let got = cache.get(e);
  if (!got) {
    const names = [e.name, ...e.also.split(";")].map(wordsOf).filter((w) => w.length);
    cache.set(e, (got = { name: paired(names[0] ?? []), also: names.slice(1).flatMap(paired), use: wordsOf(e.use), shelf: wordsOf(e.shelf), names: names.map((w) => telling(w).join(" ")) }));
  }
  return got;
}

const best = (word: string, among: string[], whole: number, start: number, near = 0) =>
  among.reduce((n, w) => Math.max(n, w === word || w === `${word}s` || `${w}s` === word ? whole : w.startsWith(word) ? start : near && word.length > 4 && (nearly(word, w) || akin(word, w)) ? near : 0), 0);

/** The ones that fit every word typed, the closest first. */
export function search(entries: readonly Entry[], typed: string): Entry[] {
  const words = telling(wordsOf(typed));
  if (!words.length) return [];
  const loose = words.some((w) => !LOOSE.has(w)) ? LOOSE : null;
  const phrase = words.join(" ");
  return entries
    .map((e, i) => {
      const { name, also, use, shelf, names } = read(e);
      const fit = (w: string) => Math.max(best(w, name, 14, 10, 5), best(w, also, 11, 7, 4), best(w, use, 4, 2), best(w, shelf, 3, 2));
      let score = 0;
      for (let at = 0; at < words.length; at += 1) {
        const w = words[at]!;
        // "non disclosure" typed as two words, for one the library writes as one.
        const both = at + 1 < words.length ? Math.max(best(w + words[at + 1]!, name, 14, 0), best(w + words[at + 1]!, also, 11, 0)) : 0;
        if (both) {
          score += 2 * both;
          at += 1;
          continue;
        }
        const n = fit(w);
        if (loose?.has(w)) score += n / 4;
        else if (n) score += n;
        else return { e, score: 0 };
      }
      // What someone typed is its name, or one of its names, or at least part of one, best of all the start.
      score += Math.max(
        ...names.map((n, at) => {
          if (n === phrase) return at ? 26 : 34;
          const opens = n.startsWith(`${phrase} `) ? (at ? 1 : 4) : 0;
          return opens + (words.length > 1 && ` ${n} `.includes(` ${phrase} `) ? (at ? 9 : 14) : 0);
        }),
      );
      // A name that says it all, and little else, comes before a longer one; ties keep the library's order.
      return { e, score: score + 3 / Math.max(1, wordsOf(e.name).length) - i / 100_000 };
    })
    .filter((x) => x.score > 3.01)
    .sort((a, b) => b.score - a.score)
    .map((x) => x.e);
}
