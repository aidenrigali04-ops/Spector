/*
 * How a matter's channel is named: the product's own rule (packages/core/src/messages/names.ts, M3), so what the page
 * shows a visitor typing is what they'd get.
 */

const MAX = 80;

/** Lower case, accents folded, every other run of characters a hyphen. Null when nothing is left. */
export function channelName(input: string): string | null {
  const slug = input
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, MAX)
    .replace(/-+$/, "");
  return slug || null;
}

/** A channel's name from its matter's title; when that's taken, with the matter number. */
export function matterChannel(title: string, number: string, taken: ReadonlySet<string>): string {
  const base = channelName(title) ?? "channel";
  return taken.has(base) ? `${base}-${channelName(number)}` : base;
}
