import { fold } from "@spector/core";
import type { ComposerTab } from "../composer-tabs";
import { OBJ, sentenceWithout, type Sentence, type SmartChip, type SmartKind, type Span } from "./chips";
import { conflictIn } from "./conflicts";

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
export function sendLabel(fn: FunctionId, s: Sentence): string {
  const { scan, chips } = spokenOf(s);
  return fn === "message" && (/\be-?mail\b/i.test(scan) || chips.some(({ chip }) => chip.kind === "app" && /^(?:e-?mail|gmail|outlook)/i.test(chip.label))) ? "Write email" : functionOf(fn).send;
}

/** A chip in the text the rules below read, by a letter for its kind: "Bill ⟨m⟩" is an invoice, "Bill" may be a person. */
const LETTER: Readonly<Record<SmartKind, string>> = { person: "p", client: "c", matter: "m", document: "f", chat: "h", date: "d", case: "k", app: "t" };
/** An app that carries messages, and the word "email" itself; any other is a tool (t). */
const CARRIES = /^(?:e-?mail|gmail|slack)$|outlook/i;
export const carriesMessages = (chip: SmartChip): boolean => chip.kind === "app" && CARRIES.test(chip.label);
const letterOf = (chip: SmartChip | undefined) => (chip && carriesMessages(chip) ? "a" : LETTER[chip?.kind ?? "app"]);

const POLITE = /^(?:(?:hi|hey|hello|ok|okay|so|and|then|also|now|please|kindly|just|spector|quickly)[ ,]+|(?:can|could|would|will) you (?:please |just |also )?|(?:i|we)(?:'d| would) like (?:you )?to |(?:i|we) (?:need|want|have) (?:you )?to |i need you to |help me (?:to )?|let's |lets |go ahead and )+/i;
/** An opener that asks for the thing itself: "Can you draft an answer?" is no question. */
const REQUEST = /\b(?:you|to|help me|let's|lets|please|kindly|go ahead)\b/i;

/** Papers that are answered with a paper: "a response to the motion" is drafted, not sent. */
const PAPERS = "(?:motions?|counterclaims?|complaints?|interrogator(?:y|ies)|(?:discovery )?requests?|discovery|petitions?|subpoenas?|demands?|summons|orders?|opposition|briefs?|rf[pa]s?)";
/** After "email" or "text" as things, not as what to do: "text messages between spouses", "email from the client". */
const AS_A_THING = "(?! (?:evidence|messages?|chains?|threads?|exchanges?|polic(?:y|ies)|address(?:es)?|from|of|on|in|between|says?|said|shows?|sent|dated|is|was|are|were|that|retention|servers?|accounts?|records?|notices?|service|signatures?|disclaimers?)\\b)";
/** What may stand between the verb and what is made: "send [Marcus] an", never "an email about the". */
const MAKING = "(?:(?!\\b(?:about|regarding|re|on|under|motion|e-?mail|message|memo|note|letter|reminder|summary|clause|complaint|to)\\b|⟨a⟩|⟨f⟩).)";

/** "The offer made in an email", "what goes in a letter": that says where something stands, not what to write. */
const STANDS_THERE = "(?<!\\b(?:made|given|sent|served|written|said|stated|found|described|mentioned|contained|included|required|agreed|promised|is|was|are|were|be|been|goes|go|belongs) )";
/** A text asked for in other words: "Summarize ⟨f⟩ in an email to ⟨p⟩", "Turn that into a letter to the client". */
const inA = (text: string) => {
  const it = String.raw`.{0,90}?${STANDS_THERE}\b(?:in|into|as) (?:a|an|one) (?:(?!⟨)[\p{L}-]+ ){0,3}?(?:${text})`;
  return String.raw`(?:(?:summari[sz]e|sum up|recap|put|turn|rewrite)\b${it}(?: (?:to|for)\b.{0,60})?|(?:explain|describe|outline|lay out|set out)\b${it} (?:to|for)\b.{0,60})[.!]*$`;
};

/** A document, by its chip or by what it is. */
const A_DOCUMENT = "(?:(?:(?:the|my|our|her|his|their|this|that) )?(?:attached )?⟨f⟩|\\b(?:this|that|these|those|the|my|our|her|his|their|your|attached)(?: (?!in\\b|of\\b|for\\b)[\\p{L}\\d'-]+){0,3} (?:documents?|files?|contracts?|agreements?|leases?|letters?|memos?|briefs?|motions?|complaints?|filings?|transcripts?|records?|nda|will|deed)\\b)";

interface Rule {
  fn: FunctionId;
  /** Lower case, the polite opener gone, chips as ⟨letter⟩. */
  says: RegExp;
  /** It is asked as a question too: "Do we have a conflict with Acme?" Any other rule reads "Email evidence, is it admissible?" as a question. */
  asks?: true;
  /** It opens with a thing, not with what to do: "Hearing Friday at 10" books one, until a question goes with it. */
  aside?: true;
}

const rule = (fn: FunctionId, says: string, more: Pick<Rule, "asks" | "aside"> = {}): Rule => ({ fn, says: new RegExp(`^(?:${says})`, "u"), ...more });

/** Read top to bottom, the first that fits wins. A verb that says what's wanted by itself ("Email") is enough. */
const RULES: readonly Rule[] = [
  rule("citations", String.raw`(?:cite|citation)[ -]?check\b|(?:check|verify|validate|confirm|run|shepardize|look over)\b.{0,40}\b(?:citations?|cites?|authorities)\b|(?:check|verify|shepardize) (?:if |whether |that )?⟨k⟩|shepardize\b`),
  rule("citations", String.raw`(?:is|are) ⟨k⟩ (?:a )?real\b`, { asks: true }),
  rule("strategy", String.raw`(?:build|make|develop|plan|outline|map out|give me|suggest|propose|think through|come up with)\b.{0,30}\b(?:strateg(?:y|ies)|game plan)\b|strateg(?:y|ize|ise)\b`),
  rule("strategy", String.raw`what(?:'s| is) (?:our|the|my) (?:best )?(?:strategy|next move|play)\b`, { asks: true }),
  rule("research", String.raw`(?:legal )?research\b|(?:do|run|start|get)\b.{0,20}\bresearch\b|find (?:me )?(?:cases?|case law|authorit(?:y|ies)|precedents?)\b|(?:look up|pull) (?:the )?(?:law|cases?|case law|authorit(?:y|ies))\b`),
  // The Research and Strategy tiles start the sentence, and a question written after the start is still theirs:
  // "Research whether, under New York law, does a landlord have to re-let?"
  rule("research", String.raw`(?:legal )?research (?:whether|if|how|what|when|why|which|who|into)\b|find (?:me )?(?:(?:cases?|precedents?) (?:on|about|where|that|holding|involving|supporting|addressing|in which)|case law|authorit(?:y|ies))\b`, { asks: true }),
  rule("strategy", String.raw`(?:build|develop|map out|give me|suggest|propose) (?:a |an |the |our |my )?(?:[\p{L}-]+ ){0,2}(?:strateg(?:y|ies)|game plan)\b(?! (?:memo|meeting|document|session|call|notes)\b)`, { asks: true }),
  rule("message", inA("e-?mail|message|text(?= (?:to|for)\\b)|⟨a⟩")),
  rule("draft", inA("letter|memo(?:randum)?")),
  rule("agreement", String.raw`(?:draft|write|prepare|create|make|generate|start|send|get|put together|set up)\b${MAKING}{0,40}?\b(?:engagement (?:letter|agreement)|fee agreement|retainer(?: agreement| letter)?|nda|non-?disclosure(?: agreement)?)\b(?!'s?\b| (?:clause|provision|section|summary|language|dispute|breach|template|violation)s?\b)`),
  rule("agreement", String.raw`(?:send|get)\b.{0,60}\b(?:for (?:e-?)?signatures?|to (?:e-?)?sign|signed)\b`),
  rule("invoice", String.raw`(?:bill|invoice|charge)$|bill (?:the )?⟨[cmp]⟩|bill (?:my|our|the) (?:client|time|hours)|(?:draft|write|prepare|create|make|generate|start|send|issue)\b${MAKING}{0,30}?\b(?:invoice|bill)\b(?! of)`),
  rule("invoice", String.raw`(?:invoice|charge) (?!(?:is|was|says?|said|shows?|lists?|has|had|of|terms?|dates?|dated|due|amounts?|totals?|from|numbers?|no|nos|against|that|which|stemming|under|with|in|on|at|sheets?|conferences?|factoring|discounting|fraud|disputes?|processing|cards?|accounts?)\b|#|for the|the jury)`, { aside: true }),
  rule("debrief", String.raw`debrief\b|(?:write|draft|prepare|create|make|do)\b.{0,20}\bdebrief\b|(?:recap|summari[sz]e|write up)\b.{0,20}\b(?:call|meeting|consult(?:ation)?|deposition|hearing|conversation|notes)\b|(?:my |our )?notes (?:from|on|of) (?:my |our |the |a |today's |yesterday's )?(?:call|meeting|consult(?:ation)?|deposition|hearing|conversation)\b.{0,80}?:`),
  // An event that exists is moved in chat, on a card to confirm (chat actions, slice 2): "Reschedule my call with ⟨p⟩ to
  // Friday" books no new one.
  rule(
    "ask",
    String.raw`reschedule\b|(?:move|push|postpone|bump|delay|shift)\b(?: back| out| up)? (?:(?:my|our|the|this|that|today's|tomorrow's|(?:mon|tues|wednes|thurs|fri|satur|sun)day's|⟨[pc]⟩(?:'s)?) )+.{0,60}?\b(?:calls?|meetings?|consult(?:ation)?s?|depositions?|hearings?|appointments?|lunch|coffee|zoom|events?)\b`,
  ),
  rule(
    "event",
    [
      // "Schedule A to the lease", "Book value", "Calendar days" are things; "Schedule 2 calls" is what to do.
      String.raw`schedule\b(?! of\b| (?:[b-z]|\d{1,2}(?! ?(?:calls?|meetings?|hours?|minutes?|mins?|hrs?|sessions?|slots?|days?|half|blocks?)\b)|[ivx]{1,4}|k-1)\b| a (?:to|of|is|was|are|has|lists?|shows?|says?|and|in|under|attached|must|should|does|which)\b)`,
      String.raw`(?:book(?! (?:value|of|by|review)\b)|calendar(?! (?:days?|years?|months?|quarters?|weeks?|calls?|is|was|of|control)\b)|arrange(?! (?:the|these|those|my|our) (?:exhibits?|documents?|files?|arguments?|clauses?|sections?)\b))\b`,
      String.raw`block (?:off |out )?(?:⟨d⟩|(?:(?:my|the|some|an?|this|next|all|\d+) )?(?:time|day|hours?|morning|afternoon|week|calendar|today|tomorrow|(?:mon|tues|wednes|thurs|fri|satur|sun)day)\b)`,
      String.raw`(?:call|meet)$|set up\b.{0,24}\b(?:call|meeting|time|consult(?:ation)?|zoom|lunch|coffee|deposition|appointment)\b|mark (?:my|the|our) calendars?\b`,
      String.raw`(?:call|meet|ring|phone|see)(?: up)?(?: with)? (?:⟨[pcm]⟩|with\b)|(?:add|put)\b.{0,60}\b(?:calendar|on my schedule)\b`,
      String.raw`(?:find|get) (?:a |some )?time\b(?! (?:limits?|bars?|frames?|periods?|lines?|sheets?|entr(?:y|ies)|shares?|records?|off|served)\b)`,
      String.raw`remind (?:me|us)\b(?! (?:what|how|why|who|whom|whose|which|when|where|if|whether|again|the|of|about the (?:rules?|elements?|standards?|tests?|law|difference|definition|holding))\b)`,
      String.raw`⟨t⟩ (?:with )?⟨[pc]⟩`,
    ].join("|"),
  ),
  rule("event", String.raw`(?:zoom|lunch|coffee|meeting|call|consult(?:ation)?|deposition|hearing)\b(?! (?:is|was|were|went|got|has|had|will|notice|date|transcript)\b).{0,60}⟨d⟩`, { aside: true }),
  rule(
    "message",
    [
      String.raw`(?:email|e-mail|message|text|⟨a⟩)$`,
      String.raw`(?:email|e-mail|message|text)${AS_A_THING} (?:⟨[pcma]⟩|to\b|(?!me?\b|us?\b)\p{L})`,
      String.raw`(?:reply|respond|write back) to (?!(?:(?:the|a|an|their|our|this|that|her|his|⟨[pc]⟩(?:'s)?) )?(?:[\p{L}-]+ )?${PAPERS}\b)`,
      String.raw`(?:tell|notify|remind|ping|slack|follow up with|write to|let) (?:⟨[pcma]⟩|to\b|(?!me?\b|us?\b)\p{L})|update (?:⟨[pcm]⟩|(?:the|my|our) (?:client|team|partner|clients)\b)`,
      String.raw`⟨a⟩${AS_A_THING} (?:⟨[pc]⟩|(?!(?:me|us|has|does|doesn't|isn't)\b)\p{L})`,
      String.raw`(?:send|write|draft|compose|prepare|shoot)\b(?: (?:⟨[pc]⟩|a|an|the|this|another|short|quick|follow-?up|brief|polite|firm|to|out)){0,5} (?:email|e-mail|message|text|note|reply|response|(?:follow-?up|update)(?! (?:letter|memo|motion|brief|agreement))|⟨a⟩)\b(?! (?:polic(?:y|ies)|message|retention|template|brief|memo|chain|disclaimer|signature)\b| to (?:the |a |an |their |our |this )?(?:[\p{L}-]+ )?${PAPERS}\b)`,
      String.raw`(?:send|write|draft|compose)\b.{0,24}⟨a⟩(?! (?:polic(?:y|ies)|retention|templates?|chains?|disclaimers?|signatures?)\b)`,
      String.raw`(?:send|forward|share) (?:the |my |our |this |that |her |him |them )?(?:⟨f⟩.{0,24})?(?:to |with )?⟨[pc]⟩|(?:send|forward|share) (?:the |my |our |this )?⟨f⟩`,
      String.raw`(?:reply|respond|follow up)(?=$|[.,;:!]| (?!to\b))`,
    ].join("|"),
  ),
  rule(
    "review",
    [
      String.raw`(?:review(?! (?:of|standards?)\b)|redline|red-line|proofread|mark up|markup|critique|go over|look over|read(?: through| over)?|scan) (?:the |my |our |this |that |her |his |their |your |attached )*(?:⟨f⟩|(?:[\p{L}\d-]+ ){0,3}(?:document|file|contract|agreement|lease|letter|memo|brief|motion|complaint|filing|draft|nda|clause|terms|policy|will|deed)\b)`,
      String.raw`(?:review|redline|red-line|proofread|mark up|markup|critique|go over|look over|read(?: through| over)?|scan) (?:this|that|it|these|those)(?: (?:for|and|with|against|before|to|please)\b|[,.;:]|$)`,
      String.raw`review(?: (?:the|this|that|my|our|his|her|their|your|attached))*$`,
      String.raw`(?:find|list|flag|spot) (?:the |any |all )?(?:risks?|issues?|problems?|gaps?|deadlines?|red flags?)\b.{0,30}(?:⟨f⟩|\bin (?:this|it|these)\b)`,
    ].join("|"),
  ),
  // Written or not, what a document says is answered from it, its words checked: "Write a summary of ⟨f⟩" is "Summarize ⟨f⟩".
  rule(
    "ask",
    String.raw`(?!.*\b(?:in|as) an? (?:[\p{L}-]+ ){0,3}(?:e-?mail|message|letter|memo|⟨a⟩))(?:draft|write|prepare|create|generate|compose) (?:me |us )?(?:(?:a|an|the|another|short|quick|brief|plain|detailed|full|complete|simple|chronological|bulleted|[\p{L}\d]+-[\p{L}\d-]+) ){0,4}(?:(?:summary|overview|synopsis|digest|timeline|chronology) (?:of|from|for|on)\b.{0,60}?(?:⟨[mk]⟩|${A_DOCUMENT})|(?:list|table) of (?:the|every|all|each|any|key|important|main)\b.{0,40}? (?:in|from|under) ${A_DOCUMENT})`,
  ),
  rule(
    "draft",
    [
      String.raw`(?:draft|compose|create|generate|redraft|rewrite|write(?! (?:offs?|downs?)\b)|prepare(?! (?:me |us |myself |ourselves )?for\b))\b`,
      String.raw`send\b.{0,24}\b(?:letter|memo)\b|make (?:me )?(?:a|an) (?:letter|memo|motion|brief|contract|document|draft|outline)\b`,
      String.raw`(?:i|we) (?:need|want) (?:a|an) (?:letter|memo|motion|brief|contract|demand|complaint|answer|draft)\b|(?:reply|respond) to\b`,
    ].join("|"),
  ),
];

const QUESTION = /^(?:what|when|where|which|who|whom|whose|why|how|is|are|am|was|were|do|does|did|can|could|would|should|will|may|might|has|have|had|any|explain|summari[sz]e|compare|find|show|list|give|tell me|define|describe|remind (?:me|us) (?:what|how|why|who|whom|whose|which|when|where|if|whether|again|the|of|about))\b/;

/** One sentence of what was said, its polite opener gone. */
interface Said {
  /** As it was typed, a chip as `OBJ`. */
  raw: string;
  chips: readonly SmartChip[];
  /** In lower case, a chip as ⟨letter⟩: what the rules read. */
  text: string;
  /** It ends as a question does, and asks to be told something: "Can you draft an answer?" doesn't. */
  asking: boolean;
}

/** Where a sentence ends, and not after "Mr.", "Acme Inc." or an initial. */
const ENDS = /(?<=[.?!])(?<!\b(?:mr|mrs|ms|mx|dr|hon|prof|inc|corp|co|ltd|llc|jr|sr|esq|vs?|st|nos?|\p{L})\.)\s+|\n+/iu;

/** What was said, sentence by sentence. */
export function sentencesOf(s: Sentence): Said[] {
  let next = 0;
  return s.scan.split(ENDS).flatMap((piece) => {
    const chips = s.chips.slice(next, (next += piece.split(OBJ).length - 1)).map((c) => c.chip);
    const own = piece.replace(/[’‘]/g, "'").trim().replace(/^[-–—•*\d.)\s]+(?=\p{L}|\uFFFC)/u, "");
    const polite = POLITE.exec(own)?.[0] ?? "";
    const raw = own.slice(polite.length).trim();
    let i = 0;
    const text = fold(raw.replace(new RegExp(OBJ, "g"), () => `⟨${letterOf(chips[i++])}⟩`)).replace(/\s+/g, " ").trim();
    return text ? [{ raw, chips, text, asking: /\?["”')\]]*$/.test(text) && !REQUEST.test(polite) }] : [];
  });
}

/** Longer than this it is something to read, whatever it asks on the way. */
const SAID = 600;

/** Which function one sentence asks for, or null when it says nothing about it. */
function readOne(s: Said): { fn: FunctionId; aside: boolean } | null {
  if (conflictIn(s) !== null) return { fn: "conflicts", aside: false };
  for (const r of RULES) if ((!s.asking || r.asks) && r.says.test(s.text)) return { fn: r.fn, aside: r.aside === true };
  return QUESTION.test(s.text) || s.asking ? { fn: "ask", aside: false } : null;
}

/** Sentences looked at in a long text: its opening and its end, where what's wanted is said. */
const LOOKED_AT = 3;

/** The first sentence that asks for something to be made or done wins over a question beside it. */
function askedIn(s: Sentence, under: VerbId | null = null): FunctionId | null {
  const all = sentencesOf(s);
  const looked = all.length > LOOKED_AT * 2 ? [...all.slice(0, LOOKED_AT), ...all.slice(-LOOKED_AT)] : all;
  const read = looked.map(readOne).filter((r) => r !== null);
  // "Hearing Friday at 10. What do I file before then?" tells it something, then asks.
  const asks = read.some((r) => r.fn === "ask");
  const wanted = read.filter((r) => !(r.aside && asks) && (under === null || verbOf(r.fn) === under)).map((r) => r.fn);
  return wanted.find((fn) => fn !== "ask") ?? wanted[0] ?? null;
}

const NOTHING: readonly Span[] = [];
/** Words that mean the text beside them: "Answer this:", "Marcus wrote:", "Got the below from their counsel". */
const POINTS_AT_IT = /\b(?:this|that|these|those|it|below|above|following|attached|wrote|writes|said|says|sent|got|received)\b|:\s*$/im;

/**
 * The stretches pasted in that are a text to read here: what they ask, they ask of someone else. The person's own words
 * say what's wanted. When those say nothing, one paragraph may: what is dictated comes in as a paste too.
 */
export function quotedIn(s: Sentence): readonly Span[] {
  if (!s.pasted || s.pasted.length === 0) return NOTHING;
  const own = sentenceWithout(s, s.pasted);
  if (POINTS_AT_IT.test(own.scan) || askedIn(own) !== null) return s.pasted;
  const paragraph = ({ from, to }: Span) => to - from <= SAID && !s.scan.slice(from, to).trim().includes("\n");
  return s.pasted.filter((p) => !paragraph(p));
}

/** What the person says, without the texts pasted in to be read. */
export const spokenOf = (s: Sentence): Sentence => sentenceWithout(s, quotedIn(s));

/** A note to keep, whatever it says: "/remember Bellhaven pays late. Invoice them on the 1st." */
export const isNote = (s: Sentence): boolean => /^\s*\/remember\b/i.test(s.scan);

/** The words ask something outright: two cases in a question are still a question, not a brief to check. */
export function asksOutright(s: Sentence): boolean {
  const own = spokenOf(s);
  return own.scan.length <= SAID && sentencesOf(own).some((x) => QUESTION.test(x.text) || x.text.endsWith("?"));
}

/**
 * What the sentence asks for, or null when its words don't say. `under` keeps it among one verb's three (the person
 * chose the verb).
 */
export const askedFor = (s: Sentence, under: VerbId | null = null): FunctionId | null => (isNote(s) ? "ask" : askedIn(spokenOf(s), under));

/** What the box does with the sentence: what it asks for, else a question, or the first thing under the verb chosen. */
export const readFunction = (s: Sentence, under: VerbId | null = null): FunctionId => askedFor(s, under) ?? (under ? FIRST_UNDER[under] : "ask");

/** The one sentence that asks for this, or all of it when none does. */
export function sentenceFor(s: Sentence, fn: FunctionId): Sentence {
  const own = sentencesOf(s).find((x) => readOne(x)?.fn === fn);
  if (!own) return s;
  const chips: { at: number; chip: SmartChip }[] = [];
  for (let at = own.raw.indexOf(OBJ); at >= 0; at = own.raw.indexOf(OBJ, at + 1)) chips.push({ at, chip: own.chips[chips.length]! });
  return { scan: own.raw, chips };
}
