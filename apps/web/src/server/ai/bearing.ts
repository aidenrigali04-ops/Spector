/*
 * The part of long texts that bears on some words: an agreement of forty pages is read where it talks of what was
 * asked. Plain matching of words, no model. All of them are given whole when they fit.
 */

const LINE_MAX = 900;
const COMMON = new Set("all and any are but can did for get had has her him his how its may not off one our out per she the too was who why yet you about after again also any are because been before between both could does each from have into just many more most much must need only other over please same should some such than that the their them then there these they this those through under very want were what when where which while will with would your".split(" "));

/** What the words look for: each word of three letters or more, without its ending, and each number. */
export function stemsOf(words: string): string[] {
  const all = words.toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}.,-]*[\p{L}\p{N}]|\p{N}/gu) ?? [];
  return [...new Set(all.filter((w) => (w.length > 2 || /\d/.test(w)) && !COMMON.has(w)).map((w) => (/\d/.test(w) ? w : w.replace(/(?<=\p{L}{3})(?:ations?|ments?|ings?|ies|ied|ed|es|s|y|e)$/u, ""))))];
}

/**
 * Each text, whole when all of them fit in `max` letters. Else the lines that hold the most of what `words` look for,
 * a rare word counting more than a common one, in their own order, with "[…]" where something was left out. When no
 * line holds any, the start of each.
 */
export function bearing(texts: readonly { text: string }[], words: string, max: number): string[] {
  const each = texts.map((t) => t.text.split("\n").map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean));
  if (each.reduce((n, lines) => n + lines.reduce((m, l) => m + l.length + 1, 0), 0) <= max) return each.map((lines) => lines.join("\n"));

  const stems = stemsOf(words).map((s) => new RegExp(`(?<![\\p{L}\\p{N}])${s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "iu"));
  const all = each.flatMap((lines, item) => lines.map((line, at) => ({ item, at, line, has: stems.map((s) => s.test(line)) })));
  const held = stems.map((_, i) => all.filter((l) => l.has[i]).length);
  const scored = all
    .map((l) => ({ ...l, score: l.has.reduce((n, has, i) => n + (has ? 1 + Math.log(all.length / held[i]!) : 0), 0) }))
    .filter((l) => l.score > 0)
    .sort((a, b) => b.score - a.score || a.item - b.item || a.at - b.at);
  if (!scored.length) return each.map((lines) => clip(lines.join("\n"), Math.floor(max / each.length)));

  let left = max;
  const kept = new Set<string>();
  for (const l of scored) {
    const size = Math.min(l.line.length, LINE_MAX) + 6;
    if (size > left) continue;
    left -= size;
    kept.add(`${l.item} ${l.at}`);
  }
  return each.map((lines, item) => {
    const out: string[] = [];
    let last = -1;
    lines.forEach((line, at) => {
      if (!kept.has(`${item} ${at}`)) return;
      if (at !== last + 1) out.push("[…]");
      out.push(clip(line, LINE_MAX));
      last = at;
    });
    if (out.length && last !== lines.length - 1) out.push("[…]");
    return out.join("\n");
  });
}

/** Cut at a word, and marked where it was. */
function clip(text: string, max: number): string {
  if (text.length <= max) return text;
  const head = text.slice(0, max);
  return `${head.slice(0, Math.max(head.lastIndexOf(" "), max - 40)).trimEnd()} […]`;
}
