/**
 * What an Undo says when not every record went back: some were changed by someone since (their change stands), and
 * some kept the new value because what they held can't be set again (one of the firm's options archived since, or
 * someone who has left the firm). True when every record went back.
 */
export function partlyUndone(done: string, { skipped, kept }: { skipped: number; kept: number }, word: (n: number) => string): string | true {
  const number = (n: number) => n.toLocaleString("en-US");
  const parts: string[] = [];
  if (skipped) parts.push(`${number(skipped)} ${word(skipped)} changed since`);
  if (kept) parts.push(`${number(kept)} ${word(kept)} whose earlier value can't be set again`);
  return parts.length ? `${done}, except ${parts.join(" and ")}` : true;
}
