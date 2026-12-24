import { fold } from "@spector/core";
import type { SmartChip } from "./chips";
import type { FunctionId } from "./functions";
import type { NameEntry, Names } from "./names";
import { chipFor } from "./recognize";
import { isCapitalized, joined, TAKES_A_NAME, TITLES, wordsOf } from "./words";

/*
 * Finishes a name being typed: "reply to pri" shows the rest in grey, and Tab takes it. Only after a word that takes a
 * name, or once three letters with a capital say it is one; never Enter, which always sends what is there.
 */

export interface Completion {
  /** Where the words it finishes start: they become the chip. */
  from: number;
  to: number;
  /** The rest of the name, as it's written. */
  rest: string;
  chip: SmartChip;
}

/** After one of these comes the name of something that exists. */
const POINTS = new Set("the my our review read redline on about for in regarding re".split(" "));

export function completionFor(text: string, caret: number, names: Names, fn: FunctionId): Completion | null {
  if (caret !== text.length || !/[\p{L}\p{N}]$/u.test(text)) return null;
  const all = wordsOf(text);
  const last = all.at(-1);
  if (!last || last.to !== caret || last.at) return null;
  let best: { found: Completion; score: number } | null = null;
  // From the words typed so far: the last one, or the last few that read as one name.
  for (let i = all.length - 1; i >= 0 && i > all.length - 6; i--) {
    if (i < all.length - 1 && !joined(text, all[i]!, all[i + 1]!)) break;
    const first = all[i]!;
    const typed = fold(text.slice(first.from, caret));
    const whole = all.length - 1 - i;
    const prev = all[i - 1] && joined(text, all[i - 1]!, first) ? all[i - 1]!.fold : null;
    const takes = prev !== null && (TAKES_A_NAME.has(prev) || TITLES.has(prev));
    const points = prev !== null && POINTS.has(prev);
    // "Marcus H" is on its way to a surname; "Marcus h" may be on its way to "has".
    const enough = whole > 0 ? last.fold.length >= 2 || isCapitalized(last.typed) : typed.length >= (takes ? 2 : 3);
    if (!enough) continue;
    const capital = isCapitalized(first.typed) && !(i === 0 && whole === 0);
    names.entries.forEach((e, order) => {
      if (e.kind === "chat") return;
      const thing = e.kind === "matter" || e.kind === "document";
      if (!(takes || capital || whole > 0 || (points && thing))) return;
      // One word of a title is any word: "the lease" may be the lease and nothing more.
      if (thing && whole === 0 && !capital) return;
      if (e.kind === "document" && !points && !takes && !capital) return;
      const name = fold(e.name);
      if (name.length !== e.name.length || name === typed || !name.startsWith(typed)) return;
      // A finished first name isn't a start: "Dana" is already her.
      if (!thing && whole === 0 && /^[ ,]/.test(name.slice(typed.length))) return;
      const chip = chipFor(e, text.slice(first.from, caret));
      const kinds = fn === "review" || fn === "citations" ? { document: 3, matter: 1, client: 0, person: 0, chat: 0 } : { person: 3, client: 2, matter: 1, document: 1, chat: 0 };
      const score = whole * 1000 + (takes && !thing ? 100 : 0) + kinds[e.kind] * 10 - (e.you ? 5 : 0) - order / 1000;
      if (!best || score > best.score) best = { score, found: { from: first.from, to: caret, rest: e.name.slice(typed.length), chip } };
    });
  }
  return (best as { found: Completion } | null)?.found ?? null;
}

/** Whether what was typed after the @ fits this name: every word of it starts a word of the name. */
export function matchesQuery(e: Pick<NameEntry, "name" | "number">, query: string): boolean {
  const asked = fold(query).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const words = fold(`${e.name} ${e.number ?? ""}`).split(/[^\p{L}\p{N}]+/u);
  return asked.every((q) => words.some((w) => w.startsWith(q)));
}
