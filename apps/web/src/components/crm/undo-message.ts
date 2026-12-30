type Word = (n: number) => string;

const number = (n: number) => n.toLocaleString("en-US");

/**
 * What an Undo says when not every record went back: some were changed by someone since (their change stands), and
 * some kept the new value because what they held can't be set again (one of the firm's options archived since, or
 * someone who has left the firm). When none went back it says nothing was undone. True when every record went back.
 */
export function partlyUndone(done: string, { count, skipped, kept }: { count: number; skipped: number; kept: number }, word: Word): string | true {
  if (!skipped && !kept) return true;
  if (!count) {
    const why: string[] = [];
    if (skipped) why.push(`${number(skipped)} ${word(skipped)} ${skipped === 1 ? "was" : "were"} changed since`);
    if (kept) why.push(`${number(kept)} ${word(kept)} held ${kept === 1 ? "a value" : "values"} that can't be set again`);
    return `Nothing was undone: ${why.join(" and ")}`;
  }
  const parts: string[] = [];
  if (skipped) parts.push(`${number(skipped)} ${word(skipped)} changed since`);
  if (kept) parts.push(`${number(kept)} ${word(kept)} whose earlier value can't be set again`);
  return `${done}, except ${parts.join(" and ")}`;
}

/**
 * What the Undo of a delete says: how many came back, and how many didn't (another client has the name now, or the
 * time to restore them has passed).
 */
export function restoredText({ count, skipped }: { count: number; skipped: number }, word: Word): string {
  if (!count && skipped) return `Nothing was restored: ${number(skipped)} ${word(skipped)} couldn't be brought back`;
  const done = `Restored ${number(count)} ${word(count)}`;
  return skipped ? `${done}. ${number(skipped)} couldn't be brought back` : done;
}
