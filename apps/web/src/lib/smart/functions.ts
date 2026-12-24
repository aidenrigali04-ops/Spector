import { fold } from "@spector/core";
import type { ComposerTab } from "../composer-tabs";
import { OBJ, type Sentence, type SmartChip, type SmartKind } from "./chips";

/*
 * The twelve things the box does, three under each verb, and which of them a sentence asks for. What the sentence
 * opens with decides: "Email…" writes a message, "Review the…" reads a file, "What…" is a question. When nothing says
 * otherwise it is a question, which is what the box always did.
 */

export type VerbId = "ask" | "check" | "write" | "do";
export type FunctionId = "ask" | "research" | "strategy" | "citations" | "review" | "conflicts" | "draft" | "agreement" | "message" | "invoice" | "event" | "debrief";

export interface SmartFunction {
  id: FunctionId;
  verb: VerbId;
  /** Its name on a tile and in the menu. */
  name: string;
  /** What comes back, in a few words. */
  about: string;
  /** The button's words. */
  send: string;
  /** What Send does where the answer isn't in the chat; null where it is. */
  leaves: string | null;
  /** What a tile starts the sentence with. */
  starter: string;
}

export const FUNCTIONS: readonly SmartFunction[] = [
  { id: "ask", verb: "ask", name: "Answer", about: "A quick answer, with sources", send: "Ask", leaves: null, starter: "" },
  { id: "research", verb: "ask", name: "Research", about: "The rule, and what cuts against it", send: "Start research", leaves: null, starter: "Research whether " },
  { id: "strategy", verb: "ask", name: "Strategy", about: "Options, risks and next moves", send: "Build strategy", leaves: null, starter: "Build a strategy for " },
  { id: "citations", verb: "check", name: "Citations", about: "Every cite, real and on point", send: "Check citations", leaves: null, starter: "Check the citations in " },
  { id: "review", verb: "check", name: "File review", about: "Risks, gaps and dates", send: "Review file", leaves: null, starter: "Review " },
  { id: "conflicts", verb: "check", name: "Conflicts", about: "A name against every record", send: "Check conflicts", leaves: "Looks through your clients, former clients and every party. What it finds shows here.", starter: "Check for conflicts with " },
  { id: "draft", verb: "write", name: "Document", about: "A letter, motion or memo", send: "Draft it", leaves: null, starter: "Draft a letter to " },
  { id: "agreement", verb: "write", name: "Agreement", about: "Filled in, ready to sign", send: "Prepare agreement", leaves: "Opens a new agreement with this filled in. Nothing is sent until you send it.", starter: "Prepare an engagement letter for " },
  { id: "message", verb: "write", name: "Message", about: "To a client or your team", send: "Write message", leaves: null, starter: "Write a message to " },
  { id: "invoice", verb: "do", name: "Invoice", about: "From your unbilled time", send: "Prepare invoice", leaves: "Opens an invoice with their unbilled time. Nothing is sent until you send it.", starter: "Bill " },
  { id: "event", verb: "do", name: "Event", about: "A time that works", send: "Book it", leaves: "Opens a calendar event with this filled in. Nothing is saved until you save it.", starter: "Schedule a call with " },
  { id: "debrief", verb: "do", name: "Debrief", about: "A call into next steps", send: "Write debrief", leaves: null, starter: "Debrief my call with " },
];

const BY_ID = new Map(FUNCTIONS.map((f) => [f.id, f]));
export const functionOf = (id: FunctionId): SmartFunction => BY_ID.get(id)!;
export const verbOf = (id: FunctionId): VerbId => functionOf(id).verb;
export const functionsUnder = (verb: VerbId): SmartFunction[] => FUNCTIONS.filter((f) => f.verb === verb);

export const VERBS: readonly { id: VerbId; label: string }[] = [
  { id: "ask", label: "Ask" },
  { id: "check", label: "Check" },
  { id: "write", label: "Write" },
  { id: "do", label: "Do" },
];
/** What a verb does when it's chosen and the sentence doesn't say more. */
export const FIRST_UNDER: Readonly<Record<VerbId, FunctionId>> = { ask: "ask", check: "citations", write: "draft", do: "event" };

/** The composer's own tab for a function: how it is sent, and which options the box shows. */
export const tabOf = (fn: FunctionId): ComposerTab => (fn === "research" || fn === "strategy" || fn === "citations" ? fn : "ask");

/** Written with "email": the button says so. */
export const sendLabel = (fn: FunctionId, s: Sentence): string =>
  fn === "message" && (/\be-?mail\b/i.test(s.scan) || s.chips.some(({ chip }) => chip.kind === "app" && /^(?:e-?mail|gmail|outlook)/i.test(chip.label))) ? "Write email" : functionOf(fn).send;

/** A chip in the text the rules below read, by a letter for its kind: "Bill ⟨m⟩" is an invoice, "Bill" may be a person. */
const LETTER: Readonly<Record<SmartKind, string>> = { person: "p", client: "c", matter: "m", document: "f", chat: "h", date: "d", case: "k", app: "t" };
/** An app that carries messages, and the word "email" itself; any other is a tool (t). */
const CARRIES = /^(?:e-?mail|gmail|slack)$|outlook/i;
export const carriesMessages = (chip: SmartChip): boolean => chip.kind === "app" && CARRIES.test(chip.label);
const letterOf = (chip: SmartChip | undefined) => (chip && carriesMessages(chip) ? "a" : LETTER[chip?.kind ?? "app"]);

const POLITE = /^(?:(?:hi|hey|hello|ok|okay|so|and|then|also|now|please|kindly|just|spector|quickly)[ ,]+|(?:can|could|would|will) you (?:please |just |also )?|(?:i|we)(?:'d| would) like (?:you )?to |(?:i|we) (?:need|want|have) (?:you )?to |i need you to |help me (?:to )?|let's |lets |go ahead and )+/;

/** Read top to bottom, the first that fits wins. Each reads one sentence: lower case, polite openers gone, chips as ⟨letter⟩. A verb that says what's wanted by itself ("Email") is enough. */
const RULES: readonly (readonly [FunctionId, RegExp])[] = [
  ["conflicts", /^(?:(?:run|do|make|start|check|search|look)\b.{0,30}\bconflicts?\b|conflicts? (?:check|search)\b|(?:do|would|could) we have (?:a|any) conflicts?\b|is there (?:a|any) conflicts?(?: of interest)?\b|(?:are|is) .{1,60} (?:a )?conflicts? (?:for us|of interest)\b)/],
  ["citations", /^(?:(?:cite|citation)[ -]?check\b|(?:check|verify|validate|confirm|run|shepardize|look over)\b.{0,40}\b(?:citations?|cites?|authorit(?:y|ies))\b|(?:check|verify|shepardize) (?:if |whether |that )?⟨k⟩|shepardize\b|(?:is|are) ⟨k⟩ (?:a )?real\b)/],
  ["strategy", /^(?:(?:build|make|develop|plan|outline|map out|give me|suggest|propose|think through|come up with)\b.{0,30}\b(?:strateg(?:y|ies)|game plan)\b|strateg(?:y|ize|ise)\b|what(?:'s| is) (?:our|the|my) (?:best )?(?:strategy|next move|play)\b)/],
  ["research", /^(?:(?:legal )?research\b|(?:do|run|start|get)\b.{0,20}\bresearch\b|find (?:me )?(?:cases?|case law|authorit(?:y|ies)|precedents?)\b|(?:look up|pull) (?:the )?(?:law|cases?|case law|authorit(?:y|ies))\b)/],
  ["agreement", /^(?:draft|write|prepare|create|make|generate|start|send|get|put together|set up)\b.{0,40}\b(?:engagement (?:letter|agreement)|fee agreement|retainer(?: agreement| letter)?|nda|non-?disclosure(?: agreement)?|for (?:e-?)?signatures?|to (?:e-?)?sign|signed)\b/],
  ["invoice", /^(?:(?:bill|invoice|charge)$|bill ⟨[cmp]⟩|(?:invoice|charge) (?!is|was|from|number|no\b|#|for the)|bill (?:my|our|the) (?:client|time|hours)|(?:draft|write|prepare|create|make|generate|start|send|issue)\b.{0,30}\b(?:invoice|bill)\b(?! of))/],
  ["debrief", /^(?:debrief\b|(?:write|draft|prepare|create|make|do)\b.{0,20}\bdebrief\b|(?:recap|summari[sz]e|write up)\b.{0,20}\b(?:call|meeting|consult(?:ation)?|deposition|hearing|conversation|notes)\b|(?:my |our )?notes (?:from|on|of) (?:my |our |the |a |today's |yesterday's )?(?:call|meeting|consult(?:ation)?|deposition|hearing|conversation)\b.{0,80}?:)/],
  ["event", /^(?:(?:schedule|reschedule|book|calendar|arrange)\b|block (?:off |out )?(?:⟨d⟩|(?:(?:my|the|some|an?|this|next|all|\d+) )?(?:time|day|hours?|morning|afternoon|week|calendar|today|tomorrow|(?:mon|tues|wednes|thurs|fri|satur|sun)day)\b)|(?:call|meet)$|set up\b.{0,24}\b(?:call|meeting|time|consult(?:ation)?|zoom|lunch|coffee|deposition|appointment)\b|mark (?:my|the|our) calendars?\b|(?:call|meet|ring|phone|see)(?: up)?(?: with)? (?:⟨[pcm]⟩|with\b)|(?:add|put)\b.{0,60}\b(?:calendar|on my schedule)\b|(?:zoom|lunch|coffee|meeting|call|consult(?:ation)?|deposition|hearing)\b.{0,60}⟨d⟩|(?:find|get) (?:a |some )?time\b|remind (?:me|us)\b|⟨t⟩ (?:with )?⟨[pc]⟩)/],
  ["message", /^(?:(?:email|e-mail|message|text|⟨a⟩)$|(?:email|e-mail|message|text|tell|notify|remind|update|ping|slack|reply to|respond to|write back to|follow up with|write to|let) (?:⟨[pcma]⟩|to\b|(?!me?\b|us?\b)\p{L})|⟨a⟩ (?:⟨[pc]⟩|(?!(?:me|us|is|was|are|has|does|doesn't|isn't)\b)\p{L})|(?:send|write|draft|compose|prepare|shoot)\b(?: (?:a|an|the|this|another|short|quick|follow-?up|brief|polite|firm|to|out)){0,5} (?:email|e-mail|message|text|note|reply|response|(?:follow-?up|update)(?! (?:letter|memo|motion|brief|agreement))|⟨a⟩)\b|(?:send|write|draft|compose)\b.{0,24}⟨a⟩|(?:send|forward|share) (?:the |my |our |this |that |her |him |them )?(?:⟨f⟩.{0,24})?(?:to |with )?⟨[pc]⟩|(?:send|forward|share) (?:the |my |our |this )?⟨f⟩|(?:reply|respond|follow up)\b)/u],
  ["review", /^(?:(?:review|redline|red-line|proofread|mark up|markup|critique|go over|look over|read(?: through| over)?|scan) (?:the |my |our |this |that |her |his |their |your |attached )*(?:⟨f⟩|(?:[\p{L}\d-]+ ){0,3}(?:document|file|contract|agreement|lease|letter|memo|brief|motion|complaint|filing|draft|nda|clause|terms|policy|will|deed)\b)|(?:review|redline|red-line|proofread|mark up|markup|critique|go over|look over|read(?: through| over)?|scan) (?:this|that|it|these|those)(?: (?:for|and|with|against|before|to|please)\b|[,.;:]|$)|review(?: (?:the|this|that|my|our|his|her|their|your|attached))*$|(?:find|list|flag|spot) (?:the |any |all )?(?:risks?|issues?|problems?|gaps?|deadlines?|red flags?)\b.{0,30}(?:⟨f⟩|\bin (?:this|it|these)\b))/u],
  ["draft", /^(?:(?:draft|write|compose|prepare|create|generate|redraft|rewrite)\b|send\b.{0,24}\b(?:letter|memo)\b|make (?:me )?(?:a|an) (?:letter|memo|motion|brief|contract|document|draft|outline)\b|(?:i|we) (?:need|want) (?:a|an) (?:letter|memo|motion|brief|contract|demand|complaint|answer|draft)\b)/],
];

const QUESTION = /^(?:what|when|where|which|who|whom|whose|why|how|is|are|am|was|were|do|does|did|can|could|would|should|will|may|might|has|have|had|any|explain|summari[sz]e|compare|find|show|list|give|tell me|define|describe)\b/;

function sentencesOf(s: Sentence): string[] {
  let next = 0;
  const marked = s.scan.replace(new RegExp(OBJ, "g"), () => `⟨${letterOf(s.chips[next++]?.chip)}⟩`);
  return fold(marked)
    .replace(/[’‘]/g, "'")
    .split(/(?<=[.?!])\s+|\n+/)
    .map((x) => x.trim().replace(/^[-–—•*\d.)\s]+(?=\p{L}|⟨)/u, "").replace(POLITE, "").replace(/\s+/g, " ").trim())
    .filter(Boolean);
}

/** Longer than this it is something to read, whatever it asks on the way. */
const SAID = 600;
/** The words ask something outright: two cases in a question are still a question, not a brief to check. */
export const asksOutright = (s: Sentence): boolean => s.scan.length <= SAID && sentencesOf(s).some((x) => QUESTION.test(x) || x.endsWith("?"));

/** Which function one sentence asks for, or null when it says nothing about it. */
function readOne(sentence: string): FunctionId | null {
  for (const [fn, rule] of RULES) if (rule.test(sentence)) return fn;
  return QUESTION.test(sentence) || sentence.endsWith("?") ? "ask" : null;
}

/** Sentences looked at in a long text: its opening and its end, where what's wanted is said. */
const LOOKED_AT = 3;

/**
 * What the sentence asks for, or null when its words don't say. `under` keeps it among one verb's three (the person
 * chose the verb). The first sentence that asks for something to be made or done wins over a question beside it.
 */
export function askedFor(s: Sentence, under: VerbId | null = null): FunctionId | null {
  const all = sentencesOf(s);
  const looked = all.length > LOOKED_AT * 2 ? [...all.slice(0, LOOKED_AT), ...all.slice(-LOOKED_AT)] : all;
  const read = looked.map(readOne).filter((fn) => fn !== null);
  const allowed = under ? read.filter((fn) => verbOf(fn) === under) : read;
  return allowed.find((fn) => fn !== "ask") ?? allowed[0] ?? null;
}

/** What the box does with the sentence: what it asks for, else a question, or the first thing under the verb chosen. */
export const readFunction = (s: Sentence, under: VerbId | null = null): FunctionId => askedFor(s, under) ?? (under ? FIRST_UNDER[under] : "ask");
