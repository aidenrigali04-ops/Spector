/*
 * Two versions of a document's text, line by line, for reading side by side: the lines both have, and the lines
 * only one has. Plain text only (bodyText's lines), so it reads the same whatever build kept either version. The
 * longest common run of lines decides what's shared; past a size where that costs too much, only the shared start
 * and end are matched and everything between them counts as changed.
 */

/** One line of one side: its text, and whether the other side lacks it. */
export interface ComparedLine {
  text: string;
  changed: boolean;
}

export interface Comparison {
  mine: ComparedLine[];
  theirs: ComparedLine[];
  /** Whether the two texts are the same, line for line. */
  same: boolean;
}

/** Past this many line pairs between the shared start and end, the middle isn't matched line by line. */
const MAX_CELLS = 4_000_000;

/** Lines of `mine` and `theirs` (bodyText's output), each marked where the other side lacks it. */
export function compareLines(mine: string, theirs: string): Comparison {
  const a = mine.split("\n");
  const b = theirs.split("\n");
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let end = 0;
  while (
    end < a.length - start &&
    end < b.length - start &&
    a[a.length - 1 - end] === b[b.length - 1 - end]
  )
    end++;
  const midA = a.slice(start, a.length - end);
  const midB = b.slice(start, b.length - end);
  const keptA = new Array<boolean>(midA.length).fill(false);
  const keptB = new Array<boolean>(midB.length).fill(false);
  if (midA.length > 0 && midB.length > 0 && midA.length * midB.length <= MAX_CELLS) {
    // The longest common subsequence, by rows of lengths from the end.
    const n = midA.length;
    const m = midB.length;
    const table = new Uint32Array((n + 1) * (m + 1));
    const at = (i: number, j: number) => i * (m + 1) + j;
    for (let i = n - 1; i >= 0; i--)
      for (let j = m - 1; j >= 0; j--)
        table[at(i, j)] =
          midA[i] === midB[j]
            ? table[at(i + 1, j + 1)]! + 1
            : Math.max(table[at(i + 1, j)]!, table[at(i, j + 1)]!);
    let i = 0;
    let j = 0;
    while (i < n && j < m) {
      if (midA[i] === midB[j]) {
        keptA[i++] = true;
        keptB[j++] = true;
      } else if (table[at(i + 1, j)]! >= table[at(i, j + 1)]!) i++;
      else j++;
    }
  }
  const side = (lines: string[], mid: boolean[]): ComparedLine[] =>
    lines.map((text, k) => ({
      text,
      changed: k >= start && k < lines.length - end && !mid[k - start],
    }));
  const left = side(a, keptA);
  const right = side(b, keptB);
  return {
    mine: left,
    theirs: right,
    same: !left.some((l) => l.changed) && !right.some((l) => l.changed),
  };
}
