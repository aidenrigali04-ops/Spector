import { fold } from "@spector/core";

/*
 * The words the rules read: a sentence cut into words with their places, and the lists that tell a name from an
 * ordinary word. Nothing here is a guess about a person; it only says when a word alone isn't enough to go on.
 */

export interface Word {
  from: number;
  to: number;
  /** Lower case and without accents, a trailing full stop or "'s" left off. */
  fold: string;
  typed: string;
  /** An @ stands right before it: the person meant a name. */
  at: boolean;
}

/** Inside a word: letters, digits, and what names and numbers use between them. */
const WORD = /[\p{L}\p{N}][\p{L}\p{N}\p{M}'’&.-]*/gu;
const FILE_END = /\.(?:pdf|docx?|txt|rtf|pages|odt)$/i;

export function wordsOf(text: string): Word[] {
  const out: Word[] = [];
  for (const m of text.matchAll(WORD)) {
    const from = m.index;
    let typed = m[0].replace(/[.'’&-]+$/, "");
    const file = FILE_END.exec(typed);
    // "Dana's" is Dana; "O'Brien" and "Pérez-Lopez" stay whole.
    typed = typed.replace(/['’]s$/i, "");
    const to = from + typed.length;
    // An email address is one thing: its parts are never names.
    if (text[from + m[0].length] === "@" || (text[from - 1] === "@" && /[\p{L}\p{N}._%+-]/u.test(text[from - 2] ?? ""))) continue;
    out.push({ from, to, typed, fold: fold(file ? typed.slice(0, -file[0].length) : typed).replace(/’/g, "'"), at: text[from - 1] === "@" });
  }
  return out;
}

/** Two words read as one name: a space between them, or what a title, an initial or a company's name puts there. */
export function joined(text: string, a: Word, b: Word): boolean {
  const gap = text.slice(a.to, b.from).replace(/\u00a0/g, " ");
  if (gap === " " || gap === "  ") return true;
  if (/^\.? ?[&:/–—-] ?$/.test(gap)) return true;
  if (gap === "." || gap === ". ") return a.fold.length === 1 || TITLES.has(a.fold) || LEGAL_FORMS.has(a.fold);
  return gap === ", " && LEGAL_FORMS.has(b.fold);
}

/** What a company's name ends with, said or not. */
export const LEGAL_FORMS = new Set("inc incorporated llc llp lllp ltd limited lp co corp corporation company pc pllc plc pa gmbh sa nv bv na ag esq jr sr ii iii iv md phd".split(" "));
export const TITLES = new Set("mr mrs ms mx dr miss judge justice hon professor prof attorney".split(" "));

export const MONTHS = "january february march april may june july august september october november december".split(" ");
export const WEEKDAYS = "sunday monday tuesday wednesday thursday friday saturday".split(" ");

/** First and last names that are also ordinary words. Alone, one needs its capital, and never starts a sentence. */
const ALSO_WORDS = new Set(
  (
    "will mark bill grant rose art chase drew frank gene grace hope jack joy faith pat ray rich rob sue penny dawn summer autumn christian dean " +
    "earl guy josh lance miles nick page ward wade case law price young long short king day field fields stone wood woods rivers banks brown green black white gray grey best small strong love moon " +
    "rice bell cook baker carter judge bishop major marshall justice court church trust sterling cash bond bonds chance angel ace iris ivy lily ruby pearl amber crystal cherry ginger olive basil " +
    "sage heather holly daisy violet robin wren jay finn buck bud chip cliff clay colt dale duke ford gale glen glenn harry heath hunter jimmy ken lane lee leaf max mason miller " +
    "nash neil norm paige parker pierce porter power prince quinn reed read ridge rock rocky roman rush sandy sawyer skip sky smith sonny spencer star stark story taylor teller tiller toby tony " +
    "trace trip troy tucker tyler vale vance victor walker wall warren waters weaver webb wells west north south east winter wolf worth wright york bush burns hall hill hills hood house knight lamb " +
    "mills moody moss noble nunn oats park parks peck pike pond pope potter pound powers rush savage seal sharp shields silver snow speed steel stern street summers swift tanner temple thorn " +
    "vest wagner watts weeks welch wise witness party client partner counsel attorney matter invoice"
  ).split(" "),
);
/** Names that are also places: a capital proves nothing ("under Virginia law"). */
const ALSO_PLACES = new Set(
  (
    "virginia georgia carolina dakota montana indiana florida texas nevada arizona alabama delaware washington jersey maryland tennessee kentucky austin dallas houston phoenix charlotte madison jackson lincoln " +
    "savannah brooklyn paris london sydney florence vienna victoria chelsea devon kent lancaster hamilton columbia cleveland denver boston orlando raleigh trenton princeton israel jordan china india chad kenya america holland"
  ).split(" "),
);
export const isAlsoAWord = (w: string) => ALSO_WORDS.has(w) || OPENERS.has(w) || MONTHS.includes(w) || WEEKDAYS.includes(w);
export const isAlsoAPlace = (w: string) => ALSO_PLACES.has(w);

/** Right after one of these comes who it's for, or who it's about. */
export const TAKES_A_NAME = new Set("to with ask tell email e-mail call text message remind meet cc bcc invite copy bill invoice charge book and".split(" "));
/** Words a sentence starts with: the capital is the sentence's, not a first name's. */
export const OPENERS = new Set(
  (
    "ask tell email e-mail call text message remind meet cc invite send reply forward share post update bill invoice charge book schedule reschedule move draft write prepare create make review read compare check run research find " +
    "show get give summarize summarise debrief recap follow let have has is are was were do does did can could should would will when what where who why how which please hi hey hello dear for with from about to and but or if after before " +
    "the a an my our your his her their its this that these those each every any some no all both also then so as in on at by i we you he she it they"
  ).split(" "),
);
/** What comes after someone's name, and not after an ordinary word that describes the next one: "bellhaven owes", not "commercial lease". */
export const FOLLOWS_A_NAME = new Set([
  ...OPENERS,
  ...WEEKDAYS,
  ...MONTHS,
  ...(
    "owe owes owed want wants wanted pay pays paid need needs needed sign signs signed sends sent say says said calls called agree agrees agreed asks asked files filed sue sues sued gets got responds responded breached claims claimed refuses refused " +
    "still now today tonight tomorrow yesterday again yet too might must being been not never just already really since until because while than there here instead please thanks asap"
  ).split(" "),
]);

const CAPITAL = /^\p{Lu}/u;
/** Written with a capital, as a name is: "Whitlock", not "NDA". */
export const isCapitalized = (typed: string) => CAPITAL.test(typed);
export const isAcronym = (typed: string) => typed.length > 1 && typed === typed.toUpperCase() && /\p{L}/u.test(typed);

/** The word at `i` starts a sentence: nothing before it on its line, or a full stop, a colon or a question. */
export function startsSentence(text: string, words: readonly Word[], i: number): boolean {
  const before = text.slice(0, words[i]!.from).trimEnd();
  if (/\n[ \u00a0]*$/.test(text.slice(0, words[i]!.from)) || before === "") return true;
  const last = before.at(-1)!;
  if (/[!?:;"“(•\n]/.test(last)) return true;
  // "Mr. Reyes" and "Bellhaven Inc. Friday" don't start sentences after their dots.
  if (last !== ".") return false;
  const prev = words[i - 1];
  return !(prev && (TITLES.has(prev.fold) || LEGAL_FORMS.has(prev.fold) || prev.fold.length === 1));
}
