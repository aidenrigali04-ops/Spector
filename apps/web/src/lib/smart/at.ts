import { OBJ } from "./chips";

/*
 * An @ and what is typed after it, while that may still be naming something. The box opens its list there; an @ inside
 * a word (an email address) is only an @.
 */

export interface AtQuery {
  /** The @'s place in the sentence. */
  at: number;
  text: string;
}

/** Past this many characters it isn't a name any more. */
const LONGEST = 40;
/** Letters, digits and what an email address uses: an @ after one of these is inside a word. */
const WORDY = /[\p{L}\p{N}._%+-]/u;

export function atQuery(scan: string, caret: { from: number; to: number; chip: number | null }): AtQuery | null {
  if (caret.from !== caret.to || caret.chip !== null) return null;
  for (let i = caret.from - 1; i >= 0 && caret.from - i <= LONGEST + 1; i--) {
    const ch = scan[i]!;
    if (ch === "\n" || ch === OBJ) return null;
    if (ch !== "@") continue;
    const text = scan.slice(i + 1, caret.from);
    return (i > 0 && WORDY.test(scan[i - 1]!)) || /^\s/.test(text) ? null : { at: i, text };
  }
  return null;
}
