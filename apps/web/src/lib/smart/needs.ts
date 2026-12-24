import { fold } from "@spector/core";
import { OBJ, type Sentence, type SmartChip, type SmartKind } from "./chips";
import { conflictIn, wholeAsName } from "./conflicts";
import { carriesMessages, sentencesOf, spokenOf, type FunctionId } from "./functions";

/*
 * What the sentence still needs: "Email" and nobody yet, "Call Aiden" and no time. The box shows it as an empty chip
 * where the answer goes ("to who?"), and nothing more than that: every one can be left empty, except where there is
 * nothing to do without it (a file to review, a brief to check, a name to look up).
 */

export type Want = "who" | "client" | "file" | "matter" | "time" | "name";

export interface Need {
  want: Want;
  /** A word the sentence is missing before it: "to" who, "with" who. Empty after "Email" or "with". */
  lead: string;
  /** What the empty chip says. */
  label: string;
  /** The same on a tile: "Needs a person". */
  short: string;
  /** Send can't do anything without it. */
  must: boolean;
}

/** The kinds of chip that answer a want. */
export const ANSWERS: Readonly<Record<Want, readonly SmartKind[]>> = {
  who: ["person", "client"],
  client: ["client", "matter", "person"],
  file: ["document"],
  matter: ["matter", "client"],
  time: ["date"],
  name: ["person", "client"],
};

const LABEL: Readonly<Record<Want, string>> = { who: "who?", client: "which client?", file: "which file?", matter: "which matter?", time: "when?", name: "which name?" };
const SHORT: Readonly<Record<Want, string>> = { who: "Needs a person", client: "Needs a client", file: "Needs a file", matter: "Needs a matter", time: "No time yet", name: "Needs a name" };

const need = (want: Want, lead: string, must = false, short = SHORT[want]): Need => ({ want, lead, label: LABEL[want], short, must });
/** A debrief is made of what was said: notes in a file, or written into the box. */
const NOTES: Need = { want: "file", lead: "from", label: "your notes?", short: "Needs your notes", must: false };
/** Past this many words the notes are in the sentence. */
const NOTED = 14;

/** The sentence ends in a word that takes what's wanted next, so nothing need be said before it: "with", or "Email" but not "an email". */
const ENDS_OPEN =
  /(?:^|[ ,])(?:to|with|from|for|in|on|about|tell|cc|and|ask|against|of|the|my|notify|between)$|(?:^|[.?!,;:] ?|(?:^| )(?:to|and|then|please|also) )(?:email|e-mail|message|text|bill|invoice|charge|book|call|meet|review|read|redline|remind|see|update)$/;

export interface NeedReading {
  fn: FunctionId;
  /** A document is attached to the box or kept with the chat: "which file?" is answered. */
  attached: boolean;
  /** The chat is about a client or a matter already: "which client?" and "which matter?" are answered. */
  scoped: boolean;
  /** Something has been said in the chat: "review this" may be about that, and goes without a file. */
  begun: boolean;
  /** Wants the person has waved off in this sentence. */
  waved: ReadonlySet<Want>;
}

/** Notes on one of these aren't a talk with someone: "Summarize the deposition". */
const ON_RECORD = /\b(?:depositions?|hearings?|trial|notes|transcript|mediation|arguments?)\b/;
/** What goes on a calendar without anyone to go with it. */
const NOBODY = /\b(?:block|deadlines?|hearings?|trial|filing|due|remind|reminder)\b/;

/** What makes an app's chip a thing and not what to do: "an [email]", but "[Gmail] John Smith". */
const A_THING = /\b(?:an?|the|this|that|another|my|our|your|quick|short|brief)\s$/i;

/** The sentence with each chip as the word it stands for. */
function inWords(s: Sentence, word: (chip: SmartChip, verb: boolean) => string): string {
  let next = 0;
  const said = s.scan.replace(new RegExp(OBJ, "g"), (_, at: number) => {
    const chip = s.chips[next++]?.chip;
    return chip ? word(chip, chip.kind === "app" && !A_THING.test(s.scan.slice(0, at))) : "";
  });
  return fold(said).replace(/\s+/g, " ").trim();
}

/** Everything a function takes that it hasn't been given, in the order it's asked for. */
export function missingFrom(whole: Sentence, r: Omit<NeedReading, "waved">): Need[] {
  // A text pasted in to be read names people and times of its own.
  const s = spokenOf(whole);
  const quotes = s !== whole;
  const words = inWords(s, (_, verb) => (verb ? "email" : ""));
  const end = endOf(s);
  const has = (want: Want) => s.chips.some(({ chip }) => ANSWERS[want].includes(chip.kind));
  // Someone nobody here knows is still somebody: "Email the clerk", "Call with Jordan".
  const someone = /\b(?:to|with|for|email|tell|message|text|call|bill|invoice|remind|meet|against)(?: (?:a|an|the|my|our|her|his|their))? (?!a\b|an\b|the\b|my\b|our\b|email\b|e-mail\b|message\b|note\b|text\b|call\b|meeting\b|time\b|letter\b|with\b|to\b|for\b|about\b|on\b|at\b|and\b|quick\b|short\b|zoom\b|conflicts?\b)[\p{L}\d]/u.test(words);
  const lead = (word: string) => (ENDS_OPEN.test(end) ? "" : word);
  const unless = (given: boolean, wanted: Need): Need[] => (given ? [] : [wanted]);
  switch (r.fn) {
    case "message":
      // With a text to answer, it goes to whoever wrote that.
      return unless(has("who") || someone || quotes, need("who", lead("to")));
    case "event":
      return [...unless(has("who") || someone || NOBODY.test(words), need("who", lead("with"))), ...unless(has("time"), need("time", ""))];
    case "debrief":
      return [
        ...unless(has("who") || someone || quotes || ON_RECORD.test(words), need("who", lead("with"))),
        ...unless(has("file") || r.attached || quotes || words.split(" ").length > NOTED, { ...NOTES, lead: lead("from") }),
      ];
    case "invoice":
      return unless(has("client") || someone || r.scoped, need("client", lead("for")));
    case "agreement":
      // On a matter it's for that matter's client.
      return unless(has("client") || someone || r.scoped, need("who", lead("for"), false, SHORT.client));
    case "strategy":
      return unless(has("matter") || r.scoped || words.split(" ").length > 6, need("matter", lead("for")));
    case "review":
      return unless(has("file") || r.attached, need("file", "", !r.begun));
    case "citations":
      return unless(has("file") || r.attached || s.chips.some(({ chip }) => chip.kind === "case"), need("file", lead("in"), true, "Needs a file or a case"));
    case "conflicts":
      return unless(conflictName(s) !== "", need("name", /conflict.*\b(?:with|on|for|against|between)\b/.test(words) ? "" : lead("with"), true));
    case "draft":
      // Only once the words leave a place for a name: "a letter to". A motion to dismiss has none.
      return unless(has("who") || someone || !/\b(?:letter|demand|reply|response|note|memo)\b.* to$|\b(?:letter|memo|will|trust|contract|lease|deed|agreement)\b.* for$/.test(end), need("who", ""));
    default:
      return [];
  }
}

/** The sentence as it ends, each chip a mark, an app's the word it stands for. */
const endOf = (spoken: Sentence): string => inWords(spoken, (chip, verb) => (verb && carriesMessages(chip) ? "email" : "¤"));

/** What the sentence still needs, or null. One at a time: who before when. */
export function needOf(whole: Sentence, r: NeedReading): Need | null {
  const end = endOf(spokenOf(whole));
  if (!end) return null;
  const wanted = missingFrom(whole, r)[0];
  if (!wanted || r.waved.has(wanted.want)) return null;
  // "Email them the news!" is finished. What nothing can be done without is still missing, however it ends.
  return wanted.must || !/[?!]$/.test(end) ? wanted : null;
}

/** With nothing given yet, everything it takes. */
const ALL: Readonly<Partial<Record<FunctionId, string>>> = { event: "Needs a person and a time", debrief: NOTES.short };

/** What a tile that isn't lit says it needs: what is still missing with the box as it stands, and nothing once it has everything. */
export function asksFor(whole: Sentence, r: Omit<NeedReading, "waved">): string | null {
  // Once it's chosen, the words are the name. Until then they're about something else, unless they ask for it.
  if (r.fn === "conflicts") return sentencesOf(spokenOf(whole)).some((said) => conflictIn(said)) ? null : SHORT.name;
  const missing = missingFrom(whole, r);
  return (missing.length > 1 ? ALL[r.fn] : undefined) ?? missing[0]?.short ?? null;
}

/** The shortest thing worth looking up: the search finds nothing for less, and "nothing found" must never be said of that. */
const SHORTEST_NAME = 2;

/** Everything the sentence wants looked up for conflicts, or "" when it names no one yet. */
export function conflictName(whole: Sentence): string {
  const s = spokenOf(whole);
  const all = sentencesOf(s);
  const asked = all.map(conflictIn).filter((name) => name !== null);
  const name =
    asked.find(Boolean) ??
    (asked.length > 0
      ? // "Can we act for [Jane Doe]? Check conflicts." The names are beside it.
        [...new Set(s.chips.flatMap(({ chip }) => (ANSWERS.name.includes(chip.kind) ? [chip.label] : [])))].join(", ")
      : // Conflicts was chosen, and this is only the name.
        (all.map(wholeAsName).find(Boolean) ?? ""));
  return name.length >= SHORTEST_NAME ? name : "";
}
