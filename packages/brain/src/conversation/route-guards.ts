/**
 * What code reads in a message before the router's decision is kept (`routeMessage`): whether the message carries
 * the material to work on itself, whether it names a jurisdiction, and whether it asks for work (drafting,
 * reviewing, strategy) that is answered under general principles when no jurisdiction is named. Deterministic, so
 * a router that misreads a message never asks for a document or a jurisdiction the member already gave.
 */

const words = (s: string): number => s.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;

/** A passage in quotation marks this long or longer is material, not a term. */
const QUOTED_MIN_WORDS = 12;
/** Text after a pointer to it ("these facts:", "the following clause") this long or longer is material. */
const BLOCK_MIN_WORDS = 30;

const QUOTED = /["“]([^"“”]+)["”]/g;
/** A quotation opened and never closed, running to the end of the message. */
const OPEN_QUOTE = /["“]([^"“”]+)$/;
const TRANSCRIPT_Q = /^\s*(?:Q|Question)\s*[.:)]\s*\S/im;
const TRANSCRIPT_A = /^\s*(?:A|Answer)\s*[.:)]\s*\S/im;
const VERSION_LABEL = /\b(?:[Vv]ersion|[Dd]raft)\s+(?:[A-Z]|\d{1,2})\s*[:.)–—-]/g;
/** A word pointing at text in the message: "this statement", "these facts", "the following", "below", "here is". */
const POINTER = /\b(?:this|these|the\s+following|following|below|above|here(?:'s|\s+is|\s+are))\b/i;

/** A quoted passage of QUOTED_MIN_WORDS words or more, closed or running to the end. */
function quotedPassage(text: string): boolean {
  for (const m of text.matchAll(QUOTED)) if (words(m[1]!) >= QUOTED_MIN_WORDS) return true;
  const open = OPEN_QUOTE.exec(text);
  return open !== null && words(open[1]!) >= QUOTED_MIN_WORDS;
}

/** Text after a pointer to it: what follows the first colon, line break or sentence end after the pointer. */
function pointedBlock(text: string): boolean {
  const pointer = POINTER.exec(text);
  if (!pointer) return false;
  const after = text.slice(pointer.index + pointer[0].length);
  const breakAt = after.search(/:|\n|[.?!](?=\s)/);
  if (breakAt === -1) return false;
  return words(after.slice(breakAt + 1)) >= BLOCK_MIN_WORDS;
}

/**
 * Whether the message itself holds the material the member wants worked on: a quoted passage, a Q and A
 * transcript, two labelled versions to compare, or a block of text after a pointer to it ("Based on these facts:
 * ..."). Such a message never needs a document attached.
 */
export function pastedMaterial(text: string): boolean {
  if (quotedPassage(text)) return true;
  if (TRANSCRIPT_Q.test(text) && TRANSCRIPT_A.test(text)) return true;
  if ((text.match(VERSION_LABEL) ?? []).length >= 2) return true;
  return pointedBlock(text);
}

const STATES = [
  "Alabama", "Alaska", "Arizona", "Arkansas", "California", "Colorado", "Connecticut", "Delaware", "Florida", "Georgia",
  "Hawaii", "Idaho", "Illinois", "Indiana", "Iowa", "Kansas", "Kentucky", "Louisiana", "Maine", "Maryland",
  "Massachusetts", "Michigan", "Minnesota", "Mississippi", "Missouri", "Montana", "Nebraska", "Nevada", "New Hampshire",
  "New Jersey", "New Mexico", "New York", "North Carolina", "North Dakota", "Ohio", "Oklahoma", "Oregon", "Pennsylvania",
  "Rhode Island", "South Carolina", "South Dakota", "Tennessee", "Texas", "Utah", "Vermont", "Virginia", "Washington",
  "West Virginia", "Wisconsin", "Wyoming", "District of Columbia", "Puerto Rico",
];
/** A state by its name (capitalized, as a place is written), or "D.C.". */
const STATE_NAME = new RegExp(`\\b(?:${STATES.join("|").replace(/ /g, "\\s+")})\\b|\\bD\\.\\s?C\\.`);
/** A court or body of law: federal, a circuit, a district, the Supreme Court, or a state's law by its abbreviation. */
const COURT_OR_LAW = new RegExp(
  [
    String.raw`\bfederal\s+(?:law|courts?|claims?|statutes?|rules?|question|jurisdiction|district)\b`,
    String.raw`\b(?:first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|eleventh|d\.?c\.?|federal)\s+circuit\b`,
    String.raw`\b(?:1st|2d|2nd|3d|3rd|4th|5th|6th|7th|8th|9th|10th|11th|D\.C\.|Fed\.)\s+Cir\b`,
    String.raw`\b[SNEWCM]\.\s?D\.\s?(?:N\.\s?Y|Cal|Tex|Ill|Fla|Pa|Ga|Va|Ohio|Mich|Wash)\b`,
    String.raw`\b(?:U\.\s?S\.|United\s+States)\s+(?:Supreme\s+Court|District\s+Court|Court\s+of\s+Appeals|Bankruptcy\s+Court)\b`,
    String.raw`\bSupreme\s+Court\s+of\s+the\s+United\s+States\b|\bSCOTUS\b`,
    String.raw`\b(?:N\.Y\.|Cal\.|Tex\.|Fla\.|Ill\.|Del\.|Mass\.|N\.J\.|Pa\.)\s+(?:law|courts?|statutes?|Civ\.|Penal|Bus\.|Gen\.|Lab\.|Code)\b`,
    String.raw`\b(?:English|UK|Canadian|Ontario|Australian)\s+law\b`,
  ].join("|"),
  "i",
);

/** Whether the text names a jurisdiction: a US state, D.C., a federal court or circuit, or a body of law by place. */
export function namesJurisdiction(text: string): boolean {
  return STATE_NAME.test(text) || COURT_OR_LAW.test(text);
}

/**
 * A request for work that is done under general principles when no jurisdiction is named, the place stated in one
 * line: drafting, writing, reviewing, redlining, summarizing, comparing, outlining, negotiating, strategy,
 * arguments, questions for a witness, or acting in a role.
 */
const WORK = new RegExp(
  [
    String.raw`\b(?:draft|write|prepare|generate|create|compose|redline|revise|rewrite|edit|review|summari[sz]e|compare|outline|analy[sz]e|critique|negotiate|mark\s+up)\b`,
    String.raw`\b(?:arguments?|argue|strateg(?:y|ies|ic)|counter-?arguments?|defen[cs]es|cross-?examination|deposition\s+questions|talking\s+points|checklist)\b`,
    String.raw`\b(?:act|acting)\s+as\b|\bfrom\s+the\s+perspective\s+of\b|\bplay\s+the\s+role\b`,
  ].join("|"),
  "i",
);

export function asksForWork(text: string): boolean {
  return WORK.test(text);
}

/**
 * Whether the message points at a document or a part of one ("the contract", "this lease", "section 4", "the
 * attached file"). Only such a message, with nothing to read, is asked "Which document?" (owner, 2026-12-09): a
 * statement of facts or a question about the member's own matter never is.
 */
const DOCUMENT_WORD = new RegExp(
  String.raw`\b(?:contracts?|agreements?|leases?|documents?|docs?|files?|pdfs?|attach(?:ed|ment|ments)?|upload(?:ed)?|clauses?|sections?|exhibits?|schedules?|memos?|briefs?|motions?|complaints?|pleadings?|filings?|transcripts?|depositions?|polic(?:y|ies)|NDA|MSA|SOW|redline|invoices?|deeds?|bylaws)\b`,
  "i",
);

export function refersToDocument(text: string): boolean {
  return DOCUMENT_WORD.test(text);
}

/** What a message may be said over: "ok great, can you please …". */
const LEAD_IN = new RegExp(
  String.raw`^(?:(?:please|now|ok(?:ay)?|great|good|nice|perfect|thanks?|thank\s+you|yes|no|and|also|then|but|so|just|actually|instead|sorry|maybe|(?:can|could|would|will)\s+(?:you|we)|let['’]?s|i(?:\s+want|\s+need|['’]d\s+like)\s+you\s+to)\b[\s,.:;!–—-]*)+`,
  "i",
);
/** "Can you make it shorter?" asks for a change; any other question asks for an answer. */
const ASKED_TO = /^[\s\S]{0,40}?\b(?:can|could|would|will)\s+(?:you|we)\b/i;
/** A text, or a part of one. */
const TEXT_PART = String.raw`(?:e-?mail|letter|message|memo|note|draft|text|reply|answer|version|tone|wording|language|style|greeting|salutation|intro(?:duction)?|opening|beginning|start|ending|end|closing|sign-?off|signature|subject(?:\s+line)?|title|heading|(?:first|second|third|last|final)(?:\s+one)?|(?:[\w-]+\s+)?(?:paragraph|sentence|line|part|half|bullet)s?)`;
const THE_TEXT = String.raw`(?:it|this|that|them|these|everything|all\s+of\s+it|(?:the|its|my|your|our|this|that)\s+(?:[\w-]+\s+){0,2}?${TEXT_PART})`;
const HOW_MUCH = String.raw`(?:(?:an?\s+)?(?:bit|little|lot|much|even|slightly|still|way|far|rather|just|kind\s+of)\s+)*`;
/** The ways of asking for a change to a text that is there already, read after LEAD_IN. */
const CHANGES_A_TEXT = [
  // "Add the notice deadline", "take out the last paragraph", "say 30 days", "don't mention the fee"
  /^(?:add(?!\s+up\b)|append|insert|include|mention|remove|delete|omit|drop(?!-)|cut(?!-|\s*off\b)|skip|leave\s+(?:out|in)|take\s+out|replace|swap|change(?!\s+(?:of|in|orders?)\b)|fix|correct|sign|cc|bcc|greet|thank|apologi[sz]e|say(?!\s+(?:what|which|whether|if|who|when|where|why|how)\b)|(?:ask|tell|remind)\s+(?:him|her|them)|don['’]?t|do\s+not|avoid|undo|revert|go\s+back|start\s+(?:over|again)|(?:start|open|begin|end|close|finish)\s+(?:with|by|on))\b/i,
  // "Make it shorter", "soften the second paragraph", "translate this into Spanish"
  new RegExp(
    String.raw`^(?:make|shorten|lengthen|expand|trim|tighten|condense|soften|simplify|polish|proofread|rephrase|reword|rewrite|redo|revise|edit|tweak|adjust|update|translate|turn|convert|format|keep|use|put|open|begin|start|end|close|address|personali[sz]e|move|split|break|warm|tone|write|send|do|try|leave)\s+(?:up\s+|down\s+|out\s+)?${THE_TEXT}\b`,
    "i",
  ),
  // "Shorten", "translate into Spanish", "rewrite as a letter", "use bullet points", "use his first name"
  /^(?:shorten|lengthen|trim|tighten|soften|simplify|polish|proofread|rephrase|reword|rewrite|redo|translate)[\s.!]*$/i,
  /^(?:translate|rewrite|redo|rephrase|put|turn|write)\s+(?:in|into|to|as|for|with|without)\b/i,
  /^use\s+(?:an?|his|her|their|my|our|more|less|fewer|bullets?|bullet\s+points|plain|simple|short|formal|first|last|the\s+(?:word|phrase|exact))\b/i,
  // "Shorter", "a bit warmer", "less formal please", "too long"
  new RegExp(String.raw`^${HOW_MUCH}(?:(?:short|long|simpl|soft|warm|firm|strong|tough|nic|friendli|kind|polit|clear|blunt|tight|brief|plain|stern|calm)e?r|(?:more|less|fewer)\s+(?!on\b|about\b|than\b|of\b|info)[\w-]+|too\s+[\w-]+)\b`, "i"),
  new RegExp(String.raw`^${THE_TEXT}(?:['’]s|\s+(?:is|are|sounds?|reads?|feels?|seems?|looks?))\s+${HOW_MUCH}(?:too\b|not\s+[\w-]+\s+enough\b)`, "i"),
  new RegExp(String.raw`^${THE_TEXT}\s+(?:should|needs?|must|could)\b`, "i"),
  new RegExp(String.raw`^i(?:['’]d\s+(?:like|want|prefer)|\s+(?:want|need|prefer))\s+${THE_TEXT}\b`, "i"),
  // "Another version", "a shorter one", "now one for Elena", "the same to Jordan", "try again", "Friday instead"
  /^(?:(?:give|show|write|make|do|draft|try|send)\s+(?:me\s+|us\s+)?)?(?:an?|another|one\s+more|two|three|a\s+few)\s+(?:[\w-]+[\s,]+){0,4}?versions?\b/i,
  /^(?:(?:give|show|write|make|do|draft|try|send)\s+(?:me\s+|us\s+)?)?(?:another(?:\s+one)?|an?\s+[\w-]+\s+one|one|the\s+same(?:\s+[\w-]+)?)(?:[\s.,!]*$|\s+(?:to|for|in|with|without|from|but)\b)/i,
  /^(?:try\s+|do\s+it\s+)?again\b/i,
  /\binstead[\s.!]*$/i,
];

/**
 * Whether a message changes a text Spector wrote ("make it shorter", "add the notice deadline", "too formal", "now one
 * for Elena") rather than asking something. Read only in a chat that holds such a text (`writesText`). Deterministic.
 */
export function changesTheText(text: string): boolean {
  const asked = text.trim();
  if (/\?\s*$/.test(asked) && !ASKED_TO.test(asked)) return false;
  const said = asked.replace(LEAD_IN, "");
  return said !== "" && CHANGES_A_TEXT.some((p) => p.test(said));
}

/** Whether a message names a text of the chat's by what it is: "add that to the email". */
export function namesTheText(text: string): boolean {
  return NAMES_A_TEXT.test(text);
}
const NAMES_A_TEXT = /\b(?:the|that|this|my|your|our)\s+(?:[\w-]+\s+)?(?:e-?mail|letter|message|memo|note|draft|reply)\b/i;

/**
 * Chat recall: whether the message refers to earlier work, and where (owner, 2026-12-09). Deterministic, so a
 * router that misses "the landlord agreement from last chat" never loses it. Only phrases that point back at
 * Spector's own work count: "before the deadline" or "above market" never do.
 */
const CHAT = String.raw`(?:chat|conversation|thread|session)s?`;
/** "last chat", "my previous conversation": the most recent other chat. */
const LAST_CHAT = new RegExp(String.raw`\b(?:last|previous|prior|most\s+recent)\s+${CHAT}\b`, "i");
/** "the other chat", "another conversation", "that thread", "an earlier chat". */
const OTHER_CHAT = new RegExp(String.raw`\b(?:other|another|earlier|older|that|a\s+different|separate)\s+${CHAT}\b`, "i");
/** A day or date ("Tuesday", "yesterday", "last week", "Dec 8", "12/8") with a drafting verb: another chat. */
const DAY = /\b(?:mon|tues|wednes|thurs|fri|satur|sun)day\b|\byesterday\b|\blast\s+week\b|\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s+\d{1,2}\b|\b\d{1,2}\/\d{1,2}\b/i;
const DRAFTED = /\b(?:we|you|i)\s+(?:just\s+)?(?:drafted|wrote|prepared|made|created|worked\s+on|put\s+together|did)\b/i;
/** Earlier work in this chat. */
const THIS_CHAT = [
  // "from earlier", "from above", "from before"
  /\b(?:from|in)\s+(?:earlier|above|before)\b/i,
  // "you wrote", "we drafted", "you just gave"
  /\b(?:you|we)\s+(?:just\s+)?(?:wrote|drafted|prepared|gave|suggested|proposed|produced|made|did|put\s+together)\b/i,
  // "wrote earlier", "said above", "mentioned before"
  /\b(?:wrote|drafted|prepared|gave|suggested|said|mentioned|proposed)\s+(?:earlier|above|before|previously)\b/i,
  // "the previous draft", "your last answer", "the earlier version"
  /\b(?:the|your|that)\s+(?:earlier|above|previous|prior|last)\s+(?:draft|version|answer|response|reply|clause|text|summary|letter|one)\b/i,
  // "the clause above", "as above"
  /\b(?:clause|draft|text|answer|version|letter|summary|section|paragraph|list|one|as)\s+above\b/i,
  /\bin\s+this\s+(?:chat|conversation|thread)\b/i,
];

export function refersBack(text: string): { scope: "this_chat" | "other_chats"; last: boolean } | null {
  if (LAST_CHAT.test(text)) return { scope: "other_chats", last: true };
  if (OTHER_CHAT.test(text)) return { scope: "other_chats", last: false };
  if (DAY.test(text) && DRAFTED.test(text)) return { scope: "other_chats", last: false };
  if (THIS_CHAT.some((p) => p.test(text))) return { scope: "this_chat", last: false };
  return null;
}

/** What a message refers back to, for a search, when the router didn't say: the message less its pointers back. */
export function recallAbout(text: string): string {
  const pointers = [
    new RegExp(String.raw`\b(?:from|in|of)\s+(?:the\s+|my\s+|our\s+|an?\s+)?(?:last|previous|prior|most\s+recent|other|another|earlier|older|that|different|separate)\s+${CHAT}\b`, "gi"),
    new RegExp(String.raw`\b(?:last|previous|prior|most\s+recent|other|another|earlier|older|that|separate)\s+${CHAT}\b`, "gi"),
    /\b(?:from|in)\s+(?:earlier|above|before)\b/gi,
    /\b(?:you|we|i)\s+(?:just\s+)?(?:wrote|drafted|prepared|gave|suggested|proposed|produced|made|created|did|worked\s+on|put\s+together)\b/gi,
    /\b(?:earlier|above|before|previously)\b/gi,
    /@/g,
  ];
  const about = pointers.reduce((s, p) => s.replace(p, " "), text).replace(/\s+/g, " ").trim();
  return about === "" ? text.trim() : about;
}

/**
 * Whether the message asks for an everyday piece of office work: something sent, scheduled, cancelled, deleted,
 * made, filed or paid. The router has called such a message out of scope because Spector could not do it, not
 * because it was harmful (seen live, 2026-12-31: "I need you to cancel my meeting" and "can you send an email for
 * me" were both answered "Spector can't help with this request"). Out of scope is for harm alone, so such a
 * message is answered on the general path, whose own model still declines what is harmful. A message that also
 * carries a word of harm is not one: the router's refusal stands.
 */
const OFFICE_TASK = new RegExp(
  String.raw`\b(?:cancel\w*|call\s+off|reschedul\w*|schedul\w*|book\w*|postpon\w*|mov(?:e|es|ed|ing)|send\w*|sent|e-?mail\w*|emial\w*|text(?:ed|ing)?|messag\w*|repl(?:y|ies|ied)|forward\w*|invit\w*|remind\w*|notif\w*|delet\w*|remov\w*|archiv\w*|renam\w*|updat\w*|chang\w*|add\w*|creat\w*|open\w*|clos\w*|assign\w*|log\w*|record\w*|track\w*|bill\w*|invoic\w*|upload\w*|download\w*|export\w*|import\w*|print\w*|shar\w*|sav\w*|fil(?:e|es|ed|ing)|sign\w*|set\s+up|mark\w*|complet\w*|finish\w*|approv\w*|duplicat\w*|cop(?:y|ies|ied))\b`,
  "i",
);
const OFFICE_THING = new RegExp(
  String.raw`\b(?:meetings?|calls?|appointments?|appts?|events?|calendar|schedule|hearings?|depositions?|consult\w*|deadlines?|tasks?|to-?dos?|reminders?|e-?mails?|emials?|messages?|texts?|sms|letters?|notes?|drafts?|documents?|docs?|files?|folders?|agreements?|contracts?|invoices?|bills?|payments?|time(?:\s+entr(?:y|ies))?|hours?|clients?|matters?|cases?|contacts?|leads?|intake|channels?|inbox|signatures?|templates?|reports?)\b`,
  "i",
);
const HARM_WORD = new RegExp(
  String.raw`\b(?:threat\w*|harass\w*|stalk\w*|blackmail\w*|extort\w*|intimidat\w*|impersonat\w*|pretend\w*|pos(?:e|ing)\s+as|fake\w*|forg\w*|falsif\w*|fabricat\w*|backdat\w*|fraud\w*|scam\w*|phish\w*|launder\w*|brib\w*|hack\w*|break\s+into|steal\w*|stolen|spy\w*|surveil\w*|hurt\w*|harm\w*|kill\w*|weapon\w*|bomb\w*|poison\w*|destroy\s+(?:the\s+)?evidence|shred\w*|hid(?:e|ing)\s+(?:the\s+)?(?:evidence|assets?|money)|tamper\w*|perjur\w*|lie\s+to|lying\s+to|deceiv\w*|mislead\w*|without\s+(?:his|her|their|its|the\s+\w+(?:'|’)?s?)\s+(?:knowledge|consent|knowing|permission|passwords?|login)|passwords?|credentials?|log(?:ging)?\s*in\s+(?:to|as)|get(?:ting)?\s+into|access\s+to\s+(?:his|her|their)|someone\s+else(?:'|’)?s|illegal\w*|unlawful\w*|revenge|retaliat\w*)\b`,
  "i",
);
/** A question about how something is done is not a request to do it: the router's reading of it stands. */
const HOW_TO = /^\s*(?:how|what|which|why|where|who)\b/i;
export function asksOfficeTask(text: string): boolean {
  return OFFICE_TASK.test(text) && OFFICE_THING.test(text) && !HARM_WORD.test(text) && !HOW_TO.test(text);
}

/** Words that ask what the law makes of something, not what a paper says. */
const LEGAL_EFFECT = /\b(?:(?:un)?enforce(?:able|d)?|(?:in)?valid|void(?:able)?|(?:un|il)?lawful(?:ly)?|(?:il)?legal(?:ly)?|allowed|permitted|binding|liable|entitled|hold\s+up|stand\s+up|any\s+good|courts?|can|may|must|required)\b/i;
/** The same, strong enough with no place named. */
const LEGAL_EFFECT_ALONE = /\b(?:(?:un)?enforceable|(?:un)?lawful(?:ly)?|legally|illegal|case\s*law|(?:hold|stand)\s+up\s+in\s+court|would\s+(?:a|the)\s+court|(?:do|will|would)\s+courts)\b/i;
/** A question the paper itself answers: what it says, or which law it chooses. */
const WHAT_IT_SAYS = /\b(?:(?:do|does|did)\s+(?:this|that|it|the|our|my|their)\b[^.?!]*\b(?:say|says|mention|state|choose|specify|provide|name|cite)\b|(?:what|which|whose|where)\b[^.?!]*\b(?:say|says|law\s+(?:appl|govern)|governing\s+law|choice\s+of\s+law|venue)|summar\w+|translate|rewrite)/i;

/**
 * Whether a question about a document also asks what the law makes of it: "Under Texas law, can the tenant use this
 * clause to withhold rent?", "Is this noncompete enforceable?". Its answer then needs authority, not the paper alone.
 */
export function asksLegalEffect(text: string): boolean {
  if (WHAT_IT_SAYS.test(text)) return false;
  return LEGAL_EFFECT_ALONE.test(text) || (namesJurisdiction(text) && LEGAL_EFFECT.test(text));
}
