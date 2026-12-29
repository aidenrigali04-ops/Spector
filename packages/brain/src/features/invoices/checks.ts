/*
 * What a bill's words may not have, whoever wrote them (Invoicing, Slice 6): shared by the features that write a time
 * entry's description, or better one.
 */

export const flat = (s: string) => s.replace(/\s+/g, " ").trim();

const COUNT = "(?:\\d+(?:[.,]\\d+)?|an?|half(?:\\s+an?)?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|forty|fifty|sixty|ninety|several|a\\s+few)";
/** Hours are the person's to say, in their own field. "A three-year lease" and "30 days' notice" are what work was about. */
export const TOOK = new RegExp(`\\b${COUNT}[\\s-]+(?:hours?|hrs?|minutes?|mins?)\\b|\\b\\d+(?:\\.\\d+)?\\s?h\\b|\\b(?:all|half|full|whole|entire)[\\s-]+(?:an?\\s+|the\\s+)?(?:morning|afternoon|evening|night|day|week)\\b|\\bspent\\s+(?:${COUNT}|all|most|much|the)\\b`, "i");
export const MONEY = /[$€£¥]|\b(?:dollars?|usd|euros?)\b|\b\d[\d.,]*\s?(?:k|mm?|million|thousand)\b/i;
/** What the work came to is the firm's advice, and not for a bill: what was looked into is. */
export const CONCLUDED = /\b(?:found|concluded|determined)\s+that\b/i;

/** Said to be done, and what a finished task's name may ask for: "File the answer", done, is an answer filed. "Update the service list" is nothing served. */
export const DONE: readonly (readonly [said: string, asked: string])[] = [
  ["filed", "file"],
  ["served", "serve"],
  ["(?:sent|e-?mailed|mailed|forwarded)", "(?:send|e-?mail|mail|forward)"],
  ["signed", "sign"],
  ["executed", "execute"],
  ["submitted", "submit"],
  ["argued", "argue"],
  ["settled", "settle"],
  ["paid", "pay"],
  ["(?:finali[sz]ed|completed|finished)", "(?:finali[sz]e|complete|finish)"],
];
export const NOT_YET = /\b(?:be|not|never|once|if|until|unless|before|should|must|needs?)\b|n['’]t\b/i;
/** Up to a verb that opens a description or goes on with it: "Drafted the answer and", "Drafted, then". */
export const GOES_ON = /(?:^|[.,;:&/(–—-]\s*|\b(?:and|or|but|plus|then|also)\s+)(?:(?:then|also|later|now|\p{L}+ly)\s+)*$/iu;
/** Up to a verb that's part of what the work was about: "Discussed the motion Coldwell". "Motion to compel" has no work in it yet. */
export const BEGUN = /\b\p{L}+ed\b|\b(?:met|spoke|wrote|read|began|call|voicemail|meeting|conference|hearing|deposition|e-?mail)\b/iu;
/** In a task's name, before what it asks for: somebody else is to do it, or it waits for something. */
export const HANDED_ON = /\b(?:ask|tell|remind|get|have|has|had|let|make|ensure|wait|chase|help|will|whether|if|when|once|until|unless|that|who|not)\b|n['’]t\b/i;

/** Capitalized on many a bill without being anybody's name. */
const COMMON = new Set("court judge counsel plaintiff plaintiffs defendant defendants client section exhibit schedule board state county district united states".split(" "));

/** Names in what was written that its thing doesn't have: capitalized, and not only because a sentence starts there. */
export function namesNotIn(words: string, source: string): string[] {
  const known = new Set([...(source.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []), ...COMMON]);
  return [...words.matchAll(/(?<![\p{L}\p{N}]|^|[.!?:]\s)\p{Lu}[\p{L}\p{N}]+/gu)].map((m) => m[0]).filter((name) => !known.has(name.toLowerCase()));
}
