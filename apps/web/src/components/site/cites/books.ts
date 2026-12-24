import { SERIES } from "./series-data";

/*
 * The law reports the citation checker knows: 1,308 series from Free Law Project's reporters-db, with the volumes
 * Harvard's Caselaw Access Project can open. scripts/build-law-books.mjs writes both data files. The list is loaded on
 * first use, so nobody downloads it to read the page.
 */

export type BookKind = "circuit" | "district" | "federal" | "region" | "state" | "special";

export interface Book {
  /** As a brief writes it: "F.3d". */
  abbr: string;
  name: string;
  kind: BookKind;
  /** The year it stopped; 0 while it's still printed. */
  to: number;
  /** The last volume of a series that stopped; 0 when it goes on, or nobody has counted. */
  last: number;
  /** Harvard's name for it, empty when Harvard has none of it. */
  slug: string;
  /** Harvard has every case in the volumes it holds, so a page with none on it is a page with none on it. */
  whole: boolean;
  held: readonly (readonly [number, number])[];
}

/** abbreviation, name, kind, first year, last year, last volume, Harvard's name, whole, volumes held, other spellings */
type Row = readonly [string, string, BookKind, number, number, number, string, number, string, string];

export interface Shelves {
  books: readonly Book[];
  /** The series a brief means by an abbreviation, however it is spaced or pointed. */
  named(abbreviation: string): Book | undefined;
  bySlug(slug: string): Book | undefined;
}

/** "F. 3d", "F.3d" and "F3d" are one abbreviation. */
export const keyOf = (abbreviation: string) => abbreviation.toLowerCase().replace(/[^a-z0-9]/g, "");

export function shelve(rows: readonly (readonly (string | number)[])[]): Shelves {
  const books: Book[] = [];
  const names = new Map<string, Book>();
  const slugs = new Map<string, Book>();
  const others: [string, Book][] = [];
  for (const row of rows as unknown as readonly Row[]) {
    const [abbr, name, kind, , to, last, slug, whole, held, spellings] = row;
    const book: Book = {
      abbr,
      name,
      kind,
      to,
      last,
      slug,
      whole: whole === 1,
      held: held
        ? held.split(",").map((run) => {
            const [a, b] = run.split("-").map(Number);
            return [a!, b ?? a!] as const;
          })
        : [],
    };
    books.push(book);
    if (!names.has(keyOf(abbr))) names.set(keyOf(abbr), book);
    if (slug && !slugs.has(slug)) slugs.set(slug, book);
    for (const other of spellings.split("|").filter(Boolean)) others.push([keyOf(other), book]);
  }
  // A series' own abbreviation always wins over another's second spelling.
  for (const [key, book] of others) if (!names.has(key)) names.set(key, book);
  return { books, named: (abbreviation) => names.get(keyOf(abbreviation)), bySlug: (slug) => slugs.get(slug) };
}

let loading: Promise<Shelves> | null = null;

/** The whole list, fetched once. A failed fetch is tried again next time. */
export function loadShelves(): Promise<Shelves> {
  loading ??= import("./books-data.json").then(
    (file) => shelve(file.default as (string | number)[][]),
    (error: unknown) => {
      loading = null;
      throw error;
    },
  );
  return loading;
}

/** Whether Harvard has this volume to open. */
export const holds = (book: Book, volume: number) => book.slug !== "" && book.held.some(([a, b]) => a <= volume && volume <= b);

const YEAR_MS = 365.25 * 24 * 60 * 60 * 1000;
const series = (abbr: string) => SERIES[abbr];
/** Whether its volumes are counted year by year: the national series, which a citation can mean and nothing else can. */
export const isCounted = (book: Pick<Book, "abbr">) => book.abbr in SERIES;

/**
 * The highest volume a series can have reached, or 0 when that isn't known. A series that stopped has a real last
 * volume. For one still printed it's an estimate that errs high: past it a volume can't exist, short of it it may.
 */
export function limitOf(book: Pick<Book, "abbr" | "last">, now: Date): number {
  if (book.last) return book.last;
  if (book.abbr === "S. Ct.") return now.getUTCFullYear() - 1879;
  const s = series(book.abbr);
  if (!s?.pace) return 0;
  const counted = s.ends.at(-1)!;
  const since = Math.max(0, (now.getTime() - Date.UTC(s.from + s.ends.length, 0, 1)) / YEAR_MS);
  return Math.ceil(counted + since * s.pace * 1.25 + Math.max(8, s.pace / 2));
}

/** About where a series' shelf ends today, for drawing it: its last volume, or the pace carried on from the last count. 0 when unknown. */
export function shelfEnd(book: Pick<Book, "abbr" | "last">, now: Date): number {
  if (book.last) return book.last;
  if (book.abbr === "S. Ct.") return now.getUTCFullYear() - 1880;
  const s = series(book.abbr);
  if (!s?.pace) return 0;
  return Math.round(s.ends.at(-1)! + Math.max(0, (now.getTime() - Date.UTC(s.from + s.ends.length, 0, 1)) / YEAR_MS) * s.pace);
}

/** Open series whose volumes keep an even pace, checked against volumes from 2020 on; for the rest a year past the scans is a guess. */
const EVEN = new Set(["U.S.", "F.4th", "F. Supp. 3d"]);

export interface Years {
  about: number;
  from: number;
  to: number;
}

/** The years a volume's cases can come from, or null when nobody has counted that far. */
export function yearsOf(book: Pick<Book, "abbr">, volume: number): Years | null {
  // West's Supreme Court Reporter gives each term its own number: 107 S. Ct. is October 1986 to June 1987.
  if (book.abbr === "S. Ct.") return { about: volume + 1880, from: volume + 1878, to: volume + 1881 };
  const s = series(book.abbr);
  if (!s) return null;
  const counted = s.ends.findIndex((end) => end >= volume);
  if (counted >= 0) return { about: s.from + counted, from: s.from + counted - 1, to: s.from + counted + 1 };
  if (!s.pace || !EVEN.has(book.abbr)) return null;
  const at = s.from + s.ends.length + (volume - s.ends.at(-1)!) / s.pace;
  return { about: Math.floor(at), from: Math.floor(at) - 2, to: Math.floor(at) + 2 };
}

/** The volumes of a series that hold a year's cases: first and last. Null outside the years counted. */
export function volumesIn(abbr: string, year: number): readonly [number, number] | null {
  if (abbr === "S. Ct.") return year >= 1883 ? [year - 1880, year - 1879] : null;
  const s = series(abbr);
  const i = s ? year - s.from : -1;
  if (!s || i < 0 || i >= s.ends.length) return null;
  const end = s.ends[i]!;
  if (!end) return null;
  const before = i > 0 ? s.ends[i - 1]! : 0;
  return [Math.min(before + 1, end), end];
}

/** The page at CourtListener that finds a citation, by volume, book and page. */
export const courtListener = (abbr: string, volume: number, page: number) =>
  `https://www.courtlistener.com/c/${encodeURIComponent(abbr)}/${volume}/${page}/`;
