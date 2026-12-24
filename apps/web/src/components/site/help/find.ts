import { akin, nearly } from "../templates/search";
import type { HelpCard } from "./cards";

/* Finding an answer by the words someone has for it, which often aren't the product's. */

type Entry = Pick<HelpCard, "ask" | "also" | "short">;

/** Words that say nothing about which answer is wanted. */
const EMPTY = new Set("a an the to my i im do does did how can cant what where when why is are was in on of for from with and or it its this that me we our you your spector please help need want about get got make there".split(" "));
const wordsOf = (s: string): string[] => s.toLowerCase().replace(/[’']/g, "").match(/[a-z0-9]+/g) ?? [];

const best = (word: string, among: string[], whole: number, start: number, near: number) =>
  among.reduce((n, w) => Math.max(n, w === word || w === `${word}s` || `${w}s` === word ? whole : word.length > 2 && w.startsWith(word) ? start : word.length > 4 && (nearly(word, w) || akin(word, w)) ? near : 0), 0);

/**
 * The answers that fit, the closest first. People type a whole sentence here ("my client can't find the link to
 * sign"), so an answer needs only half of the words that say something.
 */
export function findHelp<E extends Entry>(entries: readonly E[], typed: string): E[] {
  const all = wordsOf(typed);
  const telling = all.filter((w) => !EMPTY.has(w));
  const words = telling.length ? telling : all;
  if (!words.length) return [];
  return entries
    .map((e, i) => {
      const [ask, also, short] = [e.ask, e.also, e.short].map(wordsOf) as [string[], string[], string[]];
      const each = words.map((w) => Math.max(best(w, ask, 12, 9, 5), best(w, also, 9, 6, 4), best(w, short, 3, 2, 1)));
      const hits = each.filter(Boolean).length;
      return { e, i, score: hits * 2 >= words.length ? each.reduce((n, s) => n + s, 0) + hits : 0 };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .map((x) => x.e);
}
