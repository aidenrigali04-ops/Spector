import { OBJ, type SmartChip } from "./chips";
import { isAcronym, isAlsoAPlace, isCapitalized, MONTHS, OPENERS, WEEKDAYS } from "./words";

/*
 * What a sentence wants looked up for conflicts. The search answers "nothing found", which a lawyer may act on, so it
 * is only ever given everything that was named: "John Smith and Marcus Hale" is both of them, and a sentence that names
 * nobody asks for a name. A conflict of laws, or between two clauses, is a question like any other.
 */

/** One sentence as it was typed, a chip as `OBJ`, and its chips in order. */
export interface Phrase {
  raw: string;
  chips: readonly SmartChip[];
}

/** Whose name is looked up: a person, a client, or the matter it's for. */
const NAMED = ["person", "client", "matter"];
/** With "of laws" or "waiver" after it, it is another thing. */
const CONFLICTS = "conflicts?(?! of laws?\\b| (?:waivers?|provisions?|clauses?|resolution|preemption)\\b)(?: of interest)?";
const LIKELY = "(?:(?:any|a|an|possible|potential|existing) )*";
/** The search asked for by its name: it is wanted whatever comes next. */
const SEARCH = "conflicts?[ -](?:check|checks|search|screening)";
const ON = "(?:with|on|for|against|involving|regarding|about|between)";

/** What asks for it: "run a", "check whether we have any", "make sure there's no". */
const ASKING =
  "(?:(?:i|we) )?(?:run|do|start|perform|make|check|double-check|search|look|see|screen|scan|clear|confirm|verify|need|want|get)(?: (?:a|an|the|our|new|quick|full|for|up|if|whether|that|sure|there|there's|is|isn't|are|aren't|we|we're|have|has|do|don't|not|no|any|in|possible|potential))* |any ";
/** "Run a conflict check on…", "Check for conflicts with…", "Conflict check: …". */
const ASKED = new RegExp(`^(?:${ASKING})?(${SEARCH}|${CONFLICTS})(?![\\w-])(.*)$`, "i");
/** "Check Jordan Pike for conflicts". */
const CHECKED = new RegExp(`^(?:run|check|search|screen|clear|scan|look up)\\s+(.+?)\\s+(?:for|through|against)\\s+${LIKELY}${CONFLICTS}\\b(.*)$`, "i");
/** "Do we have a conflict with Acme?", "Is there any conflict with…?" */
const WONDERED = new RegExp(`^(?:(?:do|would|could|will|might) we (?:have|be in)|(?:is|are) there) ${LIKELY}conflicts?(?: of interest)?\\s+${ON}\\s+(.+)$`, "i");
/** "Is Acme a conflict for us?" */
const JUDGED = /^(?:is|are)\s+(.+?)\s+(?:(?:a|an|possible|potential)\s+)*conflicts?(?: of interest| for us| with us| for the firm)*[\s?]*$/i;

/** What laws, papers and other things are called: "a conflict with Rule 26" names no one. */
const A_THING =
  /^(?:sections?|sec|rules?|articles?|art|clauses?|paragraphs?|exhibits?|schedules?|titles?|parts?|counts?|chapters?|amendments?|acts?|codes?|terms?|state|federal|local|law|laws|court|constitution|prior|previous|earlier|existing|current|applicable|other|others|each|both|two|three|testimony|evidence|statements?|dates?|times?|matters?|cases?|intakes?)$/i;
/** What their names end with: "California law", "the Fair Housing Act", "Judge Brown's order". */
const LAWS =
  /\b(?:laws?|statutes?|rules?|codes?|acts?|regulations?|constitution|precedents?|rulings?|orders?|decisions?|holdings?|clauses?|provisions?|terms|agreements?|contracts?|leases?|addendum|testimony|polic(?:y|ies)|Act|Code|Constitution|Rules|Amendment)$/;
/** Words that carry the sentence on and begin no name: "with opposing counsel over the schedule", "conflict check came back clear". */
const GOES_ON =
  /^(?:over|under|regarding|re|during|between|because|since|until|while|among|within|against|who|that|which|whose|came|comes|come|shows?|showed|found|finds?|done|complete|completed|passed|cleared|results?|first|now|today|tomorrow|then|again|polic(?:y|ies)|procedures?|software|system|process|form|template|requirements?|letter|memo|list|log|them|him|me|us|someone|somebody|anyone|anybody|everyone|everybody)$/i;

/** Who someone is, said in front of their name: "the seller, Pier 4 Holdings". */
const ROLES =
  "clients?|part(?:y|ies)|persons?|people|compan(?:y|ies)|firms?|(?:co-?)?(?:plaintiffs?|defendants?)|petitioners?|respondents?|claimants?|debtors?|creditors?|sellers?|buyers?|purchasers?|tenants?|landlords?|owners?|borrowers?|lenders?|vendors?|contractors?|employers?|employees?|insurers?|guarantors?|trustees?|beneficiar(?:y|ies)|witness(?:es)?|spouses?|husbands?|wife|wives|partners?|opposing|adverse|counsel|attorneys?|lawyers?";
/** Said in front of a name, and no part of it: "our new client John Smith". */
const BEFORE = new RegExp(`^(?:(?:the|our|my|their|his|her|its|a|an|new|another|potential|prospective|possible|proposed|named|called|names?|${ROLES})(?:[\\s,:]+|$))+`);
const A_ROLE = new RegExp(`\\b(?:${ROLES})\\b`);
const ARTICLE = /^(?:the|our|my|a|an)\s/i;
/** Said after one: "John Smith before Friday, please". */
const AFTER = new RegExp(`(?:[\\s,]+(?:before|by|on|this|next|until) (?:${[...WEEKDAYS, ...MONTHS].join("|")})\\b.*|(?:[\\s,]+(?:please|thanks|thank you|today|tonight|tomorrow|now|first|asap|again|too|before|by|on|at|this|and|or|for|with|as|in))+)$`, "i");

/**
 * Whether the words begin with a name: a chip, or a capital that isn't a month's, a place's or a law's. `wanted` says
 * how much the sentence asks for one. A question needs the capital; "check for conflicts with acme" doesn't; and after
 * "conflict check on" it is a name unless it is plainly a thing.
 */
function startsWithAName(words: string, chips: readonly SmartChip[], wanted: "question" | "check" | "search"): boolean {
  const said = words.trim().replace(/[\s.,;:?!]+$/, "");
  const bare = said.replace(BEFORE, "");
  if (bare.startsWith(OBJ)) return NAMED.includes(chips[0]?.kind ?? "");
  if (LAWS.test(said) && (wanted !== "search" || ARTICLE.test(said))) return false;
  const word = /^@?([\p{L}\p{N}][\p{L}\p{N}'’&.-]*)/u.exec(bare)?.[1]?.replace(/[.'’-]+$/, "");
  if (!word) return false;
  const low = word.toLowerCase();
  if (A_THING.test(word) || MONTHS.includes(low) || WEEKDAYS.includes(low)) return false;
  // "with the FAA" is a statute; "with IBM" is a company.
  if (isCapitalized(word)) return !(isAlsoAPlace(low) && !/^\S+ \p{Lu}/u.test(bare)) && !(isAcronym(word) && /^the\s/i.test(said));
  if (wanted === "question" || OPENERS.has(low) || GOES_ON.test(low)) return false;
  // "with the schedule" is a thing; "with the seller acme corp" is somebody.
  return wanted === "search" || !ARTICLE.test(said) || A_ROLE.test(said.slice(0, said.length - bare.length));
}

/** The name as it's looked up: chips say their labels, and a day, a file or a tool is no part of it. */
function nameOf(words: string, chips: readonly SmartChip[]): string {
  let next = 0;
  // "Coastline Freight for [Bellhaven]": who it's for is the client, and theirs is the name asked about.
  const forClient = [...words.matchAll(new RegExp(`\\s+for\\s+(?:(?:the|our|my)\\s+)?${OBJ}`, "g"))].find((m) => {
    const chip = chips[words.slice(0, m.index).split(OBJ).length - 1];
    return m.index > 0 && (chip?.kind === "client" || chip?.kind === "matter");
  });
  return words
    .slice(0, forClient?.index)
    .replace(new RegExp(OBJ, "g"), () => {
      const chip = chips[next++];
      return chip && NAMED.includes(chip.kind) ? chip.label : "";
    })
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[\s,.;:?!]+$/, "")
    .replace(AFTER, "")
    .replace(BEFORE, "")
    .replace(/^@/, "")
    .trim();
}

/** What one sentence wants looked up: "" when it asks for the search and names no one yet, null when it isn't asking for one. */
export function conflictIn({ raw, chips }: Phrase): string | null {
  const text = raw.trim();
  if (!/conflict/i.test(text)) return null;
  /** The chips in this end of the sentence. */
  const inTail = (tail: string) => chips.slice(text.slice(0, text.length - tail.length).split(OBJ).length - 1);

  const wondered = WONDERED.exec(text) ?? JUDGED.exec(text);
  if (wondered) {
    const who = wondered[1]!;
    const own = inTail(text.slice(text.indexOf(who, text.search(/\s/))));
    return startsWithAName(who, own, "question") ? nameOf(who, own) : null;
  }

  const checked = CHECKED.exec(text);
  if (checked) {
    const [, who, rest] = checked as unknown as [string, string, string];
    const on = new RegExp(`^\\s+${ON}\\s+(.+)$`, "i").exec(rest)?.[1];
    if (on && startsWithAName(on, inTail(on), "check")) return nameOf(on, inTail(on));
    // "Check the contract for conflicts" reads the contract.
    return startsWithAName(who, chips, "check") ? nameOf(who, chips) : null;
  }

  const asked = ASKED.exec(text);
  if (!asked) return null;
  const [, what, rest] = asked as unknown as [string, string, string];
  const search = new RegExp(`^${SEARCH}$`, "i").test(what);
  if (/^[\s.!?]*$/.test(rest)) return "";
  const on = new RegExp(`^\\s+(?:(?:needed|required|please)\\s+)?${ON}(?:\\s+(.*))?$`, "i").exec(rest);
  // "Conflict check: John Smith", "Conflicts [Marcus Hale]".
  const who = on ? (on[1] ?? "") : rest.replace(/^\s*[:–—-]?\s*/, "");
  if (on && /^[\s.!?]*$/.test(who)) return "";
  if (startsWithAName(who, inTail(who), search ? "search" : on ? "check" : "question")) return nameOf(who, inTail(who));
  return search ? "" : null;
}

/** What it opens with when it says no more than what was chosen: "check for conflicts with". */
const CHOSEN = new RegExp(`^(?:(?:${ASKING})?(?:${SEARCH}|${CONFLICTS})(?![\\w-])|(?:run|check|search|screen|look up)\\b)[\\s:–—-]*(?:${ON}\\s+)?`, "i");
/** The whole sentence as a name: what's typed after Conflicts was chosen. */
export function wholeAsName({ raw, chips }: Phrase): string {
  const words = raw.trim().replace(CHOSEN, "");
  return nameOf(words, chips.slice(raw.trim().slice(0, raw.trim().length - words.length).split(OBJ).length - 1));
}
