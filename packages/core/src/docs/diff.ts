/*
 * What changed between two versions of a document's text (Slice 5's version history, "Show changes"), as one run of
 * text: the words both have, the words only the later one has (added) and the words only the earlier one had
 * (removed), in reading order, a removal before the addition that replaced it. Plain text only (bodyText's lines),
 * so it reads the same whatever build kept either version; formatting changes aren't changes here.
 *
 * Lines are matched first, then the words of each run of changed lines, so a long document with a few edits costs
 * little. A run too big to match word by word (two very different versions) is shown whole: removed, then added.
 */

export type DiffKind = "same" | "added" | "removed";

/** A stretch of text, and whether it's in both versions, only the later or only the earlier. */
export interface DiffPart {
  kind: DiffKind;
  text: string;
}

/** Past this many pairs of tokens, a run isn't matched token by token. */
const MAX_CELLS = 4_000_000;

/**
 * Which tokens of `a` and `b` are the same, in order: the longest common subsequence, after the shared start and end.
 * Null when the middle is too big to match.
 */
function matchTokens(
  a: readonly string[],
  b: readonly string[],
): { inA: boolean[]; inB: boolean[] } | null {
  const inA = new Array<boolean>(a.length).fill(false);
  const inB = new Array<boolean>(b.length).fill(false);
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) {
    inA[start] = inB[start] = true;
    start++;
  }
  let end = 0;
  while (
    end < a.length - start &&
    end < b.length - start &&
    a[a.length - 1 - end] === b[b.length - 1 - end]
  ) {
    inA[a.length - 1 - end] = inB[b.length - 1 - end] = true;
    end++;
  }
  const n = a.length - start - end;
  const m = b.length - start - end;
  if (n === 0 || m === 0) return { inA, inB };
  if (n * m > MAX_CELLS) return null;
  const table = new Uint32Array((n + 1) * (m + 1));
  const at = (i: number, j: number) => i * (m + 1) + j;
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      table[at(i, j)] =
        a[start + i] === b[start + j]
          ? table[at(i + 1, j + 1)]! + 1
          : Math.max(table[at(i + 1, j)]!, table[at(i, j + 1)]!);
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[start + i] === b[start + j]) {
      inA[start + i++] = true;
      inB[start + j++] = true;
    } else if (table[at(i + 1, j)]! >= table[at(i, j + 1)]!) i++;
    else j++;
  }
  return { inA, inB };
}

/** Words, the spaces between them and line ends, each its own token, so joining them gives the text back. */
const tokens = (text: string): string[] => text.match(/\n|[^\S\n]+|[^\s]+/g) ?? [];

/** The parts of `a` → `b`, token by token: what neither changed, then each change's removal before its addition. */
function walk(
  a: readonly string[],
  b: readonly string[],
  inA: boolean[],
  inB: boolean[],
  out: DiffPart[],
): void {
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    while (i < a.length && !inA[i]) push(out, "removed", a[i++]!);
    while (j < b.length && !inB[j]) push(out, "added", b[j++]!);
    if (i < a.length && j < b.length) {
      push(out, "same", a[i]!);
      i++;
      j++;
    }
  }
}

function push(out: DiffPart[], kind: DiffKind, text: string): void {
  if (!text) return;
  const last = out[out.length - 1];
  if (last?.kind === kind) last.text += text;
  else out.push({ kind, text });
}

/** The changes from `before` to `after` (bodyText's output): every part, in reading order. */
export function diffTexts(before: string, after: string): DiffPart[] {
  const out: DiffPart[] = [];
  if (before === after) {
    push(out, "same", before);
    return out;
  }
  // Each line with its line end, the last without one.
  const lines = (text: string) => text.split(/(?<=\n)/);
  const a = lines(before);
  const b = lines(after);
  const matched = matchTokens(a, b);
  if (!matched) {
    push(out, "removed", before);
    push(out, "added", after);
    return out;
  }
  const { inA, inB } = matched;
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    // A run of changed lines on either side: matched word by word.
    const fromA = i;
    const fromB = j;
    while (i < a.length && !inA[i]) i++;
    while (j < b.length && !inB[j]) j++;
    if (i > fromA || j > fromB) {
      const wa = tokens(a.slice(fromA, i).join(""));
      const wb = tokens(b.slice(fromB, j).join(""));
      const words = matchTokens(wa, wb);
      if (words) walk(wa, wb, words.inA, words.inB, out);
      else {
        push(out, "removed", wa.join(""));
        push(out, "added", wb.join(""));
      }
    }
    if (i < a.length && j < b.length) {
      push(out, "same", a[i]!);
      i++;
      j++;
    }
  }
  return tidy(out);
}

type Run = { same: string } | { removed: string; added: string };

/**
 * One change where words matched only at the spaces between them: a space both sides have, alone between two changes,
 * goes into the change ("-agree to" "+strike this", not "-agree" "+strike" " " "-to" "+this"). Each change reads as
 * its removal, then its addition.
 */
function tidy(parts: readonly DiffPart[]): DiffPart[] {
  const runs: Run[] = [];
  for (const p of parts) {
    const last = runs[runs.length - 1];
    if (p.kind === "same") runs.push({ same: p.text });
    else if (last && !("same" in last)) last[p.kind] += p.text;
    else
      runs.push(
        p.kind === "removed" ? { removed: p.text, added: "" } : { removed: "", added: p.text },
      );
  }
  const kept: Run[] = [];
  runs.forEach((run, k) => {
    const last = kept[kept.length - 1];
    const next = runs[k + 1];
    if ("same" in run) {
      if (/^[^\S\n]+$/.test(run.same) && last && !("same" in last) && next && !("same" in next)) {
        last.removed += run.same;
        last.added += run.same;
      } else kept.push({ ...run });
    } else if (last && !("same" in last)) {
      last.removed += run.removed;
      last.added += run.added;
    } else kept.push({ ...run });
  });
  const out: DiffPart[] = [];
  for (const run of kept) {
    if ("same" in run) push(out, "same", run.same);
    else {
      push(out, "removed", run.removed);
      push(out, "added", run.added);
    }
  }
  return out;
}

/** How many words a diff adds and removes, for a summary ("12 words added, 3 removed"). */
export function diffCounts(parts: readonly DiffPart[]): { added: number; removed: number } {
  const words = (text: string) => text.match(/[^\s]+/g)?.length ?? 0;
  let added = 0;
  let removed = 0;
  for (const p of parts) {
    if (p.kind === "added") added += words(p.text);
    else if (p.kind === "removed") removed += words(p.text);
  }
  return { added, removed };
}
