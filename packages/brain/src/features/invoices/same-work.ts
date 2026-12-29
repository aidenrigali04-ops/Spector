import { notIn } from "../docs/checks";
import { DONE, flat, GOES_ON, HANDED_ON, MONEY, namesNotIn, NOT_YET } from "./checks";

/**
 * Whether two descriptions of a line on a bill are the same work (Invoicing, Slice 6d), by their words: every word of the
 * new one that says something comes from the old one, in its order, and none of the old one's is lost. A word may take
 * another form, an abbreviation may be written out and a slip put right. What this can't tell is refused: the line then
 * keeps the words it has.
 */

/** Words that say nothing of the work. "From" and "by" do, and so do "not" and "without". */
const GLUE = new Set("a an and the of to in on at as or for with w into onto upon over under per via re is are was were be been it its this that these those which who whom whose her his their our regarding concerning about relating related between among including incl also then than further each both any all such same".split(" "));
/** What a tidier description may leave out. */
const FILLER = new Set("briefly quickly quick just etc".split(" "));
/** Different words for one thing, and the forms of a verb that don't look alike. */
const ALIKE: readonly ReadonlySet<string>[] = [
  "call called calls calling telephone telephoned phone phoned tel telcon",
  "meet meets met meeting meetings mtg",
  "email emails emailed emailing em",
  "send sends sent sending",
  "write writes wrote written writing",
  "speak speaks spoke spoken speaking",
  "draw draws drew drawn drawing",
  "respond responds responded responding response responses resp",
  "analyze analyzed analyzing analyse analysed analysis",
  "review reviewed reviewing rev rvw",
  "revise revised revising revision revisions",
  "correspondence corresponded corr",
  "deposition depositions depo depos",
  "conference conferred confer conf telcon",
  "discovery disc",
  "document documents doc docs",
  "exhibit exhibits ex exh",
  "section sections sec",
  "paragraph paragraphs para",
  "plaintiff plaintiffs pltf",
  "defendant defendants def defs",
  "stipulation stipulations stip",
  "opposition opposed opp",
  "motion motions mot mtn",
  "agreement agreements agmt",
  "contract contracts k",
  "client clients clt cl",
  "from frm fr",
  "interrogatory interrogatories rog rogs",
].map((words) => new Set(words.split(" ")));
/** Short, and no abbreviation. */
const PLAIN = new Set("no not by my me he she we us am pm if so up out dry try why".split(" "));
/** What work starts with, on a bill. A line's next piece of work begins at one of these after "and" or a comma. */
const WORK = /^(?:draft|dft$|revis|review|rev$|rvw$|prep$|prepar|tcw?$|telcon|mtg$|fil(?:e|ed|ing)$|serv(?:e|ed)$|sen[dt]|sign|attend|appear|argu|research|analy|met$|meet|call|telephon|e-?mail|corr(?:$|esp)|conf(?:$|er)|discuss|negotiat|updat|edit|finali|complet|execut|submit|respon|conduct|depos|examin|read|writ|wrote|organi|compil|exchang)/;

interface Word {
  word: string;
  /** Which piece of the line's work it's in, from 0. */
  piece: number;
  /** Where work may be named: at the start, or after "and", a comma or the end of what came before. */
  opens: boolean;
  /** Written with a full stop, as an abbreviation is. */
  short: boolean;
  end: number;
  /** It's what "same" stands for here: "file same". */
  meant?: true;
}

/** The words of a description that say something, each with the piece of work it belongs to. */
function wordsOf(text: string): Word[] {
  const plain = text.toLowerCase().replace(/[’‘]/g, "'").replace(/\bw\/o\b/g, "without").replace(/\be-mail/g, "email").replace(/\b(\p{L})\/(\p{L})\b(?!\/)/gu, "$1$2");
  const out: Word[] = [];
  let piece = 0;
  let begins = false;
  let opens = true;
  for (const m of plain.matchAll(/[\p{L}\p{N}]+(?:'\p{L}+)*|[;,&\n]|\.(?=\s)/gu)) {
    const said = m[0];
    // A full stop after a short word may be the abbreviation's own.
    const last = out.at(-1);
    if (said === "." && last && last.word.length <= 5 && m.index === last.end) begins = !last.opens;
    else if (/^[;.\n]$/.test(said)) {
      piece++;
      opens = true;
    } else if (/^[,&]$/.test(said) || said === "and" || said === "then") begins = opens = true;
    else {
      const word = said.replace(/'s$|'$/, "").replace(/'/g, "");
      if (begins && WORK.test(word)) piece++;
      begins = false;
      if (word === "same" || word === "it") out.push(...out.filter((w) => w.piece === piece - 1 && !WORK.test(w.word)).map((w) => ({ ...w, piece, meant: true as const })));
      if (GLUE.has(word) || /^\p{N}+$/u.test(word)) continue;
      const end = m.index + said.length;
      out.push({ word, piece, opens, short: plain[end] === ".", end });
      opens = false;
    }
  }
  return out;
}

const stem = (w: string) => {
  if (/ies$/.test(w) && w.length > 4) return `${w.slice(0, -3)}y`;
  const cut = w.replace(/(?:ations?|ments?|ions?|ings?|ed|es|s|e)$/, "");
  return cut.length >= 3 ? cut : w;
};
/** One slip of the keys in a long word: two letters the wrong way round, a letter doubled or not, or a vowel wrong or left out. */
function slip(a: string, b: string): boolean {
  if (Math.min(a.length, b.length) < 6 || a[0] !== b[0] || Math.abs(a.length - b.length) > 1) return false;
  const [long, short] = a.length >= b.length ? [a, b] : [b, a];
  let i = 0;
  while (i < short.length && long[i] === short[i]) i++;
  if (long.length === short.length) {
    if (long[i] === short[i + 1] && long[i + 1] === short[i]) return long.slice(i + 2) === short.slice(i + 2);
    return /[aeiou]/.test(long[i] ?? "") && /[aeiou]/.test(short[i] ?? "") && long.slice(i + 1) === short.slice(i + 1);
  }
  return long.slice(i + 1) === short.slice(i) && (/[aeiou]/.test(long[i]!) || long[i] === long[i - 1]);
}
/** Whether two words are one: another form of it, a word for the same thing, or a slip put right. */
function same(a: string, b: string): boolean {
  if (a === b || slip(a, b) || ALIKE.some((of) => of.has(a) && of.has(b))) return true;
  // "4a" is that exhibit, and no other.
  if (/\p{N}/u.test(a + b)) return false;
  const [x, y] = [stem(a), stem(b)].sort((p, q) => p.length - q.length) as [string, string];
  return x === y || (x.length >= 4 && y.startsWith(x) && y.length - x.length <= 4);
}
/** Whether `b` is the old word written out: "stip." or "mtg". A word with vowels in it is a word, unless it has its full stop. "Rev." is reviewed: revised is more. */
const writtenOut = (a: Word, b: string) =>
  a.word !== "rev" && a.word.length < b.length && a.word[0] === b[0] && ((a.short && a.word.length >= 3 && b.startsWith(a.word)) || (/^\p{L}[^aeiou\p{N}]{1,4}$/u.test(a.word) && !PLAIN.has(a.word) && [...a.word].reduce((at, c) => (at < 0 ? at : b.indexOf(c, at) + 1 || -1), 0) > 0));

/** Where the letters of an abbreviation start words that stand together: "MSJ", "motion for summary judgment". */
function lettersOf(letters: string, words: readonly string[]): [number, number] | null {
  if (!/^\p{L}{2,5}$/u.test(letters) || PLAIN.has(letters)) return null;
  // "RFPs"
  if (letters.length > 3 && letters.endsWith("s")) return lettersOf(letters.slice(0, -1), words);
  for (let from = 0; from < words.length; from++) {
    let at = from;
    let i = 0;
    for (; i < letters.length && at < words.length; at++) {
      if (words[at]![0] === letters[i]) i++;
      else if (!GLUE.has(words[at]!)) break;
    }
    if (i === letters.length) return [from, at];
  }
  return null;
}

/** Work that's only done when it's said to be: the new words may say so when the old ones ask for it or say it, as the person's own. */
const claimsMore = (to: string, from: string) =>
  DONE.some(([said, asked]) => {
    const own = [...from.matchAll(new RegExp(`\\b(?:${said}|${asked})\\b`, "gi"))].some((m) => {
      const before = from.slice(0, m.index).split(/[.;]\s/).at(-1)!;
      return GOES_ON.test(before) && !HANDED_ON.test(before) && !NOT_YET.test(before);
    });
    return !own && [...to.matchAll(new RegExp(`\\b${said}\\b`, "gi"))].some((m) => GOES_ON.test(to.slice(0, m.index)) || !new RegExp(`\\b${said}\\b`, "i").test(from));
  });

/** Whether `to` says the work `from` does, no more and no less. */
export function sameWork(to: string, from: string): boolean {
  if (notIn(to, from).length || notIn(from, to).length || namesNotIn(to, from).length || (MONEY.test(to) && !MONEY.test(from)) || claimsMore(to, from)) return false;
  const [now, was] = [wordsOf(to), wordsOf(from)];
  if (!now.length || !was.length) return false;
  // Written-out letters first: each stands for the words it became.
  const spelled = to.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  const byLetters = new Map<Word, Set<string>>();
  for (const w of was) {
    const at = now.some((n) => n.word === w.word) ? null : lettersOf(w.word, spelled);
    if (at) byLetters.set(w, new Set(spelled.slice(...at)));
  }
  const backs = (old: Word, word: string) => same(old.word, word) || writtenOut(old, word) || (byLetters.get(old)?.has(word) ?? false);
  // In the order of the line: each word is found in the piece of work the last one was in, or a later one.
  // Work that's named in the new words is named in the old, and not what the work was on: "Review draft lease" drafts nothing.
  const named = new Set(was.filter((w) => w.opens && WORK.test(w.word)).map((w) => w.piece));
  let piece = 0;
  for (const { word, opens } of now) {
    const its = was.filter((w) => backs(w, word) && !(opens && WORK.test(word) && !w.opens && named.has(w.piece))).map((w) => w.piece);
    const next = its.filter((p) => p >= piece);
    if (!next.length) return false;
    piece = Math.min(...next);
  }
  return was.every((w) => w.meant || FILLER.has(w.word) || now.some(({ word }) => backs(w, word)));
}

/** A line's words without the ones copied from it, which have to be there as they stand; null when they aren't. */
export function without(text: string, copied: string): { quote: string; rest: string } | null {
  const plain = (s: string) => s.replace(/[’‘]/g, "'").replace(/[“”]/g, '"').toLowerCase();
  const wanted = flat(copied);
  const at = wanted.length < 3 ? -1 : plain(text).indexOf(plain(wanted));
  if (at < 0) return null;
  // Whole words of it: a letter of the line's right against one of theirs is the same word going on.
  const letter = (c: string | undefined) => c !== undefined && /[\p{L}\p{N}]/u.test(c);
  if ((letter(text[at - 1]) && letter(text[at])) || (letter(text[at + wanted.length]) && letter(text[at + wanted.length - 1]))) return null;
  return { quote: text.slice(at, at + wanted.length), rest: flat(`${text.slice(0, at)} ${text.slice(at + wanted.length)}`) };
}
