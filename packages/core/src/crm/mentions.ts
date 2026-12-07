/*
 * Colleagues @mentioned in a note: "@Marcus Ortiz" at the start of a word. The text is the record
 * of who was named, so a mention edited out of a note is no longer one. An @ inside an email
 * address isn't a mention, and a name has to end where the word does ("@Rachel Leeann" names no one).
 */

export interface Mentionable {
  id: string;
  name: string;
}

/** Letters, digits and what an email address's local part uses: an @ after one of these is inside a word. */
const WORDY = /[\p{L}\p{N}._%+-]/u;
const LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;

/** Where a member is mentioned: `text.slice(start, end)` is "@Marcus Ortiz". */
export interface FoundMention {
  id: string;
  start: number;
  end: number;
}

/** Every mention in `text`, in order, a member named twice found twice: for showing them. */
export function findMentions(text: string, members: readonly Mentionable[]): FoundMention[] {
  // The longest name first, so "@Marcus Ortiz-Hale" isn't read as "@Marcus Ortiz".
  const named = members
    .map((m) => ({ id: m.id, name: m.name.trim() }))
    .filter((m) => m.name.length > 0)
    .sort((a, b) => b.name.length - a.name.length);
  // Case doesn't matter, accents do. Compared in place: lowercasing can change a string's length.
  const same = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: "accent" }) === 0;
  const found: FoundMention[] = [];

  for (let at = text.indexOf("@"); at !== -1; at = text.indexOf("@", at + 1)) {
    if (at > 0 && WORDY.test(text[at - 1]!)) continue;
    const hit = named.find((m) => {
      const end = at + 1 + m.name.length;
      return same(text.slice(at + 1, end), m.name) && !LETTER_OR_DIGIT.test(text[end] ?? "");
    });
    if (hit) found.push({ id: hit.id, start: at, end: at + 1 + hit.name.length });
  }
  return found;
}

/** The ids of the members named in `text`, in the order they're first named, each once. */
export function mentionsIn(text: string, members: readonly Mentionable[]): string[] {
  return [...new Set(findMentions(text, members).map((m) => m.id))];
}
