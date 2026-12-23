import { fold } from "../crm/search";

const MAX = 80;

/**
 * A channel name from what someone typed: lower case, accents folded, every other run of characters a hyphen, at most
 * 80 characters. Null when nothing is left. The database's `private.channel_slug` does the same.
 */
export function channelName(input: string): string | null {
  const slug = fold(input)
    .replace(/[^a-z0-9_]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, MAX)
    .replace(/-+$/, "");
  return slug || null;
}

/** A record channel's name: its title; when taken, with the matter number; then with a counter. */
export function recordChannelName(title: string, matterNumber: string | null, taken: ReadonlySet<string>): string {
  const base = channelName(title) ?? "channel";
  if (!taken.has(base)) return base;
  const num = matterNumber ? channelName(matterNumber) : null;
  if (num) {
    const withNumber = `${base.slice(0, MAX - 1 - num.length)}-${num}`;
    if (!taken.has(withNumber)) return withNumber;
  }
  for (let n = 2; ; n++) {
    const candidate = `${base.slice(0, MAX - 5)}-${n}`;
    if (!taken.has(candidate)) return candidate;
  }
}
