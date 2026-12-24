import { fold } from "@spector/core";
import { OBJ, type Sentence, type SmartChip, type SmartKind } from "./chips";
import { carriesMessages, type FunctionId } from "./functions";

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

const need = (want: Want, lead: string, must = false): Need => ({ want, lead, label: LABEL[want], short: SHORT[want], must });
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

/** What the sentence still needs, or null. One at a time: who before when. */
export function needOf(s: Sentence, r: NeedReading): Need | null {
  const words = inWords(s, (_, verb) => (verb ? "email" : ""));
  const end = inWords(s, (chip, verb) => (verb && carriesMessages(chip) ? "email" : "¤"));
  if (!end || /[?!]$/.test(end)) return null;
  const has = (want: Want) => s.chips.some(({ chip }) => ANSWERS[want].includes(chip.kind));
  // Someone nobody here knows is still somebody: "Email the clerk", "Call with Jordan".
  const someone = /\b(?:to|with|for|email|tell|message|text|call|bill|invoice|remind|meet|against)(?: (?:a|an|the|my|our|her|his|their))? (?!a\b|an\b|the\b|my\b|our\b|email\b|e-mail\b|message\b|note\b|text\b|call\b|meeting\b|time\b|letter\b|with\b|to\b|for\b|about\b|on\b|at\b|and\b|quick\b|short\b|zoom\b|conflicts?\b)[\p{L}\d]/u.test(words);
  const lead = (word: string) => (ENDS_OPEN.test(end) ? "" : word);
  const first = (): Need | null => {
    switch (r.fn) {
      case "message":
        return has("who") || someone ? null : need("who", lead("to"));
      case "event":
        if (!has("who") && !someone && !NOBODY.test(words)) return need("who", lead("with"));
        return has("time") ? null : need("time", "");
      case "debrief":
        if (!has("who") && !someone) return need("who", lead("with"));
        return has("file") || r.attached || words.split(" ").length > NOTED ? null : { ...NOTES, lead: lead("from") };
      case "invoice":
        return has("client") || someone || r.scoped ? null : need("client", lead("for"));
      case "agreement":
        return has("who") || someone || r.scoped ? null : need("who", lead("for"));
      case "strategy":
        return has("matter") || r.scoped || words.split(" ").length > 6 ? null : need("matter", lead("for"));
      case "review":
        return has("file") || r.attached ? null : need("file", "", !r.begun);
      case "citations":
        return has("file") || r.attached || s.chips.some(({ chip }) => chip.kind === "case") ? null : need("file", lead("in"), true);
      case "conflicts":
        return has("name") || conflictName(s) ? null : need("name", lead("with"), true);
      case "draft":
        // Only once the words leave a place for a name: "a letter to". A motion to dismiss has none.
        return !has("who") && !someone && /\b(?:letter|demand|reply|response|note|memo)\b.* to$|\b(?:letter|memo|will|trust|contract|lease|deed|agreement)\b.* for$/.test(end) ? need("who", "") : null;
      default:
        return null;
    }
  };
  const wanted = first();
  return wanted && !r.waved.has(wanted.want) ? wanted : null;
}

/** The name to look up for conflicts: a chip's, or the plain words after "with" or "on". */
export function conflictName(s: Sentence): string {
  const named = s.chips.find(({ chip }) => chip.kind === "person" || chip.kind === "client");
  if (named) return named.chip.label;
  const said = /\bconflicts?\b(?:\s+(?:check|search|of interest))?\s+(?:with|on|for|against|between|involving)\s+(.+?)[\s.?!]*$/i.exec(s.scan) ?? /^\s*(?:run|check|search)\s+(.+?)\s+for\s+(?:any\s+)?conflicts?\b/i.exec(s.scan);
  return said?.[1]?.replaceAll(OBJ, "").trim() ?? "";
}
