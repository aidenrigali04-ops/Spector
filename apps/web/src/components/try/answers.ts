import { fold, type Answer } from "@spector/core";
import { SITE_LINKS, TRIAL_NOTE } from "@/components/site/links";
import { DOCUMENT_ANSWERS } from "./data/answers";
import { CASE_FILE } from "./data/case-file";
import { docsFor } from "./data/docs";
import { TEXTS } from "./data/texts";
import { docText } from "./markup";
import { TRY, tryHref } from "./paths";
import type { Asked, CiteRow, Demo, Note, Said } from "./types";

/*
 * What Spector says in the sample firm. No model is called at /try: the answers were written ahead of time, each from
 * the documents its question names or attaches and from nothing else, which is all the real chat would have read. A
 * test holds every quote, name, date and amount in them to those documents (answers.test.ts). A question with no
 * recorded answer is told so, with the nearest ones that have one: the sample never makes one up.
 */

/** A case an answer quotes, and where it's printed: the book, the volume and its first page. */
export interface CaseRead {
  citation: string;
  name: string;
  at: readonly [book: string, volume: number, first: number];
  page: number;
}

export type Reply =
  | { form: "answer"; answer: Answer; cases?: readonly CaseRead[] }
  | { form: "text"; write: (d: Demo) => string }
  | { form: "check"; doc: string; rows: readonly CiteRow[] };

export interface Recorded {
  id: string;
  /** The sentence that asks for it. */
  ask: string;
  kind: "question" | "research" | "strategy" | "text" | "check";
  /** The documents it was written from: the question names or attaches every one of them. */
  reads: readonly string[];
  /** The case PDF is one of them. */
  file?: true;
  /** Never beside these: it says it hasn't read them. */
  without?: readonly string[];
  /** Whoever a text goes to: a person's or a client's id. */
  to?: string;
  /** What else the words have to say, read without the documents' own names. */
  when: readonly RegExp[];
  /** It also answers "review this", "what are the risks" and the like. */
  whole?: true;
  reply: Reply;
  next: readonly string[];
}

export const RECORDED: readonly Recorded[] = [...DOCUMENT_ANSWERS, ...TEXTS];
const BY_ID = new Map(RECORDED.map((r) => [r.id, r]));
export const recorded = (id: string): Recorded | null => BY_ID.get(id) ?? null;

/** What to ask about a document from its own page: the first recorded question about it alone. */
export const questionAbout = (doc: string): string | null => RECORDED.find((r) => !r.file && r.reads.length === 1 && r.reads[0] === doc)?.ask ?? null;

/** Offered where nothing nearer fits. */
const STARTERS = ["lease", "cites", "emailelena"] as const;

/** Three questions to ask next, none of which this chat has had: these, then the ones they lead to. */
export function nextOf(from: readonly string[], seen: ReadonlySet<string>): Recorded[] {
  const line = [...from];
  for (const id of line) for (const next of BY_ID.get(id)?.next ?? []) if (!line.includes(next)) line.push(next);
  return [...new Set([...line, ...STARTERS])].flatMap((id) => (seen.has(id) ? [] : (BY_ID.get(id) ?? []))).slice(0, 3);
}

// ---------------------------------------------------------------------------------------------------------------------
// Things people ask a firm that the chat has no way to know, and things they ask of Spector itself

interface Topic {
  when: RegExp;
  text: string;
  link: Note["link"];
}

const TOPICS: readonly Topic[] = [
  { when: /\b(?:overruled|good law|shepardi[sz]e|keycite|citator|still valid)\b/i, text: "Spector checks that a case is real, that the page is right and that the quote is word for word. It doesn’t say whether a case has been overruled, so use a citator for that.", link: null },
  { when: /\b(?:due|deadlines?|calendar|upcoming|coming up|(?:this|next) (?:week|month)|today|tomorrow)\b/i, text: "Chat can’t read your calendar yet. Every deadline, hearing and meeting is in Calendar.", link: { label: "Open Calendar", href: `${TRY}/calendar` } },
  { when: /\b(?:un)?paid\b|\b(?:owes?|owed|overdue|past due|outstanding|invoices?|trust account|unbilled)\b/i, text: "Chat can’t read your invoices yet. Invoices shows who has paid and who is late.", link: { label: "Open Invoices", href: `${TRY}/invoices` } },
  { when: /\b(?:signed|unsigned|signatures?|waiting on|agreements (?:are|still))\b/i, text: "Chat can’t read your agreements yet. Agreements shows who has signed and who hasn’t.", link: { label: "Open Agreements", href: `${TRY}/agreements` } },
  { when: /\b(?:(?:last|our|the) (?:call|meeting)|meeting notes|sett(?:le|ling|lement)|say about|said about)\b/i, text: "Chat can’t read your meeting notes yet. Notes from every call are in Meetings, and on the client’s page.", link: { label: "Open Meetings", href: `${TRY}/meetings` } },
  { when: /\b(?:send (?:it|this|that|them)|file (?:it|this|that))\b/i, text: "Spector writes it, and you send it. Nothing goes to a client, a court or the other side unless you do that yourself.", link: null },
  { when: /\b(?:private|privacy|secure|security|train(?:s|ed|ing)? (?:on|ai|your|a model)|who (?:can |else )?sees?|my data|our data)\b/i, text: "Nothing you type here leaves this browser tab. The security page says how a real firm’s work is kept.", link: { label: "Read about security", href: "/product/security" } },
  { when: /\b(?:price|pricing|costs?|trial|subscription|how much (?:is|does) (?:it|this|spector))\b/i, text: `A workspace of your own is ${TRIAL_NOTE}`, link: { label: "See pricing", href: SITE_LINKS.pricing } },
  { when: /^(?:now |please |can you )*(?:make (?:it|this|that) |shorter|longer|shorten|rewrite|rephrase|more formal|less formal|translate)\b/i, text: "The texts here were written ahead of time, so this sample can’t change them. In your own firm, say “make it shorter” and Spector writes it again.", link: null },
  { when: /^\W*(?:hi|hello|hey|thanks|thank you|ok|okay|great|cool|nice|test|testing)\b[\s!.?]*$/i, text: "Ask about any document in this sample firm. Type @ to name one, or start with one of these.", link: null },
  { when: /\b(?:what can (?:you|spector|i) do|who are you|how (?:do|does) (?:you|this|spector) work|are you (?:real|ai|a (?:bot|lawyer|human)))\b/i, text: "Spector answers from the documents you name or attach, researches the law, checks citations, and writes emails and letters for you to send. This is a sample firm, so its answers were written ahead of time.", link: null },
];

// ---------------------------------------------------------------------------------------------------------------------
// Which answer a question gets

/** Asks about a document as a whole. */
const WHOLE = /\b(?:review|read|look (?:over|at|through)|go (?:over|through)|summar\w+|sum up|overview|explain|tell me about|risks?|red flags?|concerns?|problems?|issues?|gaps?|wrong|missing|weak\w*|should (?:\S+ ){1,3}(?:know|watch|worry)|what(?:’s| is) in|what matters|says?|key (?:terms|points|dates)|any good|okay?)\b/i;
const OPENS_WHOLE = /^\W*(?:please |(?:can|could|would) you (?:please )?)?(?:review|read|look over|go over|summar\w+|sum up|explain)\b/i;
/** Points at the attached PDF. */
const THE_FILE = /\bmotion(?: to dismiss)?\b|\b(?:this|attached|their|coastline’s) (?:pdf|file|filing|document|case|brief|paper)\b|\b(?:it|this)\b/i;

/** The words with the documents' own names taken out: "Opposition brief" asks nothing about an opposition. */
function wordsOf(a: Asked): string {
  let said = a.question;
  for (const c of [...(a.chips ?? [])].reverse()) if (c.kind === "document") said = `${said.slice(0, c.at)} ${said.slice(c.at + c.label.length)}`;
  return said.replace(/'/g, "’").replace(/\s+/g, " ").trim();
}

const kindOf = (a: Asked): Recorded["kind"] => (a.check !== undefined ? "check" : a.writes ? "text" : (a.focus ?? "question"));

/** The documents this sentence itself names; a chat goes on holding the ones before it. */
const namedIn = (a: Asked): Set<string> => new Set((a.chips ?? []).flatMap((c) => (c.kind === "document" && c.id ? [c.id] : [])));
const heldBy = (a: Asked): Set<string> => new Set([...(a.reads ?? []).map((r) => r.id), ...(a.file ? [CASE_FILE.doc] : [])]);
const readBy = (r: Recorded): string[] => [...r.reads, ...(r.file ? [CASE_FILE.doc] : [])];
const goesTo = (r: Recorded, a: Asked): boolean => r.to !== undefined && (a.chips ?? []).some((c) => c.id === r.to);

/** The recorded answer these words and documents ask for: the one about the documents the sentence names, and no others. */
function recordedFor(a: Asked): Recorded | null {
  const [kind, words, held, named] = [kindOf(a), wordsOf(a), heldBy(a), namedIn(a)];
  if (a.file && THE_FILE.test(words)) named.add(CASE_FILE.doc);
  const [whole, opens] = [WHOLE.test(words), OPENS_WHOLE.test(words)];
  const fits = RECORDED.filter((r) => r.kind === kind && readBy(r).every((id) => held.has(id)) && !r.without?.some((id) => held.has(id)) && (r.to === undefined || goesTo(r, a))).flatMap((r) => {
    const said = r.when.every((w) => w.test(words));
    // One that's only for a whole document has no words of its own to go by.
    const asked = r.when.length > 0 ? said : r.whole !== true;
    if (!asked && !(r.whole && whole)) return [];
    const of = readBy(r);
    const names = of.filter((id) => named.has(id)).length;
    return [{ r, names, others: of.length - names, direct: opens ? r.whole === true : asked }];
  });
  fits.sort((x, y) => y.names - x.names || Number(y.direct) - Number(x.direct) || (x.names > 0 ? x.others - y.others : y.others - x.others));
  return fits[0]?.r ?? null;
}

const SMALL = new Set("non about against and answer any are ask build can check could cover did does draft email every for from get has have how into know letter message most need our review say says should summarize than that the their them they this was what when where which who will with would write you your".split(" "));
/** The words that say what a text is about. "The will" is one; "will" isn't. */
const contentOf = (text: string): Set<string> =>
  new Set(fold(text.replace(/\b(?:the|his|her|walter[’']s) will\b/gi, "testament greer")).split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2 && !SMALL.has(w)));
/** What a recorded answer says of a document, without its quotes. */
const answerWords = (r: Recorded): Set<string> => contentOf(r.reply.form === "answer" ? [r.reply.answer.bottomLine, ...r.reply.answer.why.map((w) => w.point), ...r.reply.answer.missing.map((m) => m.flag)].join(" ") : "");

/** The recorded answers nearest to a question: about its documents, for the same person, sharing its words, or saying them. */
function nearest(a: Asked): string[] {
  const [kind, held, named, said] = [kindOf(a), heldBy(a), namedIn(a), contentOf(a.question)];
  const shared = (words: Set<string>) => [...words].filter((w) => said.has(w)).length;
  return RECORDED.filter((r) => !r.without?.some((id) => held.has(id)))
    .map((r) => {
      const of = readBy(r);
      const near = 6 * of.filter((id) => named.has(id)).length + (goesTo(r, a) ? 6 : 0) + 4 * shared(contentOf(r.ask)) + 2 * shared(answerWords(r)) + 3 * of.filter((id) => held.has(id)).length;
      return { id: r.id, near: near && near + (r.kind !== kind ? 0 : kind === "text" ? 3 : 1) };
    })
    .filter((x) => x.near > 1)
    .sort((x, y) => y.near - x.near)
    .map((x) => x.id);
}

const note = (text: string, more: Partial<Note> = {}): Note => ({ text, near: STARTERS, link: null, signUp: false, ...more });

// ---------------------------------------------------------------------------------------------------------------------
// The documents as they stand: a visitor can edit them, and an answer about words that are gone is no answer

const textOf = (d: Demo, id: string): string | null => {
  // The PDF comes with the question itself. Nobody edits it, and deleting it from Docs takes nothing from the chat.
  if (id === CASE_FILE.doc) return firstTextOf(d.today, id) ?? null;
  const doc = d.docs.find((x) => x.id === id);
  return doc ? docText(doc.body) : null;
};

/** The documents as the sample came, by the day it was made for. */
const came = new Map<string, Map<string, string>>();
function firstTextOf(today: string, id: string): string | undefined {
  if (!came.has(today)) came.set(today, new Map(docsFor(today).map((x) => [x.id, docText(x.body)])));
  return came.get(today)!.get(id);
}

/** Every passage an answer quotes from its documents. */
export const quotesIn = (a: Answer): string[] => [...a.why, ...a.missing].flatMap(({ source }) => (source.kind === "document" ? [source.quote] : []));

/** Which of its documents holds a passage: where a quote opens. */
export const holderOf = (r: Recorded, quote: string, d: Demo): string => readBy(r).find((id) => textOf(d, id)?.includes(quote)) ?? readBy(r)[0] ?? CASE_FILE.doc;

/** The visitor has changed what this answer was written from. A quote elsewhere in the document may still stand. */
function isStale(r: Recorded, d: Demo): boolean {
  const now = readBy(r).map((id) => textOf(d, id));
  if (r.reply.form === "answer") return quotesIn(r.reply.answer).some((quote) => !now.some((text) => text?.includes(quote)));
  return readBy(r).some((id, i) => now[i] !== firstTextOf(d.today, id));
}

const CASE_CITED = /\b\d{1,4} (?:U\. ?S\.|S\. ?Ct\.|F\. ?(?:2d|3d|4th)|F\. ?Supp\.(?: ?[23]d)?) \d{1,5}\b/g;
export const citesCases = (d: Demo, id: string): boolean => (textOf(d, id)?.match(CASE_CITED) ?? []).length > 0;

/**
 * A recorded check against its brief as it stands: a case the visitor took out is gone from it, and a quote they put
 * right is verified. Null once the brief cites or quotes something the sample has no record of.
 */
export function checkNow(check: Extract<Reply, { form: "check" }>, d: Demo): { lead: string; rows: CiteRow[] } | null {
  const text = textOf(d, check.doc) ?? "";
  const says = (words: string | undefined) => words !== undefined && text.toLowerCase().includes(words.toLowerCase());
  const rows: CiteRow[] = [];
  for (const row of check.rows) {
    if (!text.includes(row.cite)) continue;
    if (row.wrote === undefined || says(row.wrote)) rows.push(row);
    else if (says(row.opinion)) rows.push({ cite: row.cite, status: "verified", says: ALL_MATCH });
    else return null;
  }
  if (rows.length === 0 || rows.length !== (text.match(CASE_CITED) ?? []).length) return null;
  const verified = rows.filter((r) => r.status === "verified").length;
  const left = rows.length - verified;
  return { lead: `${verified} of ${rows.length} ${rows.length === 1 ? "citation" : "citations"} verified.${left ? ` ${left} ${left === 1 ? "needs" : "need"} attention.` : ""}`, rows };
}
export const ALL_MATCH = "The case, the page and the quote all match.";

const changed = (r: Recorded, d: Demo): Note => {
  const doc = d.docs.find((x) => x.id === readBy(r)[0])?.title;
  return note(`${doc ?? "This document"} has changed since this answer was written, and the sample can’t read it again. In your own firm, Spector reads every document as it stands.`, { near: r.next, signUp: true });
};

function checkOf(a: Asked, d: Demo): Recorded | Note {
  const doc = a.check ? d.docs.find((x) => x.id === a.check) : undefined;
  const known = doc && RECORDED.find((r) => r.reply.form === "check" && r.reply.doc === doc.id);
  if (known?.reply.form === "check") return checkNow(known.reply, d) ? known : changed(known, d);
  const near = RECORDED.filter((r) => r.kind === "check").map((r) => r.id);
  if (doc && !citesCases(d, doc.id)) return note(`${doc.title} cites no cases, so there is nothing to check in it.`, { near });
  return note("This sample checks the citations in its own brief. The free citation checker looks up any case you give it.", { near, link: { label: "Check a citation free", href: SITE_LINKS.citations } });
}

/** What the sample answers: a recorded answer, or a note that says why there is none and what to ask instead. */
export function answerFor(a: Asked, d: Demo): Recorded | Note {
  const kind = kindOf(a);
  if (kind === "check") return checkOf(a, d);
  const known = recordedFor(a);
  // A question that names a document is about that document, whatever else its words could mean.
  const loose = kind === "question" && namedIn(a).size === 0;
  const topic = loose ? TOPICS.find((t) => t.when.test(wordsOf(a))) : undefined;
  if (topic && !(known && known.when.length > 0)) return note(topic.text, { link: topic.link });
  if (known) return isStale(known, d) ? changed(known, d) : known;
  const page = loose ? pageOf(a) : null;
  if (page) return page;
  const found = nearest(a);
  const near = found.length > 0 ? found : STARTERS;
  if (kind === "text") return note("The emails and letters in this sample were written ahead of time, and that isn’t one of them. In your own firm, Spector writes it from the documents you name.", { near, signUp: true });
  if (kind === "research") return note("This sample has one piece of research, and that isn’t it. In your own firm, Spector looks into any question of law.", { near: ["research"], signUp: true });
  if (kind === "strategy") return note("This sample has one strategy, built from two documents in the Coastline case. In your own firm, Spector builds one from the documents you name.", { near: ["strategy"], signUp: true });
  if (heldBy(a).size === 0 && found.length > 0) return note("This sample only has answers about its own documents. Type @ to name one. In your own firm, Spector would answer that question.", { near, signUp: true });
  return note("The answers in this sample were written ahead of time, and that question isn’t one of them. In your own firm, Spector would answer it.", { near, signUp: true });
}

/** "Who is Jordan Pike?" is a page of the firm's, not an answer. */
function pageOf(a: Asked): Note | null {
  if (heldBy(a).size > 0 || !/^\W*(?:who|what)(?:’s| is| are| was)\b|\btell me about\b|\b(?:status|update on|going on)\b/i.test(wordsOf(a))) return null;
  const chip = (a.chips ?? []).find((c) => c.id && !c.member && ["client", "matter", "person"].includes(c.kind));
  if (!chip) return null;
  const href = tryHref(chip.kind === "person" ? `/clients/people/${chip.id}` : `/${chip.kind}s/${chip.id}`);
  const where = href.startsWith(`${TRY}/matters/`) ? "matter" : "client";
  return note(`What the firm keeps on ${chip.label} is on the ${where}’s page.`, { near: nearest(a), link: { label: `Open the ${where}`, href } });
}

export const isNote = (found: Recorded | Note): found is Note => "text" in found;

/** What a question is told now, to keep with it. */
export function sayTo(a: Asked, d: Demo): Said {
  const found = answerFor(a, d);
  if (isNote(found)) return { form: "note", ...found };
  const { id, reply } = found;
  if (reply.form === "text") return { form: "text", id, text: reply.write(d) };
  // A check is only found where its brief can still be checked.
  if (reply.form === "check") return { form: "check", id, ...checkNow(reply, d)! };
  return { form: "answer", id };
}
