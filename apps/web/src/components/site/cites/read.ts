import { ABBREVIATIONS } from "@spector/core/case-names";
import { isCounted, keyOf, type Book, type Shelves } from "./books";

/*
 * Finds the case citations in a passage. It runs in the visitor's browser, so the brief never leaves it. It reads
 * what lawyers write: "Roe v. Wade, 410 U.S. 113, 153 (1973)", parallel citations, "925 F.3d at 1343", Westlaw and
 * Lexis numbers, a state's own numbering, and an opinion so new it has no page yet. Statutes and rules are left alone.
 */

export interface Place {
  start: number;
  end: number;
}

export type CiteKind =
  | "printed"
  /** "598 U.S. ___": the volume is known and the page isn't yet. */
  | "unpaged"
  /** Westlaw or Lexis: a database's number, not a page of a book. */
  | "database"
  /** A state's own number for the opinion: "2013 IL App (1st) 111279". */
  | "neutral"
  /** A publisher's looseleaf service: "17 Avi. Cas. (CCH) 17,321". */
  | "service"
  /** Written like a citation, to a book nobody lists. */
  | "unknown";

export interface PrintedPlace extends Place {
  book: Book;
  volume: number;
  page: number;
}

export interface Cite extends Place {
  kind: CiteKind;
  /** The abbreviation as written: "F. 3d", "WL", "IL App (1st)". */
  abbr: string;
  book: Book | null;
  volume: number;
  page: number;
  /** "925 F.3d at 1343" with no full citation before it: `page` is somewhere inside the case, not its first. */
  short: boolean;
  /** Pages of this book it points to inside the case, here and where the brief comes back to it by name. */
  pins: number[];
  /** The case's name as written, and where that starts. */
  name: string | null;
  /** The name is the last citation's: "aff'd, 533 F.2d 102". */
  borrowed: boolean;
  nameStart: number;
  /** The words between the last citation and this one, which the name rule reads. */
  before: string;
  /** The court and year in the parenthetical, as written; empty and 0 when it gives none. */
  court: string;
  year: number;
  /** The same case in other books, listed beside it. */
  also: PrintedPlace[];
  /** Where the brief comes back to it. */
  again: Place[];
}

const listed = (words: string) => new Set(words.split(" "));
const letters = (word: string) => word.toLowerCase().replace(/[^a-z&]/g, "");

// ------------------------------------------------------------------------------------------------ volume, book, page

interface Core extends Place {
  kind: CiteKind;
  abbr: string;
  book: Book | null;
  volume: number;
  page: number;
  short: boolean;
  /** Written with no periods ("91 Haw 470"), so it could be ordinary words: it needs a name and a year beside it. */
  bare: boolean;
}

/** How a state numbers its own opinions: year, court, number. */
const NEUTRAL =
  /^((?:19|20)\d\d)[\s-]+((?:IL|OK|UT|WI|ND|SD|MT|NM|NMSC|NMCA|VT|ME|WY|CO|COA|AR|AZ|LA|MS|NH|NC|Ohio|PA|VI|S\.D\.|N\.D\.)(?:[\s-]+(?:App\.?|APP|Super|CA|CR|CIV|SC|S\.C\.|COA|BC))*(?:\s*\([\w\s]+\))?)[\s-]+(\d{1,7})(?:-[UB])?\b/;
/** Written like a citation, but to a statute, a regulation or a journal. */
const NOT_A_CASE = /^(?:U\.?\s?S\.?\s?C|C\.?\s?F\.?\s?R|Fed\.\s?Reg|Stat\.|Pub\.\s?L|Cong\.|Op\.)|(?:\bRev|\bL\.\s?J|\bCode|\bStat|\bReg|\bAdmin)\b/;
/** The publisher in brackets after a looseleaf service's name. */
const PUBLISHER = /\((?:CCH|B\.?\s?N\.?\s?A\.?|P-H|RIA|West|Callaghan|LRP|MB|Bloomberg[\w ]*)\)/;
const MONTH = /^(?:jan|feb|mar|apr|may|june?|july?|aug|sept?|oct|nov|dec)$/;
/** Often written with no periods at all. Any other abbreviation needs a period, a series number or a second word. */
const BARE = listed("us sct led frd br tc ny fsupp bta cmr mj fedcl fappx");

/** Reads the citation whose volume starts at `at`, as far as its page. */
function coreAt(text: string, at: number, shelves: Shelves): Core | null {
  if (/[\w$§¶#/.-]/.test(text[at - 1] ?? " ")) return null;
  const neutral = NEUTRAL.exec(text.slice(at, at + 60));
  if (neutral) {
    const abbr = neutral[2]!.replace(/\s+/g, " ");
    return { start: at, end: at + neutral[0].length, kind: "neutral", abbr, book: null, volume: Number(neutral[1]), page: Number(neutral[3]), short: false, bare: false };
  }
  const volume = /^(\d{1,4})\s+(?=[A-Z])/.exec(text.slice(at, at + 12));
  if (!volume) return null;

  const from = at + volume[0].length;
  let i = from;
  // The abbreviation is everything between the volume and the first number after it.
  for (let words = 0; words < 8; words++) {
    const word = /^[^\s§¶(]\S*/.exec(text.slice(i, i + 40))?.[0];
    if (!word || /^[a-z]/.test(word)) return null;
    const end = i + word.length;
    // "5 U.S. (1 Cranch) 137": the older reporter's own number stands before the page.
    const gap = /^\s+(?:\((?:\d+\s+)?[A-Z][\w.' -]*\)\s*)?/.exec(text.slice(end, end + 40))?.[0];
    if (gap === undefined) return null;
    const service = PUBLISHER.test(gap);
    i = end + gap.length + (service ? (/^¶+\s*/.exec(text.slice(end + gap.length, end + gap.length + 6))?.[0].length ?? 0) : 0);
    const page = /^(?:(at)\s+)?(?:pp?\.\s*)?\*?(\d{1,8})\b(?!\s*%)/.exec(text.slice(i, i + 24));
    const blank = page ? null : /^(?:_{2,}|[-–—]{2,})/.exec(text.slice(i, i + 12));
    if (!page && !blank) continue;

    const abbr = text.slice(from, end).replace(/,$/, "").replace(/\s+/g, " ");
    const core = { start: at, end: i + (page ?? blank)![0].length, abbr, volume: Number(volume[1]), page: page ? Number(page[2]) : 0, short: Boolean(page?.[1]), bare: false };
    if (/^WL$|\bLEXIS$/i.test(abbr)) return page && core.volume >= 1900 ? { ...core, kind: "database", book: null, short: false } : null;
    if (core.page > 99999) return null;
    const book = MONTH.test(keyOf(abbr)) ? undefined : shelves.named(abbr);
    // "17 Av. Cas. (CCH) 17,714": some looseleaf services number by thousands. A comma after a page of a counted
    // series is a page pointed to.
    const thousands = service ? /^,\s?(\d{3})\b/.exec(text.slice(core.end, core.end + 6)) : book && !isCounted(book) ? /^,(\d{3})\b/.exec(text.slice(core.end, core.end + 5)) : null;
    if (thousands) {
      core.page = core.page * 1000 + Number(thousands[1]);
      core.end += thousands[0].length;
    }
    // "2012 Ark. 5": some states number their opinions by year under the same abbreviation as their old books.
    if (book?.kind === "state" && core.volume >= 1950) return { ...core, kind: "neutral", book: null };
    if (book) return { ...core, kind: page ? "printed" : "unpaged", book, bare: isBare(abbr, book) };
    if (service && page) return { ...core, kind: "service", book: null };
    const pointed = /^(?:[A-Z][A-Za-z'’]{0,8}\.\s?){1,4}(?:\d(?:d|th))?$/.test(abbr);
    return pointed && page && !core.short && !NOT_A_CASE.test(abbr) ? { ...core, kind: "unknown", book: null } : null;
  }
  return null;
}

/** "Day", "Hill" and "Black" are reporters and also words, and "Or." without its period is one too. */
function isBare(abbr: string, book: Book): boolean {
  if (!/[.\d]/.test(book.abbr)) return true;
  const words = abbr.split(" ");
  return !(/\./.test(abbr) || /\d(?:d|th)$/.test(abbr) || BARE.has(keyOf(abbr)) || (words.length > 1 && words.every((w) => /^[A-Z&]/.test(w))));
}

// --------------------------------------------------------------------- pages pointed to, parallel books, court and year

interface Tail {
  end: number;
  /** Pages of the book the citation starts with; those after another book are that book's. */
  pins: number[];
  also: Core[];
  court: string;
  year: number;
}

const YEAR = /\b(1[6-9]\d\d|20\d\d)\b/;
const DATE = /\b(?:Jan|Feb|Mar|Apr|May|June?|July?|Aug|Sept?|Oct|Nov|Dec)[a-z]*\.?\s*\d{0,2},?\s*$/;
/** The end of "153-54": two digits stand for the last two of the first number. */
const rangeEnd = (from: string, to: string) => Number(to.length < from.length ? from.slice(0, from.length - to.length) + to : to);

function tailAt(text: string, from: number, shelves: Shelves): Tail {
  const tail: Tail = { end: from, pins: [], also: [], court: "", year: 0 };
  // "at 51-52 & n.3": the rest of the page just read.
  const rest = /^(?:\s*[-–—]\s*\*?(\d{1,5})\b)?(?:\s*,?\s*(?:&\s*)?(?:nn?|fns?)\.\s*\d+(?:\s*[-–—,&]\s*\d+(?!\s+[A-Z]))*)?/.exec(text.slice(from, from + 40));
  if (rest?.[1]) tail.pins.push(rangeEnd(/\d+$/.exec(text.slice(Math.max(0, from - 6), from))![0], rest[1]));
  tail.end += rest?.[0].length ?? 0;
  for (let n = 0; n < 12; n++) {
    const comma = /^\s*,\s*(?:at\s+)?(?=\*?\d)/.exec(text.slice(tail.end, tail.end + 24));
    if (!comma) break;
    const at = tail.end + comma[0].length;
    const parallel = coreAt(text, at, shelves);
    if (parallel && !parallel.short) {
      tail.also.push(parallel);
      tail.end = parallel.end;
      continue;
    }
    const pin = /^\*?(\d{1,5})(?:\s*[-–—]\s*\*?(\d{1,5}))?\b(?:\s*,?\s*(?:&\s*)?(?:nn?|fns?)\.\s*\d+(?:\s*[-–—]\s*\d+)?)?/.exec(text.slice(at, at + 40));
    // "410 U.S. 113, 5 days later": a number with a word after it isn't a page.
    if (!pin || /^\s+(?!and\b|et seq)[A-Za-z]/.test(text.slice(at + pin[0].length, at + pin[0].length + 9))) break;
    if (tail.also.length === 0) {
      tail.pins.push(Number(pin[1]));
      if (pin[2]) tail.pins.push(rangeEnd(pin[1]!, pin[2]));
    }
    tail.end = at + pin[0].length;
  }
  // California lists the other books in brackets: "49 Cal.3d 991 [264 Cal.Rptr. 386, 782 P.2d 627]".
  for (let open = /^\s*\[\s*/.exec(text.slice(tail.end, tail.end + 6)), n = 0; open && n < 4; n++) {
    const at = tail.end + open[0].length;
    const parallel = coreAt(text, at, shelves);
    if (!parallel || parallel.short) break;
    tail.also.push(parallel);
    const close = /^\s*\]/.exec(text.slice(parallel.end, parallel.end + 4));
    tail.end = parallel.end + (close?.[0].length ?? 0);
    open = close ? null : /^\s*,\s*/.exec(text.slice(tail.end, tail.end + 4));
  }
  // The first parenthesis with a year in it, past any "(en banc)" before it.
  for (let look = tail.end, n = 0; n < 3; n++) {
    const paren = /^\s*,?\s*[([]([^()[\]]{0,120})[)\]]/.exec(text.slice(look, look + 140));
    if (!paren) break;
    look += paren[0].length;
    const year = YEAR.exec(paren[1]!);
    if (!year) continue;
    tail.year = Number(year[1]);
    tail.court = courtIn(paren[1]!.slice(0, year.index));
    tail.end = look;
    break;
  }
  return tail;
}

const courtIn = (text: string) => text.replace(DATE, "").replace(/[\s,]+$/, "").replace(/\s+/g, " ").trim();

// ------------------------------------------------------------------------------------------------------- the case's name

/** Words that lead into a case's name and aren't part of it. */
const LEAD_INS = listed(
  "see also generally eg cf compare with accord contra but under per in and as to from of on by following citing quoting unlike like thus here because since both held holds holding applying relying that when where while although however moreover further then later id ibid court courts plaintiff plaintiffs defendant defendants",
);
/** Who is speaking in "The Supreme Court in Lauritzen v. Larsen". */
const SPEAKERS = listed("court courts justice judge circuit panel appeals division majority dissent congress");
/** Lowercase words that sit inside one. */
const CONNECTORS = listed("of the and & for ex rel re on in de la le del du van von der den a an et al parte to at by as with");

/** Short words that end a sentence and never a name. */
const PLAIN = listed(
  "act acts case cases court courts rule rules law laws order orders claim claims trial party parties issue facts fact relief action motion here there this that it now so not too way day year " +
    "first second third fourth fifth sixth seventh eighth ninth tenth eleventh circuit circuits district districts state states congress constitution statute statutes amendment government defendant defendants plaintiff plaintiffs standard test reason reasons question answer same others both none",
);
/** A period that belongs to an abbreviation ("Co.", "U.S.", "J.", "Dep't.") and doesn't end a sentence. */
const abbreviated = (word: string) =>
  !PLAIN.has(letters(word)) &&
  (/^\W*(?:[A-Za-z]\.)+\W*$/.test(word) || ABBREVIATIONS[letters(word)] !== undefined || /^\W*(?:[A-Z][a-z]{0,6}|[A-Z][a-z]*['’][a-z]{1,3}|rel|al)\.\W*$/.test(word));
export const endsSentence = (word: string) => /[.?!]["”’)]*$/.test(word) && !abbreviated(word);
const tidy = (name: string) =>
  name
    .replace(/\s+/g, " ")
    .replace(/\s(vs?\.)(?=\S)/, " $1 ")
    .replace(/[\s,]+$/, "")
    .trim();

/** The case's name at the end of `before`, and where it starts: "See Roe v. Wade, " holds "Roe v. Wade" at 4. */
export function nameBefore(before: string): { name: string; at: number } | null {
  // "Roe v. Doe, --- U.S. ----, 138 S. Ct. 1532": the blank belongs to the citation, not the name. So does the docket
  // number in "Garza v. Hargan, No. 17-5236, 2017 WL 9854552", though not the one in "Smith v. Local No. 391".
  const head = before
    .replace(/[\s,]+$/, "")
    .replace(/[\s,]*[-–—_]+\s?(?:U\.\s?S\.|F\.\s?4th|S\.\s?Ct\.)[\s,–—_-]*$/, "")
    .replace(/\s*,\s*(?:(?:Case|Civ(?:il|\.)?(?:\s?A(?:ction|\.))?|C\.\s?A\.|Cr(?:im)?\.|Dkt\.|Docket|Index|Appeal|Adv\.(?:\s?Proc\.)?)\s+)?Nos?\.\s*[\w:.,&()/ –-]{1,80}$/, "");
  const versus = [...head.matchAll(/\s(?:v|vs)(?:\.\s*|\s+)(?=["“']?[A-Z\d])/g)].at(-1);
  const single = /(?:^|[\s("“])((?:In re|Ex parte|In the Matter of|Matter of)\s+[A-Z][^;:()[\]]{0,140}(?:\([^()]{1,60}\)[^;:()[\]]{0,40})?)$/.exec(head)?.[1];
  if (single && (!versus || head.length - single.length > versus.index)) return { name: tidy(single), at: head.length - single.length };
  if (!versus) return null;

  // The second party has to run right up to the citation: anything that ends a name before that means it ended earlier.
  const right = head.slice(versus.index + versus[0].length);
  // "Commercial Airways (Pty) Ltd." has a parenthesis of its own.
  const spoken = right.replace(/\s*\([A-Z][^()\d]{0,40}\)/g, "");
  const after = spoken.split(/\s+/);
  if (after.length > 22 || /[;()[\]]/.test(spoken)) return null;
  if (after.some((word, i) => (/^[a-z]/.test(word) && !CONNECTORS.has(letters(word))) || (i < after.length - 1 && endsSentence(word)))) return null;

  // Back over the words that can belong to the first party.
  const left = [...head.slice(0, versus.index).matchAll(/\S+/g)].map((m) => ({ word: m[0], at: m.index }));
  let first = left.length;
  while (first > 0 && left.length - first < 14) {
    const { word } = left[first - 1]!;
    if (/[;:)\]”"]$/.test(word) || endsSentence(word)) break;
    if (!/^[("“‘'[]*[A-Z\d]/.test(word) && !CONNECTORS.has(letters(word))) break;
    first -= 1;
  }
  // Then forward past the words that only lead into it: "See", "In", "The Court in".
  const leads = (i: number): boolean => {
    const word = left[i]?.word;
    if (!word || i >= left.length - 1) return false;
    const next = left[i + 1]!.word;
    if (/^in$/i.test(word) && next === "re") return false;
    if (/^the$/i.test(word)) return /^t/.test(word) || leads(i + 1);
    return LEAD_INS.has(letters(word)) || /^\W*[a-z]/.test(word) || /ly,$/.test(word) || /^\W*\d+\W*$/.test(word);
  };
  const spokenIn = left.findLastIndex(({ word }, i) => i > first && i < left.length - 1 && word === "in" && left[i + 1]!.word !== "re" && left.slice(first, i).some((w) => SPEAKERS.has(letters(w.word))));
  if (spokenIn > 0) first = spokenIn + 1;
  while (leads(first)) first += 1;
  const start = left[first];
  if (!start) return null;
  const at = start.at + (/^["“‘'([]+/.exec(start.word)?.[0].length ?? 0);
  return { name: tidy(head.slice(at)), at };
}

/** The name of a short form: "In Varghese, " holds "Varghese". */
function shortName(before: string): { name: string; at: number } | null {
  const run = /(?:^|[\s("“])([A-Z][\w'’&.-]*(?:\s+[A-Z][\w'’&.-]*){0,4}),?\s*$/.exec(before);
  if (!run) return null;
  const words = run[1]!.split(/\s+/);
  while (words.length > 0 && LEAD_INS.has(letters(words[0]!))) words.shift();
  if (words.length === 0) return null;
  const name = words.join(" ");
  return { name, at: before.lastIndexOf(words[0]!, before.length) };
}

// ---------------------------------------------------------------------------------------------------------- the passage

/** "aff'd, 123 F.3d 456": the same case, further on. */
const HISTORY = /(?:aff|rev)['’]?d|(?:cert(?:iorari)?\.?|writ|appeal|lv|leave|review)\s+(?:to appeal\s+)?(?:denied|granted|dismissed|ref['’]?d)|vacated|modified|amended|remanded|reh['’]?g/i;
/** "Id. at 390, 101 S. Ct. 677": the other book's page for the citation just before. */
const SAME_AGAIN = /\bid\.\s+at\s+[\d\s,&n.–—-]*$/i;

/** Whether nothing else could be meant by it. */
function isCitation(core: Core, tail: Tail, name: string | null): boolean {
  if (core.kind === "unknown" || core.bare) return tail.year > 0 && name !== null;
  const book = core.book;
  if (!book || isCounted(book) || (book.kind !== "state" && book.kind !== "special")) return true;
  return tail.year > 0 || name !== null || core.short || /\d(?:d|th)$/.test(book.abbr);
}

/**
 * The citation a short form goes back to: by name when it gives one, and otherwise the case of that volume that starts
 * nearest before the page.
 */
function meantBy(core: Core, before: string, cites: readonly Cite[]): { cite: Cite; named: boolean } | undefined {
  const inVolume = cites.flatMap((cite) => {
    const at = cite.kind === "printed" ? [cite, ...cite.also].find((p) => p.book === core.book && p.volume === core.volume && p.page <= core.page) : undefined;
    return at ? [{ cite, from: at.page }] : [];
  });
  const word = letters(shortName(before)?.name.split(" ").at(-1) ?? "");
  const byName = word.length > 2 ? inVolume.findLast(({ cite }) => cite.name !== null && letters(cite.name).includes(word)) : undefined;
  const nearest = inVolume.reduce<(typeof inVolume)[number] | undefined>((best, x) => (!best || x.from >= best.from ? x : best), undefined);
  const meant = byName ?? nearest;
  return meant && { cite: meant.cite, named: byName !== undefined };
}

/** Every case citation in `text`, in the order they come. A case cited twice is listed once. */
export function readBrief(text: string, shelves: Shelves): Cite[] {
  const cites: Cite[] = [];
  let last = 0;
  const numbers = /\d{1,4}(?=[\s-])/g;
  for (let m = numbers.exec(text); m; m = numbers.exec(text)) {
    const core = coreAt(text, m.index, shelves);
    if (!core) continue;
    const from = Math.max(last, text.lastIndexOf("\n\n", core.start), core.start - 600, 0);
    let before = text.slice(from, core.start);
    const tail = tailAt(text, core.end, shelves);

    const back = core.short ? meantBy(core, before, cites) : undefined;
    if (back) {
      const named = shortName(before);
      // A page of the book listed beside it, or of a case we only suppose is meant, isn't one to check.
      if (back.named && core.book === back.cite.book) back.cite.pins.push(core.page, ...tail.pins);
      back.cite.again.push({ start: named ? from + named.at : core.start, end: tail.end });
      last = numbers.lastIndex = tail.end;
      continue;
    }

    if (cites.length > 0 && SAME_AGAIN.test(before)) {
      last = numbers.lastIndex = tail.end;
      continue;
    }

    // California puts the year first: "People v. Marsden (1970) 2 Cal.3d 118".
    const early = tail.year ? null : /\s*\(([^()]{0,60}?)\b((?:1[6-9]|20)\d\d)\)\s*$/.exec(before);
    if (early) {
      tail.year = Number(early[2]);
      tail.court = courtIn(early[1]!);
      before = before.slice(0, early.index);
    }
    const found = nameBefore(before) ?? (core.short ? shortName(before) : null);
    const borrowed = !found && HISTORY.test(before) && before.length < 90;
    const name = found?.name ?? (borrowed ? (cites.at(-1)?.name ?? null) : null);
    if (!isCitation(core, tail, name)) continue;

    const nameStart = found ? from + found.at : core.start;
    const twin = cites.find((c) => c.kind === core.kind && c.abbr === core.abbr && c.volume === core.volume && c.page === core.page && (!found || !c.name || letters(found.name) === letters(c.name)));
    if (twin) {
      twin.pins.push(...tail.pins);
      twin.again.push({ start: nameStart, end: tail.end });
    } else {
      const also = tail.also.flatMap(({ start, end, book, volume, page, kind }) => (book && kind === "printed" ? [{ start, end, book, volume, page }] : []));
      const { kind, abbr, book, volume, page, short } = core;
      cites.push({ start: core.start, end: tail.end, kind, abbr, book, volume, page, short, pins: tail.pins, name, borrowed, nameStart, before, court: tail.court, year: tail.year, also, again: [] });
    }
    last = numbers.lastIndex = tail.end;
  }
  for (const cite of cites) cite.pins = [...new Set(cite.pins)];
  return cites;
}
