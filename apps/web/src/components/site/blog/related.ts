import "server-only";
import type { Article } from "./library";

/*
 * What to read next. Two articles are alike when they share words few others use, so a lien waiver leads to a
 * mechanic's lien and not to a will. No article is left with only the list pages leading to it: that makes it hard to
 * find, for a reader and for a search engine.
 */

type Weights = Map<string, number>;

const wordsOf = (text: string) => (text.toLowerCase().match(/[a-z]{3,}/g) ?? []).map((w) => (w.length > 4 ? w.replace(/(?<=[^s])s$/, "") : w));
/** The words of an article. Its title and the phrase people search for say the most about it. */
function countOf(a: Article): Weights {
  const count: Weights = new Map();
  const add = (text: string, times: number) => wordsOf(text).forEach((w) => count.set(w, (count.get(w) ?? 0) + times));
  add(a.body.split("\n## Sources")[0]!.replace(/\]\([^)]*\)/g, "]"), 1);
  add(`${a.title} ${a.keyword}`, 8);
  return count;
}

/** For each article, all the others, the most alike first. */
function rank(all: readonly Article[]): Map<Article, Article[]> {
  const counts = all.map(countOf);
  const seenIn: Weights = new Map();
  for (const c of counts) for (const w of c.keys()) seenIn.set(w, (seenIn.get(w) ?? 0) + 1);
  const vectors = counts.map((c) => {
    const v: Weights = new Map([...c].map(([w, n]) => [w, (1 + Math.log(n)) * Math.log(all.length / seenIn.get(w)!)]));
    const length = Math.hypot(...v.values()) || 1;
    return new Map([...v].map(([w, x]) => [w, x / length]));
  });
  const alike = all.map(() => new Float64Array(all.length));
  for (const [i, v] of vectors.entries())
    for (let j = 0; j < i; j++) {
      let sum = 0;
      for (const [w, x] of v) sum += x * (vectors[j]!.get(w) ?? 0);
      alike[i]![j] = alike[j]![i] = sum;
    }
  return new Map(all.map((a, i) => [a, all.map((b, j) => ({ b, by: alike[i]![j]! })).filter(({ b }) => b !== a).sort((x, y) => y.by - x.by).map(({ b }) => b)]));
}

const PLACES = 3;
/**
 * Three suggestions each: the two most alike, then a place for an article few others lead to, on the page most like it.
 * The least linked choose first, so with its list page every article has at least three ways in.
 */
function suggest(all: readonly Article[], ranked: Map<Article, Article[]>): Map<Article, Article[]> {
  const next = new Map(all.map((a) => [a, ranked.get(a)!.slice(0, PLACES - 1)]));
  const leadsTo = (from: Article, to: Article) => from.body.includes(`](${to.path})`) || next.get(from)!.includes(to);
  const ways = new Map(all.map((a) => [a, all.filter((b) => b !== a && leadsTo(b, a)).length]));
  for (const enough of [1, 2, 3])
    for (const a of all.filter((a) => ways.get(a)! < enough)) {
      const host = ranked.get(a)!.find((b) => next.get(b)!.length < PLACES && !leadsTo(b, a));
      if (!host) continue;
      next.get(host)!.push(a);
      ways.set(a, ways.get(a)! + 1);
    }
  for (const [a, mine] of next) mine.push(...ranked.get(a)!.filter((b) => !mine.includes(b)).slice(0, PLACES - mine.length));
  return next;
}

let known: { all: readonly Article[]; ranked: Map<Article, Article[]>; next: Map<Article, Article[]> } | undefined;
/** Worked out once for a given library, and again when an article changes. */
export function relatedIn(all: readonly Article[]) {
  if (!known || known.all.length !== all.length || known.all.some((a, i) => a !== all[i])) {
    const ranked = rank(all);
    known = { all, ranked, next: suggest(all, ranked) };
  }
  return known;
}
