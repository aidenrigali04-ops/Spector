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
/** Different words for one thing, the forms of a verb that don't look alike, and what an abbreviation stands for: that, and nothing else. */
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
  "prepare prepares prepared preparing preparation prep",
  "correspondence corresponded corr corresp",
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
  "interrogatory interrogatories interrog interrogs rog rogs",
  "memorandum memoranda memo memos",
  "information info",
  "receive receives received receiving receipt recd recvd",
  "requirement requirements reqs",
  "request requests requested requesting req reqs",
  "chronology chronologies chron chrons",
  "witness witnesses wit wits",
  "arbitration arb",
  "schedule schedules scheduled scheduling sched",
  "attend attends attended attending attendance",
  "appear appears appeared appearing appearance",
].map((words) => new Set(words.split(" ")));
/** Short, and no abbreviation of the work: "Dr. Lee" is no director. */
const PLAIN = new Set("no not by my me he she we us am pm if so up out dry try why dr mr mrs ms st".split(" "));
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
  /** A month or a weekday, or a number beside one: "June 5", "6/5". */
  day?: "named" | "number";
  /** It's what "same" stands for here: "file same". */
  meant?: true;
}

/** The words of a description that say something, each with the piece of work it belongs to. */
function wordsOf(text: string): Word[] {
  // "K. Lee" is a person, and "SEC" is no section.
  const initials = text.replace(/\bK\b\.?(?=\s+\p{Lu})/gu, "K0").replace(/\bsec\b\.?(?!\s*\d)/gi, "sec0");
  const plain = initials.toLowerCase().replace(/[’‘]/g, "'").replace(/\bw\/o\b/g, "without").replace(/\be-mail/g, "email").replace(/\b(\p{L})\/(\p{L})\b(?!\/)/gu, "$1$2");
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
      if (GLUE.has(word)) continue;
      const end = m.index + said.length;
      const figure = /^\p{N}+$/u.test(word);
      const day = DAY_NAME.test(word) || (figure && plain[end] === "/" && /\d/.test(plain[end + 1] ?? "")) ? "named" : undefined;
      out.push({ word, piece, opens, short: plain[end] === ".", end, ...(day ? { day } : {}) });
      // "June 5: call with client" opens with the call.
      if (!figure) opens = false;
    }
  }
  // The day of a month, and then its year. "May" is a month beside a number.
  out.forEach((w, i) => {
    const beside = [out[i - 1], out[i + 1]];
    if (w.word === "may" && beside.some((b) => /^\d/.test(b?.word ?? ""))) w.day = "named";
    if (/^\d/.test(w.word) && !w.day && (beside.some((b) => b?.day === "named" || b?.word === "may") || (/^\d{4}$/.test(w.word) && out[i - 1]?.day))) w.day = "number";
  });
  return out;
}
const DAY_NAME = /^(?:jan(?:uary)?|feb(?:ruary)?|march|april|june|july|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?|(?:mon|tues|wednes|thurs|fri|satur|sun)day)$/;

/** Verbs whose noun ends in "ment" or "al". "State" and "statement" are two things, and so are "judge" and "judgment". */
const NOUNS = /^(?:agree|settle|amend|pay|assign|adjourn|argu|postpone|endorse|enforce|reimburse)(?=ments?$)|^(?:approv|propos|dismiss|withdraw|renew|remov)(?=als?$)/;
/**
 * What a word is a form of, as its endings allow: "revised" and "revision" are both of "revis". An ending that makes
 * another thing of it isn't one: an employer, an employee and employment are three.
 */
function basesOf(w: string): Set<string> {
  const out = new Set([w]);
  const add = (base: string, least = 3) => base.length >= least && out.add(base);
  const cut = (ending: RegExp, least?: number) => ending.test(w) && add(w.replace(ending, ""), least);
  if (/ie[sd]$/.test(w) && w.length > 4) add(`${w.slice(0, -3)}y`);
  cut(/s$/);
  cut(/(?:ed|es|ings?)$/);
  cut(/(?<=e)d$/);
  // "Employee" is no form of "employed".
  cut(/(?<!e)e$/);
  cut(/(?:it|at)?ions?$/, 5);
  cut(/ions?$/, 5);
  // "Submitted", "referring".
  const twice = /^(.{3,}([bdglmnprt]))\2(?:ed|ing)$/.exec(w);
  if (twice) add(twice[1]!, 4);
  const verb = NOUNS.exec(w)?.[0];
  if (verb) {
    add(verb);
    if (verb.endsWith("e")) add(verb.slice(0, -1));
  }
  return out;
}
const meet = (a: ReadonlySet<string>, b: ReadonlySet<string>) => [...a].some((w) => b.has(w));

/** Words that bills use, spelled right, with the ones they're mistaken for. A slip is put right only from a word that isn't here to one that is. */
const SPELLED = new Set(
  "accommodate accommodation account acquisition adapt adjournment admission adopt affidavit affirmation agreement amendment analysis analyze analyse appeal appearance appellant appellate appellee appraisal arbitration arbitrator argument assessment assignment attachment attend attention attorney beneficiary briefing buyer calendar casual causal certificate certification chronology claimant client closing comment commercial commission committee compile complaint complete compliance compliant comply concerning conference confidentiality construction contract contractor copyright corporate correspondence counsel counterclaim custody damages declaration defendant defense demand deposit deposition depose director disclosure discovery discreet discrete discuss discussion dismiss dismissal disposition divorce document drafting easement employee employer employment engagement enforcement escrow estate evaluate eviction evidence examination examine exchange execute execution exhibit expert extension filing filling finalize financial finding foreclosure guarantee guardian hearing indemnification indemnity information inspection instruction insurance insured insurer interrogatory interview investigate investigation invoice judgment landlord lesser lessee lessor letter liability license licensee licensor litigation marital martial mediation mediator meeting memorandum mortgage motion necessary negotiate negotiation notice objection operating opinion opposing opposition ordinance ordnance organize outline partnership patent patient payment personal personnel petition petitioner plaintiff pleading precede preceding preparation prepare principal principle privilege probate proceed proceeding production property proposal propose proposition provision purchase question receipt receive recommend recommendation referral refereed referred regarding reimbursement reinstate release renewal report request research respondent response revise revision review schedule section seller separate service settlement shareholder state statement stationary stationery statue statute stipulation strategy subpoena summary supplemental telephone tenant termination testimony timeline trademark trails transaction transcript transfer trials trustee update valuation verification warrant warranty withdrawal witness".split(" ").flatMap((w) => [...basesOf(w)]),
);
const spelled = (bases: ReadonlySet<string>) => meet(bases, SPELLED);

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
/** Whether two words are one: `b` is another form of `a`, a word for the same thing, or a slip in it put right. */
function same(a: string, b: string): boolean {
  // "Finalise" and "finalize".
  const z = (w: string) => w.replace(/(?<=[lnr])is(?=(?:e[ds]?|ing)$)/, "iz");
  if (a === b || ALIKE.some((of) => of.has(a) && of.has(b))) return true;
  // "4a" is that exhibit, and no other.
  if (/\p{N}/u.test(a + b)) return false;
  const [was, now] = [basesOf(z(a)), basesOf(z(b))];
  return meet(was, now) || (!spelled(was) && spelled(now) && [...was].some((x) => [...now].some((y) => slip(x, y))));
}
/** Whether `b` is the old word written out: "exhs." or "dft". A word with vowels in it is a word, unless it has its full stop. One that's known stands for what it's known to. */
const writtenOut = (a: Word, b: string) =>
  !ALIKE.some((of) => of.has(a.word)) && a.word.length < b.length && a.word[0] === b[0] && ((a.short && a.word.length >= 3 && b.startsWith(a.word)) || (/^\p{L}[^aeiou\p{N}]{1,4}$/u.test(a.word) && !PLAIN.has(a.word) && [...a.word].reduce((at, c) => (at < 0 ? at : b.indexOf(c, at) + 1 || -1), 0) > 0));

/** Where the letters of an abbreviation start words that stand together: "MSJ", "motion for summary judgment". */
function lettersOf(letters: string, words: readonly string[]): [number, number] | null {
  if (!/^\p{L}{2,5}$/u.test(letters) || PLAIN.has(letters)) return null;
  for (let from = 0; from < words.length; from++) {
    let at = from;
    let i = 0;
    for (; i < letters.length && at < words.length; at++) {
      if (words[at]![0] === letters[i]) i++;
      else if (!GLUE.has(words[at]!)) break;
    }
    if (i === letters.length) return [from, at];
  }
  // "RFPs", "TCs"
  return letters.length > 2 && letters.endsWith("s") ? lettersOf(letters.slice(0, -1), words) : null;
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
  const letters = to.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  const byLetters = new Map<Word, Set<string>>();
  for (const w of was) {
    const at = now.some((n) => n.word === w.word) ? null : lettersOf(w.word, letters);
    if (at) byLetters.set(w, new Set(letters.slice(...at)));
  }
  const backs = (old: Word, word: string) => same(old.word, word) || writtenOut(old, word) || (byLetters.get(old)?.has(word) ?? false);
  // Work that's named in the new words is named in the old, and not what the work was on: "Review draft lease" drafts nothing.
  const named = new Set(was.filter((w) => w.opens && WORK.test(w.word)).map((w) => w.piece));
  // In the order of the line, each from a word of its own: "a letter from Smith to Hale" isn't one from Hale to Smith. The
  // verb that opens a piece of work may come first ("Lease review", "Reviewed lease"), and so may the line's only date.
  const oneDate = was.filter((w) => w.day === "named" && !w.meant).length < 2;
  let piece = 0;
  let last = -1;
  let first = false;
  for (const { word, opens, day } of now) {
    // A figure written another way ("5" for "05") was found above, and stands in no order.
    const figure = /^\p{N}+$/u.test(word);
    if (figure && !was.some((w) => w.word === word)) continue;
    // "Telephone call", "conference call": the second word is the same work.
    first = (!figure && opens && (WORK.test(word) || /ed$/.test(word))) || (first && /^(?:call|conference)$/.test(word));
    const free = first || (day !== undefined && oneDate);
    const at = was.findIndex(
      (w, i) => w.piece >= piece && backs(w, word) && !(opens && WORK.test(word) && !w.opens && named.has(w.piece)) && (free || i > last || (i === last && byLetters.get(w)?.has(word) === true)),
    );
    if (at < 0) return false;
    piece = was[at]!.piece;
    if (!free) last = at;
  }
  return was.every((w) => w.meant || /^\p{N}+$/u.test(w.word) || FILLER.has(w.word) || now.some(({ word }) => backs(w, word)));
}

/**
 * A line's words without the ones copied from it, which have to be there as they stand; null when they aren't. When what's
 * left of their piece of the line names no work ("our case" of "our case is weak"), the whole piece goes.
 */
export function without(text: string, copied: string): { quote: string; rest: string } | null {
  const plain = (s: string) => s.replace(/[’‘]/g, "'").replace(/[“”]/g, '"').toLowerCase();
  const wanted = flat(copied);
  const at = wanted.length < 3 ? -1 : plain(text).indexOf(plain(wanted));
  if (at < 0) return null;
  // Whole words of it: a letter of the line's right against one of theirs is the same word going on.
  const letter = (c: string | undefined) => c !== undefined && /[\p{L}\p{N}]/u.test(c);
  if ((letter(text[at - 1]) && letter(text[at])) || (letter(text[at + wanted.length]) && letter(text[at + wanted.length - 1]))) return null;
  let [from, to] = [at, at + wanted.length];
  const starts = Math.max(text.lastIndexOf(";", from - 1), text.lastIndexOf("\n", from - 1)) + 1;
  const ends = to + (/[;\n]/.exec(text.slice(to))?.index ?? text.length - to);
  const kept = plain(`${text.slice(starts, from)} ${text.slice(to, ends)}`).match(/[\p{L}\p{N}]+/gu) ?? [];
  if ((starts > 0 || ends < text.length) && kept.length && !kept.some((w) => WORK.test(w))) [from, to] = [starts, ends];
  return { quote: text.slice(from, to).trim(), rest: flat(`${text.slice(0, from)} ${text.slice(to)}`) };
}
