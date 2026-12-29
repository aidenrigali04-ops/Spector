import type { CONTACT_ROLES } from "./properties";
import { fold } from "./search";

/*
 * Cleanup (M1, Slice 6): what Spector proposes in the data quality list. The same client or person on file twice, a
 * person's company written another way than their client's name, and the role a job title points to. Code finds what
 * may be one of these (here, by how names look); Spector says which are; and a person accepts each, or doesn't.
 */

/** As many of each kind as are read at once. */
export const CLEANUP_MAX = 25;

/** A person's role at their client. */
export type ContactRoleKey = (typeof CONTACT_ROLES)[number];

/** A client or a person as a proposal shows it. */
export interface CleanupRecord {
  id: string;
  name: string;
  /** What tells it apart: a client's website or email, a person's job and client. */
  detail: string | null;
}

export type CleanupItem =
  /** Two records that may be one. The older first: the one a merge keeps, unless it's swapped. */
  | { kind: "duplicate"; key: string; object: "client" | "person"; a: CleanupRecord; b: CleanupRecord; why: string }
  /** A person's Company, to be written as their client's name is. */
  | { kind: "company"; key: string; person: CleanupRecord; client: { id: string; name: string }; from: string }
  /** The role their job title points to, for a person with none at their client. */
  | { kind: "role"; key: string; person: CleanupRecord; client: { id: string; name: string }; title: string; role: ContactRoleKey };

export interface Cleanup {
  items: CleanupItem[];
  /** The keys of all that was read, proposed or not, so the next look reads others. */
  looked: string[];
  /** There's more to read. */
  more: boolean;
}

/** How two names look alike, the surest first. */
export const ALIKE = ["letters", "order", "initials", "shorter", "last_name"] as const;
export type Alike = (typeof ALIKE)[number];

/** Each, in the words a proposal says it with. */
export const ALIKE_WORDS: Record<Alike, string> = {
  letters: "The names are nearly the same.",
  order: "The names have the same words in another order.",
  initials: "One name is the other's initials.",
  shorter: "One name is short for the other.",
  last_name: "They share a last name and a client.",
};

const ENDINGS = new Set(["llc", "llp", "lllp", "pllc", "lp", "pc", "plc", "inc", "incorporated", "co", "corp", "corporation", "company", "ltd", "limited", "pa"]);
const SMALL = new Set(["and", "the", "of"]);

const words = (name: string) =>
  fold(name)
    .replace(/['’.]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .split(" ")
    .filter((w) => w && !SMALL.has(w));

/** A company's name as its words, without what it's incorporated as ("LLC"). */
function companyWords(name: string): string[] {
  const all = words(name);
  let end = all.length;
  while (end > 1 && ENDINGS.has(all[end - 1]!)) end--;
  return all.slice(0, end);
}

/** Whether one is written as the other with at most `max` letters put in, left out or changed; two swapped count once. */
export function within(a: string, b: string, max: number): boolean {
  if (Math.abs(a.length - b.length) > max) return false;
  let before: number[] = [];
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      let least = Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) least = Math.min(least, before[j - 2]! + 1);
      next.push(least);
    }
    if (Math.min(...next) > max) return false;
    before = row;
    row = next;
  }
  return row[b.length]! <= max;
}

/** A slip or two in a long name, one in a short one, none in a name of a few letters. */
const slips = (a: string, b: string) => {
  const least = Math.min(a.length, b.length);
  return least >= 12 ? 2 : least >= 5 ? 1 : 0;
};
const sorted = (all: readonly string[]) => [...all].sort().join(" ");
const figures = (all: readonly string[]) => all.filter((w) => /\d/.test(w)).join(" ");

/** How two companies' names look alike; null when they don't. "Harbor 12 LLC" and "Harbor 14 LLC" don't. */
export function alikeCompanies(a: string, b: string): Alike | null {
  const [x, y] = [companyWords(a), companyWords(b)];
  if (!x.length || !y.length || figures(x) !== figures(y)) return null;
  const [p, q] = [x.join(""), y.join("")];
  if (p === q) return "letters";
  if (sorted(x) === sorted(y)) return "order";
  if (within(p, q, slips(p, q))) return "letters";
  const [short, long] = x.length <= y.length ? [x, y] : [y, x];
  if (short.length === 1 && long.length >= 3 && short[0] === long.map((w) => w[0]).join("")) return "initials";
  if (short.length < long.length && short.every((w, i) => w === long[i]) && (short.length > 1 || short[0]!.length >= 8)) return "shorter";
  return null;
}

export interface PersonName {
  first: string | null;
  last: string | null;
}

/** How two people's names look alike; null when they don't. `together`: they're at the same client. */
export function alikePeople(a: PersonName, b: PersonName, together: boolean): Alike | null {
  const [af, al, bf, bl] = [a.first, a.last, b.first, b.last].map((n) => words(n ?? "").join(""));
  if (!af || !bf) return null;
  if (af === bf && al === bl) return "letters";
  if (al && al === bf && af === bl) return "order";
  if (!al || !bl) return null;
  if (al === bl) {
    const [short, long] = af.length <= bf.length ? [af, bf] : [bf, af];
    if (long.startsWith(short)) return "shorter";
    // "Ana" and "Anna", "Jon" and "John": beside one last name, a slip in a short name counts too.
    if (short.length >= 3 && within(af, bf, 1)) return "letters";
    return together ? "last_name" : null;
  }
  return within(af + al, bf + bl, slips(af + al, bf + bl)) ? "letters" : null;
}

/** A name with each one of its letters left out, and with none: two names a slip apart share one. */
const nearly = (name: string) => (name.length < 5 || name.length > 60 ? [name] : [name, ...Array.from(name, (_, i) => name.slice(0, i) + name.slice(i + 1))]);

/** What a company's name is found beside others by. */
export function companyKeys(name: string): string[] {
  const all = companyWords(name);
  const whole = all.join("");
  return [
    ...nearly(whole).map((n) => `~${n}`),
    ...all.filter((w) => w.length > 2).map((w) => `w${w}`),
    ...(all.length >= 3 ? [`i${all.map((w) => w[0]).join("")}`] : all.length === 1 && whole.length <= 8 ? [`i${whole}`] : []),
  ];
}

/** What a person's name is found beside others by. */
export function personKeys({ first, last }: PersonName): string[] {
  const [f, l] = [words(first ?? "").join(""), words(last ?? "").join("")];
  return [...nearly(f + l).map((n) => `~${n}`), ...(l ? [`l${l}`, `s${sorted([f, l])}`] : [])];
}

/** A word more names than this have says nothing about any two of them ("Holdings"). */
const COMMON = 120;

/** The pairs that `alike` says something about, out of those found beside each other by a key: the surest first, then as given. */
export function alikePairs<T>(all: readonly T[], keys: (record: T) => readonly string[], alike: (a: T, b: T) => Alike | null): { a: T; b: T; how: Alike }[] {
  const beside = new Map<string, number[]>();
  all.forEach((record, i) => {
    for (const k of new Set(keys(record))) {
      const at = beside.get(k);
      if (at) at.push(i);
      else beside.set(k, [i]);
    }
  });
  const read = new Set<number>();
  const found: { i: number; j: number; how: Alike }[] = [];
  for (const at of beside.values()) {
    if (at.length < 2 || at.length > COMMON) continue;
    for (let x = 0; x < at.length; x++)
      for (let y = x + 1; y < at.length; y++) {
        const [i, j] = [at[x]!, at[y]!];
        const pair = i * all.length + j;
        if (read.has(pair)) continue;
        read.add(pair);
        const how = alike(all[i]!, all[j]!);
        if (how) found.push({ i, j, how });
      }
  }
  return found.sort((p, q) => ALIKE.indexOf(p.how) - ALIKE.indexOf(q.how) || p.i - q.i || p.j - q.j).map(({ i, j, how }) => ({ a: all[i]!, b: all[j]!, how }));
}
