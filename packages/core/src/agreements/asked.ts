import { clausesOf, isFiller, wordPlaces, type Span } from "./plan";

/*
 * What a stretch of the lawyer's request may be taken for, when it isn't something to write: the kind of agreement and
 * whose it is, who signs, or a thing to leave out. The model says which it is, and code keeps no more of it than that:
 * the rest is looked at as any other words are, so nothing asked for is taken for something it isn't.
 */

const DIGIT = /\d/;
const singular = (w: string) => (w.length > 3 ? w.replace(/s$/, "") : w);
const wordsOf = (texts: readonly string[]) => new Set(texts.flatMap((t) => wordPlaces(t).map((w) => singular(w.word))));
/** The stretches of the request that are in a span, each one thing said. */
const within = (request: string, span: Span): Span[] =>
  clausesOf(request).flatMap((c) => {
    const [from, to] = [Math.max(c.from, span.from), Math.min(c.to, span.to)];
    return from < to && request.slice(from, to).trim() ? [{ from, to }] : [];
  });

/* ───────────────────────────── the kind of agreement, and whose it is ───────────────────────────── */

/** Other names for an agreement, that set no term of it. "Flat fee" and "mutual" do. */
const KINDS = new Set("nda nondisclosure non disclosure confidentiality engagement representation legal".split(" "));

/**
 * Of words said to name the kind of agreement and whose it is, the places that do. `called` is what the template or the
 * agreement is called, and `known` whose it is. Any other word in them asks for something: "governed by Oregon law".
 */
export function kindPlaces(request: string, span: Span, called: readonly string[], known: readonly string[]): Span[] {
  const kind = wordsOf(called);
  const whose = wordsOf(known);
  return within(request, span).flatMap((clause, i): Span[] => {
    const words = wordPlaces(request.slice(clause.from, clause.to));
    // One word of a matter's name, as "indemnity", isn't the matter.
    const names = words.filter((w) => whose.has(singular(w.word)));
    const asks = words.filter((w) => {
      if (isFiller(w.word)) return false;
      if (DIGIT.test(w.word)) return true;
      const word = singular(w.word);
      return !(kind.has(word) || (i === 0 && (KINDS.has(word) || (whose.has(word) && (w.capital || names.length > 1)))));
    });
    if (!asks.length) return [clause];
    // Past the first thing said, words are for something else: "with a flat fee of $2,500".
    if (i > 0) return [];
    return [
      { from: clause.from, to: clause.from + asks[0]!.from },
      { from: clause.from + asks.at(-1)!.to, to: clause.to },
    ].filter((s) => s.from < s.to);
  });
}

/* ───────────────────────────── who signs ───────────────────────────── */

const SIGNS = /(?<![\p{L}\p{N}])(?:(?:counter|co-?|e-?)?sign(?:s|ed|ing(?!\s+bonus)|ers?|ator(?:y|ies)|atures?)?|initial(?:s|ed|l?ing)?|dated|witness(?:es|ed)?|notari[sz]e[sd]?|notary|execut(?:es?|ed|ing))(?![\p{L}\p{N}])/iu;
const PEOPLE = new Set("wife husband spouse partner partners parent parents mother father son daughter brother sister guardian trustee trustees owner owners ceo cfo president director directors manager member members people person".split(" "));
/** A figure sets a term, whatever else is said beside it: "both sign within 5 days". */
const FIGURE = /\d|(?<!\p{L})(?:one|two|three|four|five|six|seven|eight|nine|ten|twelve|fifteen|twenty|thirty|forty|fifty|sixty|ninety|hundred)[-\s]+(?:(?:business|calendar)\s+)?(?:hours?|days?|weeks?|months?|years?|percent|dollars?)(?!\p{L})/iu;

/** Only names people: "Priya Shah", "his wife". */
const onlyPeople = (said: string): boolean =>
  wordPlaces(said).every((w, i, all) => isFiller(w.word) || PEOPLE.has(w.word) || (w.capital && (i > 0 || all[1]?.capital === true)));

/**
 * Of words said to be about who signs: `shown`, the stretches that are, and `placed`, those of them that say nothing else.
 * What's in neither is something to put in the agreement.
 */
export function signingPlaces(request: string, span: Span): { shown: Span[]; placed: Span[] } {
  const said = within(request, span).map((clause) => {
    const words = request.slice(clause.from, clause.to);
    return { ...clause, signs: SIGNS.test(words), people: onlyPeople(words), figure: FIGURE.test(words) };
  });
  const shown: Span[] = [];
  const placed: Span[] = [];
  let run: typeof said = [];
  const close = () => {
    // "Both he and his wife sign it" is one thing: the people beside a clause that says they sign are who it's of.
    if (run.some((c) => c.signs)) {
      shown.push({ from: run[0]!.from, to: run.at(-1)!.to });
      placed.push(...run.filter((c) => !c.figure).map(({ from, to }) => ({ from, to })));
    }
    run = [];
  };
  for (const clause of said) {
    if (clause.signs || (clause.people && !clause.figure)) run.push(clause);
    else close();
  }
  close();
  return { shown, placed };
}

/* ───────────────────────────── what they want left out ───────────────────────────── */

const NOT = "no|not|none|never|without|except|excluding|omit|skip|remove|drop|delete|leave|don['’]?t|doesn['’]?t|isn['’]?t";
const NOT_WANTED = new RegExp(`(?<![\\p{L}\\p{N}])(?:${NOT})(?![\\p{L}\\p{N}])`, "iu");
/** A limit on what they do want: "no later than 15 days", "not to exceed $5,000". */
const LIMIT = /(?<![\p{L}\p{N}])(?:no|not)\s+(?:(?:to\s+)?(?:be\s+)?(?:later|earlier|sooner|more|less|fewer|greater|longer|higher|lower)(?:\s+than)?|to\s+exceed|exceeding|over|under|above|below)(?![\p{L}\p{N}])/giu;
/** Words that don't tell one thing from another: "a mandatory arbitration clause" is arbitration. */
const LOOSE = new Set("out any all anything something kind sort type clause clauses provision provisions section sections language term terms wording requirement requirements binding mandatory compulsory automatic automatically additional extra separate formal".split(" "));
const PHRASES = /(?<![\p{L}\p{N}])(?:of|in|on|at|by|to|for|from|under|over|during|if|when|unless|until|within|after|before|about|that|which|who)(?![\p{L}\p{N}])/iu;

const telling = (text: string) => wordPlaces(text).filter((w) => !isFiller(w.word) && !LOOSE.has(w.word) && !new RegExp(`^(?:${NOT})$`, "iu").test(w.word));
/** What the words name: the first phrase that names anything. */
const thingIn = (text: string): string[] => {
  for (const phrase of text.split(PHRASES)) {
    const words = telling(phrase).filter((w) => !DIGIT.test(w.word));
    if (words.length) return words.map((w) => w.word);
  }
  return [];
};

/** The things that words want left out, each by the words that name it. `only`: they say nothing else. */
export function leftOut(said: string): { things: string[][]; only: boolean } {
  const things: string[][] = [];
  let only = true;
  let listing = false;
  for (const { from, to } of clausesOf(said)) {
    const clause = said.slice(from, to).replace(LIMIT, " ");
    const not = NOT_WANTED.exec(clause);
    const opens = not !== null && !telling(clause.slice(0, not.index)).length;
    const named = (opens ? clause.slice(not.index + not[0].length) : clause).split(/(?<!\p{L})n?or(?!\p{L})/iu);
    // "No arbitration, mediation or class waivers": what follows is on the same list while it's as short as a name.
    const listed: boolean = !opens && not === null && listing && !DIGIT.test(clause) && named.every((n) => telling(n).length <= 2);
    if (opens || listed) things.push(...named.map(thingIn).filter((t) => t.length));
    else if (telling(clause).length) only = false;
    listing = opens || listed;
  }
  return { things, only: only && things.length > 0 };
}

/** Whether two words are forms of one: "arbitration" and "arbitrator", "fees" and "fee". */
function sameWord(a: string, b: string): boolean {
  const [x, y] = [singular(a), singular(b)];
  if (x === y) return true;
  const n = Math.max(5, Math.ceil(Math.min(x.length, y.length) * 0.7));
  return x.length >= n && y.length >= n && x.slice(0, n) === y.slice(0, n);
}
const DENIED = new RegExp(`^(?:${NOT}|neither|nor|cannot|waives?|waived)$`, "iu");
/** How many words may come between a "no" and what it's of: "not subject to arbitration". */
const NEAR = 3;

/** What a section says of a thing: that there is one ("has"), that there's none ("denies"), or nothing. */
export function saysOf({ title, text }: { title: string; text: string }, thing: readonly string[]): "has" | "denies" | null {
  // "Costs", over "The client pays filing fees and travel", says travel costs: a title's words are in each sentence under it.
  const heading = wordPlaces(title);
  const of = (part: string, under: typeof heading) => {
    let says: "has" | "denies" | null = null;
    for (const sentence of part.split(/(?<=[.;!?])\s+|\n+/)) {
      const words = wordPlaces(sentence);
      const at = thing.map((t) => words.findIndex((w) => sameWord(w.word, t)));
      const here = at.filter((i) => i >= 0);
      if (!here.length || thing.some((t, n) => at[n]! < 0 && !under.some((w) => sameWord(w.word, t)))) continue;
      const first = Math.min(...here);
      if (!words.slice(Math.max(0, first - NEAR), first).some((w) => DENIED.test(w.word))) return "has";
      says = "denies";
    }
    return says;
  };
  // A title names what it's about, whichever way the section goes.
  return of(text, heading) ?? of(title, []);
}
