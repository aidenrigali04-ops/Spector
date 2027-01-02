import "server-only";
import {
  ALL_DAY,
  findHandOn,
  proposeAgreementChanges,
  proposeCancellations,
  proposeChanges,
  proposeDocumentEdits,
  changeNoteFor,
  proposeFieldChanges,
  proposeMessageDrafts,
  type MessageChannel,
  type ChangeableRecord,
  type ChangeableAgreement,
  type EditableDocument,
  type MovableEvent,
  type StructuredModel,
} from "@spector/brain";
import {
  checkProperty,
  spelledOut,
  CLIENT_STATUSES,
  DEFAULT_CLIENT_QUERY,
  DEFAULT_MATTER_QUERY,
  FEE_TERMS,
  MAX_CHANGE_PROPOSALS,
  NO_SEARCH,
  searchWords,
  zonedParts,
  zonedTime,
  type ChangeProposal,
} from "@spector/core";
import { bodyText, plainPassage, timesInDocument } from "@spector/core/docs";
import { timesInBody } from "@spector/core/agreements";
import { runAgreementAction } from "@/server/agreements/run";
import type { AgreementDetail, AgreementRow } from "@/server/agreements/queries";
import { calendarPreferences } from "@/server/calendar/preferences";
import { searchEvents, type FoundEvent } from "@/server/calendar/search";
import { clientFacets, listClients, type ClientRow } from "@/server/crm/clients";
import { getMatterRecord } from "@/server/crm/matter-record";
import { listMatters, type MatterRow } from "@/server/crm/matters";
import { getDocumentOn, listRecentDocumentsOn, type EditorDoc } from "@/server/docs/queries";
import { CAN_POST, NAME } from "@/server/messages/names";
import { firmMembers } from "@/server/crm/members";
import { alreadyOn, cardsFor, templatesFor, type HandOnContext } from "@/server/docs/hand-on";
import { changeLines, changeTitle, changeWaits } from "@/lib/change-copy";
import { asViewer, rows } from "@/server/sql";

/*
 * The changes a member asks for in chat, as proposals to confirm (chat actions, slice 2; owner, 2026-12-27: every
 * change is confirmed before it is made). Here: moving an event. The events it could be are found as the signed-in
 * member (row-level security decides what there is to find); one model call says which moves and to when; code
 * keeps only a move of an event it found. Nothing here changes a record: the card's Confirm does, through the
 * calendar's own `moveEvent`, with its checks.
 */

/**
 * Which of the records found may be given to a model: none of a client who declined AI use (`withoutClientsWhoDeclinedAi`,
 * server/ai/consent.ts). Asked of everything found here before a model is called; when it can't be told, nothing is proposed.
 */
export type Allowed = <T>(found: readonly T[], of: (record: T) => { id: string; says: string }) => Promise<T[]>;

/** The words that ask for an event to move. Without one, nothing is looked up and no model is called. */
const MOVES = /\b(reschedul\w*|mov(?:e|es|ed|ing)|push(?:ed|ing)?|postpon\w*|shift\w*|delay\w*|bump\w*|bring\s+forward|pull\s+(?:forward|up|in)|slide|swap\w*|change\s+the\s+(?:time|date|day))\b/i;
/**
 * A move asked for without one of those verbs ("can we do the Tim call Friday instead", "make my 3 pm with Bellhaven
 * 4 pm"; owner, 2026-12-30: every way of asking has to reach a card): something on a calendar, a day or a time, and
 * a word that changes it. A question about the calendar, and a request for a new event, are neither.
 */
const EVENT_WORDS = /\b(calls?|meetings?|appointments?|appts?|events?|depositions?|depos?|hearings?|consult\w*|sessions?|conferences?|mediations?|arbitrations?|interviews?|lunch\w*|dinners?|coffees?|check-?ins?|stand-?ups?|sync|catch-?ups?|closings?|signings?|walk-?throughs?|prep|intake)\b|\b\d{1,2}(?::\d{2})?\s*(?:a\.?m\.?|p\.?m\.?)(?=\s+(?:with|on|for)\b)/i;
const WHEN_WORDS = /\b(?:mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|sat(?:ur)?|sun)(?:day)?s?\b|\b(?:today|tomorrow|tonight|next\s+week|noon|midday|midnight|morning|afternoon|evening)\b|\b\d{1,2}(?::\d{2})?\s*(?:a\.?m\.?|p\.?m\.?)(?!\w)|\b\d{1,2}:\d{2}\b|\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+\d{1,2}\b|\b\d{1,2}\/\d{1,2}\b|\b(?:an?|one|two|three|half\s+an|\d+)\s+(?:hours?|days?|weeks?|minutes?)\s+(?:later|earlier|sooner)\b|\b(?:earlier|later|sooner)\b/i;
const RETIMES = /\b(instead|chang\w*|make|switch\w*|set|put|do|hold|have|needs?\s+to\s+(?:be|happen|start)|should\s+(?:be|start)|has\s+to\s+be|must\s+be|can(?:'|’)?t\s+(?:do|make)|cannot\s+(?:do|make)|start\w*|begin\w*)\b|→|->/i;
const ASKS_ABOUT = /^\s*(?:when|what|what(?:'|’)?s|who|whom|where|which|why|how|do\s+i|do\s+we|does|did|is|are|am|have\s+i|have\s+we|has|show|list|tell\s+me|remind\s+me)\b/i;
const NEW_EVENT = /\b(set\s+up|schedul\w*|book\w*|creat\w*|add\w*|new|arrang\w*|block\w*)\b/i;
export const asksToMove = (question: string): boolean =>
  MOVES.test(question) || (EVENT_WORDS.test(question) && WHEN_WORDS.test(question) && RETIMES.test(question) && !ASKS_ABOUT.test(question) && !NEW_EVENT.test(question.replace(/\breschedul\w*/gi, "")));

/**
 * The words that ask for an event to be cancelled, however it is put (owner, 2026-12-31: "cancel a meeting for me"
 * was answered as a request Spector can't help with). With a word for something on a calendar, and not a question
 * about one ("is the Tim call cancelled?"), the events are looked up.
 */
const CANCELS =
  /\b(cancel\w*|call(?:ed|ing)?\s+off|scrap\w*|scratch\w*|delet\w*|remov\w*|drop(?:ped|ping)?|clear\w*|kill\w*|axe[ds]?|nix\w*|ditch\w*|get\s+rid\s+of|off\s+(?:of\s+)?(?:my|the|our)\s+(?:calendar|schedule|diary)|(?:not|no\s+longer)\s+(?:happening|needed|going\s+ahead|taking\s+place)|(?:isn|aren|won|doesn|don)(?:'|’)?t\s+(?:happening|needed|happen|be\s+happening|be\s+needed|need(?:ed)?|going\s+ahead|go\s+ahead)|do\s+not\s+need|no\s+longer\s+need|won(?:'|’)?t\s+(?:be\s+able\s+to\s+)?(?:make|attend))\b/i;
const CALENDAR_WORDS = /\b(calendar|schedule|diary)\b/i;
/** A request put as a question ("is it possible to cancel…", "are you able to…") is still a request. */
const POLITE = /^\s*(?:is\s+it\s+possible|is\s+there\s+(?:a|any)\s+way|are\s+you\s+able|do\s+you\s+mind|would\s+you\s+mind)\b/i;
export const asksToCancel = (question: string): boolean =>
  CANCELS.test(question) && (EVENT_WORDS.test(question) || CALENDAR_WORDS.test(question)) && (!ASKS_ABOUT.test(question) || POLITE.test(question));
/** Words that ask for a cancellation, and so name no event. */
const CANCEL_PLAIN = new Set("cancel cancels cancelled canceled cancelling canceling cancellation off scrap scratch delete deleted remove removed drop dropped clear kill nix ditch rid take taken longer happening needed need ahead possible able mind everything all both schedule diary attend make".split(" "));

/** Words that find nothing worth finding. */
const PLAIN = new Set(
  "the and for with from that this these those what when where can could would should will please reschedule rescheduled move moved moving push pushed postpone shift delay bump bring forward change time date day meeting call event appointment calendar next week today tomorrow monday tuesday wednesday thursday friday saturday sunday morning afternoon evening noon until back later earlier our his her their your mine instead make switch swap slide pull put hold have has need needs must start starts begin now not cannot does did are was were its also just then than them into onto".split(" "),
);
const WORDS_MAX = 4;
const EVENTS_MAX = 30;

/** The words of a question that could name an event: "tim", "bellhaven". */
export function findingWords(question: string): string[] {
  return searchWords(question)
    .filter((w) => w.length >= 3 && !PLAIN.has(w) && !/^\d/.test(w) && !(CANCEL_PLAIN.has(w) && asksToCancel(question)))
    .slice(0, WORDS_MAX);
}

/**
 * An event chat may propose to move: timed or all day, and not a deadline (a deadline's date is confirmed on the
 * calendar). A repeating event is found at its next time, and only that one moves (owner, 2026-12-30).
 */
const movable = (e: FoundEvent): boolean =>
  e.kind !== "deadline" && e.review === null && (e.allDay ? e.startDate !== null && e.endDate !== null : e.startsAt !== null && e.endsAt !== null) && ((e.seriesId === null && e.repeats === null) || e.occurrence !== null);

const clock = (iso: string, zone: string) => {
  const p = zonedParts(new Date(iso), zone);
  return `${p.date} ${p.time}`;
};

type Found = FoundEvent;
const DAY_MS = 86_400_000;
const addDays = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);

/** The coming events the question could mean: those its words find first, then the member's own. */
export async function movableEvents(question: string): Promise<{ event: Found; found: string }[]> {
  const out = new Map<string, { event: Found; found: string }>();
  const add = (events: FoundEvent[], found: string) => {
    for (const e of events) if (out.size < EVENTS_MAX && movable(e) && !out.has(e.id)) out.set(e.id, { event: e, found });
  };
  for (const word of findingWords(question)) add((await searchEvents({ ...NO_SEARCH, q: word })).upcoming, `matches "${word}"`);
  add((await searchEvents({ ...NO_SEARCH, calendar: "me" })).upcoming, "on your calendar");
  return [...out.values()];
}

/** A proposed move as instants, or null when it is no change or ends before it starts. */
export function moveOf(event: Found, move: { date: string; time: string; endTime: string | null }, zone: string): Extract<ChangeProposal, { kind: "move_event" }> | null {
  const one = event.occurrence !== null && (event.seriesId !== null || event.repeats !== null) ? { at: event.occurrence, ...(event.repeats ? { repeats: event.repeats.slice(0, 200) } : {}) } : {};
  if (event.allDay) {
    if (event.startDate === null || event.endDate === null || move.date === event.startDate) return null;
    const days = Math.max(1, Math.round((Date.parse(`${event.endDate}T00:00:00Z`) - Date.parse(`${event.startDate}T00:00:00Z`)) / DAY_MS));
    return { kind: "move_event", eventId: event.id, title: event.title.slice(0, 300), from: { startDate: event.startDate, endDate: event.endDate }, to: { startDate: move.date, endDate: addDays(move.date, days) }, ...one };
  }
  if (event.startsAt === null || event.endsAt === null) return null;
  const startsAt = zonedTime(move.date, move.time, zone);
  const length = Date.parse(event.endsAt) - Date.parse(event.startsAt);
  const endsAt = move.endTime ? zonedTime(move.date, move.endTime, zone) : new Date(Date.parse(startsAt) + length).toISOString();
  const from = { startsAt: new Date(event.startsAt).toISOString(), endsAt: new Date(event.endsAt).toISOString() };
  if (Number.isNaN(Date.parse(startsAt)) || Number.isNaN(Date.parse(endsAt)) || Date.parse(endsAt) <= Date.parse(startsAt)) return null;
  if (startsAt === from.startsAt && endsAt === from.endsAt) return null;
  return { kind: "move_event", eventId: event.id, title: event.title.slice(0, 300), from, to: { startsAt, endsAt }, ...one };
}

/** The events as a proposer reads them, on the clock the member's calendar shows, and that clock's now. */
async function asRead(found: readonly { event: Found; found: string }[], zone: string | null, now: Date): Promise<{ events: MovableEvent[]; timeZone: string; nowText: string }> {
  const own = await calendarPreferences().then(
    (p) => p.timeZone,
    () => null,
  );
  const timeZone = own ?? zone ?? "UTC";
  const events: MovableEvent[] = found.map(({ event, found: how }) => ({
    id: event.id,
    title: event.title,
    kind: `${event.kind.replaceAll("_", " ")}${event.repeats ? `, repeats ${event.repeats.toLowerCase()}` : ""}`,
    starts: event.allDay ? `${event.startDate} ${ALL_DAY}` : clock(event.startsAt!, timeZone),
    ends: event.allDay ? `${event.endDate} ${ALL_DAY}` : clock(event.endsAt!, timeZone),
    found: how,
  }));
  const today = new Intl.DateTimeFormat("en-US", { weekday: "long", timeZone }).format(now);
  return { events, timeZone, nowText: `${clock(now.toISOString(), timeZone)}, ${today}` };
}

/** An event to cancel, as its card holds it: where it is on the calendar now. */
export function cancelOf(event: Found): Extract<ChangeProposal, { kind: "cancel_event" }> | null {
  const one = event.occurrence !== null && (event.seriesId !== null || event.repeats !== null) ? { at: event.occurrence, ...(event.repeats ? { repeats: event.repeats.slice(0, 200) } : {}) } : {};
  const when = event.allDay
    ? event.startDate !== null && event.endDate !== null
      ? { startDate: event.startDate, endDate: event.endDate }
      : null
    : event.startsAt !== null && event.endsAt !== null
      ? { startsAt: new Date(event.startsAt).toISOString(), endsAt: new Date(event.endsAt).toISOString() }
      : null;
  return when ? { kind: "cancel_event", eventId: event.id, title: event.title.slice(0, 300), when, ...one } : null;
}

/** The cancellations to confirm under an answer. None unless the question asks for one and an event could be meant. */
async function proposedCancels(question: string, zone: string | null, model: StructuredModel, allowed: Allowed, now: Date): Promise<ChangeProposal[]> {
  if (!asksToCancel(question)) return [];
  const found = await allowed(await movableEvents(question), ({ event }) => ({ id: event.id, says: event.title }));
  if (found.length === 0) return [];
  const { events, nowText } = await asRead(found, zone, now);
  const ids = await proposeCancellations(question, events, nowText, model);
  const byId = new Map(found.map((f) => [f.event.id, f.event]));
  return ids.flatMap((id) => cancelOf(byId.get(id)!) ?? []);
}

/** The moves to confirm under an answer. None unless the question asks for one and an event could be meant. */
async function proposedMoves(question: string, zone: string | null, model: StructuredModel, allowed: Allowed, now: Date): Promise<ChangeProposal[]> {
  if (!asksToMove(question)) return [];
  const found = await allowed(await movableEvents(question), ({ event }) => ({ id: event.id, says: event.title }));
  if (found.length === 0) return [];
  // "At 11" is 11 on the clock the member's calendar shows: their own time zone when they set one, else the firm's
  // (seen live, 2026-12-28: a member on Pacific time asked for 11 and was offered 8, the firm being on Eastern).
  const own = await calendarPreferences().then(
    (p) => p.timeZone,
    () => null,
  );
  const timeZone = own ?? zone ?? "UTC";
  const events: MovableEvent[] = found.map(({ event, found: how }) => ({
    id: event.id,
    title: event.title,
    kind: `${event.kind.replaceAll("_", " ")}${event.repeats ? `, repeats ${event.repeats.toLowerCase()}` : ""}`,
    starts: event.allDay ? `${event.startDate} ${ALL_DAY}` : clock(event.startsAt!, timeZone),
    ends: event.allDay ? `${event.endDate} ${ALL_DAY}` : clock(event.endsAt!, timeZone),
    found: how,
  }));
  const today = new Intl.DateTimeFormat("en-US", { weekday: "long", timeZone }).format(now);
  const moves = await proposeChanges(question, events, `${clock(now.toISOString(), timeZone)}, ${today}`, model);
  const byId = new Map(found.map((f) => [f.event.id, f.event]));
  return moves.flatMap((m) => moveOf(byId.get(m.id)!, m, timeZone) ?? []);
}

/* ───────────────────────── words in a document, and a draft agreement ───────────────────────── */

/** The words that ask for a text to be changed, and the kinds of text. Without both, nothing is looked up. */
const EDITS = /\b(chang\w*|edit\w*|updat\w*|revis\w*|rewrit\w*|rewrote|reword\w*|rephras\w*|replac\w*|swap\w*|switch\w*|substitut\w*|fix\w*|correct\w*|amend\w*|add\w*|append\w*|insert\w*|put|remov\w*|delet\w*|strik\w*|cut|drop|take\s+out|renam\w*|retitl\w*|call|set|make|fill\w*|shorten\w*|tighten\w*|soften\w*|strengthen\w*|should\s+(?:say|read|be)|needs?\s+to\s+(?:say|read|be))\b/i;
const AGREEMENT_WORDS = /\b(agreements?|contracts?|engagement|retainers?|retention|nda|ndas|msa|msas|sow|sows|leases?|waivers?|consents?|releases?|addend\w+|amendments?)\b/i;
const DOCUMENT_WORDS = /\b(docs?|documents?|letters?|memos?|memorand\w+|briefs?|motions?|drafts?|complaints?|notices?|pleadings?|petitions?|affidavits?|declarations?|stipulations?|subpoenas?|statements?|reports?|proposals?|outlines?|checklists?|polic(?:y|ies)|templates?|wills?|deeds?|leases?)\b/i;
/** Old words and new ones, both in quotation marks: ‘change "thirty days" to "sixty days"’ names a text's words, whatever the text is called. */
const QUOTED_SWAP = /["“][^"”]{1,400}["”]\s*(?:to|with|for|into|by|→|->)\s*["“]/;
export const asksToEditAgreement = (question: string): boolean => EDITS.test(question) && AGREEMENT_WORDS.test(question);
export const asksToEditDocument = (question: string): boolean => EDITS.test(question) && (DOCUMENT_WORDS.test(question) || AGREEMENT_WORDS.test(question) || QUOTED_SWAP.test(question));

/** Words that name a kind of text or ask for a change, not a text. */
const EDIT_PLAIN = new Set(
  "change changes changed edit edits update updates revise rewrite reword rephrase replace swap switch substitute fix correct amend add adds append insert put remove delete strike cut drop take out rename retitle call set make fill shorten tighten soften strengthen should need needs lease leases petition affidavit declaration stipulation subpoena statement report proposal outline checklist policy template will deed msa sow release amendment doc docs document documents letter letters memo memos brief briefs motion motions draft drafts agreement agreements contract contracts clause clauses section sections paragraph paragraphs sentence sentences word words text title say says read reads instead into from with for the and that this our his her their your mine please can could would should will".split(" "),
);
const TEXTS_MAX = 3;
const TEXT_MAX = 24_000;

/** The words of a question that could name a document or an agreement: "bellhaven", "engagement". */
export function namingWords(question: string): string[] {
  return searchWords(question)
    .map((w) => w.replace(/['’]s$/, "")) // "Bellhaven's" is found as "bellhaven"
    .filter((w) => w.length >= 3 && !EDIT_PLAIN.has(w) && !PLAIN.has(w) && !/^[\d$]/.test(w))
    .slice(0, WORDS_MAX);
}

/** The documents the question could mean, as the member may edit them: found by its words, in its title or its text. */
export async function editableDocuments(question: string): Promise<EditorDoc[]> {
  return asViewer(async (q, viewer) => {
    const ids: string[] = [];
    for (const word of namingWords(question)) {
      const { docs } = await listRecentDocumentsOn(q, viewer, { q: word, client: null, matter: null, starred: false, owner: "anyone", sort: "modified", layout: "list" });
      for (const d of docs.slice(0, TEXTS_MAX)) if (!ids.includes(d.id)) ids.push(d.id);
    }
    const out: EditorDoc[] = [];
    for (const id of ids) {
      if (out.length === TEXTS_MAX) break;
      const doc = await getDocumentOn(q, viewer, id);
      if (doc && !doc.removed && doc.role === "editor") out.push(doc);
    }
    return out;
  });
}

async function proposedEdits(question: string, model: StructuredModel, allowed: Allowed): Promise<ChangeProposal[]> {
  if (!asksToEditDocument(question)) return [];
  const found = await allowed(await editableDocuments(question), (d) => ({ id: d.id, says: `${d.title}\n\n${bodyText(d.content)}` }));
  if (found.length === 0) return [];
  const docs: EditableDocument[] = found.map((d) => ({ id: d.id, title: d.title, text: bodyText(d.content).slice(0, TEXT_MAX) }));
  const byId = new Map(found.map((d) => [d.id, d]));
  const edits = await proposeDocumentEdits(question, docs, model);
  return edits.flatMap((e): ChangeProposal[] => {
    const doc = byId.get(e.id)!;
    // The words as the document holds them, in one run of text and once only: what Confirm will be able to mark.
    if (timesInDocument(doc.content, e.find) !== 1) return [];
    return [{ kind: "edit_document", documentId: doc.id, title: doc.title.slice(0, 300), find: e.find, replace: e.replace }];
  });
}

/** The draft agreements the question could mean: found by its words, drafts only (a sent agreement's text is fixed). */
export async function changeableAgreements(question: string): Promise<AgreementDetail[]> {
  const ids: string[] = [];
  for (const word of namingWords(question)) {
    const listed = await runAgreementAction("list_agreements", { status: "draft", q: word, limit: TEXTS_MAX }, "chat");
    if (!listed.ok) continue;
    for (const a of (listed.data as { agreements: AgreementRow[] }).agreements) if (!ids.includes(a.id)) ids.push(a.id);
  }
  const out: AgreementDetail[] = [];
  for (const id of ids.slice(0, TEXTS_MAX)) {
    const got = await runAgreementAction("get_agreement", { agreement_id: id }, "chat");
    if (got.ok && (got.data as AgreementDetail).status === "draft") out.push(got.data as AgreementDetail);
  }
  return out;
}

async function proposedAgreementChanges(question: string, model: StructuredModel, allowed: Allowed): Promise<ChangeProposal[]> {
  if (!asksToEditAgreement(question)) return [];
  const found = await allowed(await changeableAgreements(question), (a) => ({ id: a.id, says: [a.title, a.body_text, ...Object.values(a.variables)].join("\n\n") }));
  if (found.length === 0) return [];
  // Every variable the body uses, the unfilled ones as empty: filling one in is the commonest change asked for.
  const variablesOf = (a: AgreementDetail): Record<string, string> => ({ ...Object.fromEntries((a.usedVariables ?? []).map((k) => [k, ""])), ...a.variables });
  const drafts: ChangeableAgreement[] = found.map((a) => ({ id: a.id, title: a.title, text: a.body_text.slice(0, TEXT_MAX), variables: variablesOf(a) }));
  const byId = new Map(found.map((a) => [a.id, a]));
  const changes = await proposeAgreementChanges(question, drafts, model);
  return changes.flatMap((c): ChangeProposal[] => {
    const a = byId.get(c.id)!;
    // Words to replace: only where one run of the text holds them once, which is what Confirm can change.
    if (c.action === "replace_text") return timesInBody(a.content, c.find) === 1 ? [{ kind: "change_agreement", agreementId: a.id, title: a.title.slice(0, 300), change: { action: "replace_text", find: c.find, replace: c.replace } }] : [];
    const change =
      c.action === "rename"
        ? { action: "rename" as const, title: c.title }
        : c.action === "set_variable"
          ? { action: "set_variable" as const, key: c.key, value: c.value, was: a.variables[c.key]?.trim() ? a.variables[c.key]! : null }
          : { action: "add_text" as const, markup: c.markup, after: c.after };
    return [{ kind: "change_agreement", agreementId: a.id, title: a.title.slice(0, 300), change }];
  });
}

/* ───────────────────────── a field of a client or a matter (slice 3) ───────────────────────── */

/** The words that ask for a record's field to change, and the fields chat can change. Without both, nothing is looked up. */
const SETS = /\b(chang\w*|updat\w*|set|correct\w*|fix\w*|make|mark|switch\w*|replac\w*|renam\w*|assign\w*|reassign\w*|hand\w*\s+over)\b/i;
/** Ways of stating a new value that a question about the record can also use ("what's Bellhaven's new address?"): they count only outside a question. */
const STATES = /\b(add\w*|enter\w*|record\w*|put|use|sav\w*|mov(?:e|ed|es|ing)|advanc\w*|new|is\s+now|are\s+now|should\s+be|needs?\s+to\s+be|has\s+(?:a\s+new|changed)|became|becomes|takes?\s+over|taking\s+over)\b/i;
const FIELD_WORDS =
  /\b(phone|cell|mobile|tel|telephone|e-?mail|address|office|website|web\s+site|site|url|domain|industry|sector|status|lead|prospect|former|jurisdiction|venue|fee\s+terms?|billing\s+terms?|fee\s+arrangement|fees?|hourly|flat\s+fee|contingency|retainer|pro\s+bono|names?|renam\w*|called|number|practice\s+area|source|referr\w+|stage|intake|pipeline|lawyer|attorney|responsible|assign\w*|reassign\w*|takes?\s+over|taking\s+over)\b/i;
/** "Move the Hale matter to Discovery" names no field: a matter that moves is its stage. */
const STAGE_WORDS = /\b(stage|intake|pipeline|matters?|cases?)\b/i;
const MOVES_ON = /\b(mov(?:e|ed|es|ing)|advanc\w*)\b/i;
const asksToMoveStage = (question: string): boolean => MOVES_ON.test(question) && STAGE_WORDS.test(question) && !ASKS_ABOUT.test(question);
export const asksToSetField = (question: string): boolean =>
  (FIELD_WORDS.test(question) && (SETS.test(question) || (STATES.test(question) && !ASKS_ABOUT.test(question)))) || asksToMoveStage(question);

/** Words that name a field or a value, not a record. */
const FIELD_PLAIN = new Set(
  "phone number cell mobile tel telephone email e-mail address office website web site url domain industry sector status jurisdiction venue fee fees terms billing arrangement client clients matter matters record records new old lead prospect former hourly flat contingency retainer bono pro mark switch correct their its enter record put use list save now became becomes name names named rename renamed called call practice area source referral referred stage intake pipeline lawyer attorney responsible assign assigned reassign reassigned takes take taking over hand advance advanced case cases".split(
    " ",
  ),
);
const RECORDS_MAX = 3;

/** A value the record keeps as an id (a person, a stage), with the name a person knows it by. */
interface Choice {
  value: string;
  label: string;
}
/** A field as the proposer reads it, and, when it holds an id, the id it holds now and the ids it could hold. */
type OfferedField = ChangeableRecord["fields"][number] & { id?: string | null; choices?: readonly Choice[] };
type OfferedRecord = Omit<ChangeableRecord, "fields"> & { fields: OfferedField[] };

/** The plain fields chat can change, with what a record holds in each. A matter's practice area isn't one: it picks the matter's work stages, which Undo couldn't put back. */
const CLIENT_FIELDS: readonly { name: string; label: string; of: (r: ClientRow) => string | null; options?: readonly string[] }[] = [
  { name: "name", label: "Name", of: (r) => r.name },
  { name: "email", label: "Email", of: (r) => r.email },
  { name: "phone", label: "Phone", of: (r) => r.phone },
  { name: "address", label: "Address", of: (r) => r.address },
  { name: "domain", label: "Website", of: (r) => r.domain },
  { name: "industry", label: "Industry", of: (r) => r.industry },
  { name: "practice_area", label: "Practice area", of: (r) => r.practiceArea },
  { name: "source", label: "Source", of: (r) => r.source },
  { name: "status", label: "Status", of: (r) => r.status, options: CLIENT_STATUSES },
];
const MATTER_FIELDS: readonly { name: string; label: string; of: (r: MatterRow) => string | null; options?: readonly string[] }[] = [
  { name: "name", label: "Name", of: (r) => r.name },
  { name: "number", label: "Matter number", of: (r) => r.number },
  { name: "jurisdiction", label: "Jurisdiction", of: (r) => r.jurisdiction },
  { name: "fee_terms", label: "Fee terms", of: (r) => r.feeTerms, options: FEE_TERMS.map((f) => f.value) },
];

/** The clients and matters a question's words could mean, as the member sees them: a few of each. */
async function recordsMeant(question: string, plain: ReadonlySet<string>, allowed: Allowed): Promise<{ clients: Map<string, ClientRow>; matters: Map<string, MatterRow> }> {
  const words = namingWords(question).filter((w) => !plain.has(w) && !/[@.]/.test(w));
  const clients = new Map<string, ClientRow>();
  const matters = new Map<string, MatterRow>();
  for (const word of words) {
    const [c, m] = await Promise.all([listClients({ ...DEFAULT_CLIENT_QUERY, q: word }), listMatters({ ...DEFAULT_MATTER_QUERY, q: word })]);
    for (const r of await allowed(c.rows, (r) => ({ id: r.id, says: r.name }))) if (clients.size < RECORDS_MAX) clients.set(r.id, r);
    for (const r of await allowed(m.rows, (r) => ({ id: r.id, says: `${r.name}\n${r.clientName}` }))) if (matters.size < RECORDS_MAX) matters.set(r.id, r);
  }
  return { clients, matters };
}

/** A field that holds an id: the names it could take, each once (two people of one name can't be told apart by it). */
const chosen = (name: string, label: string, id: string | null, shown: string | null, all: readonly Choice[]): OfferedField => {
  const choices = all.filter((c) => all.filter((o) => o.label === c.label).length === 1);
  return { name, label, value: choices.find((c) => c.value === id)?.label ?? shown, options: choices.map((c) => c.label), id, choices };
};

/** The stages a matter can be moved to from chat: those of the pipeline it is in. Closing has its own page, so Closed isn't one. */
async function stageField(matterId: string): Promise<OfferedField[]> {
  const record = await getMatterRecord(matterId);
  if (!record) return [];
  const inWork = record.work !== null && record.matter.workStageId !== null;
  const pipeline = inWork ? record.work! : record.intake;
  const now = inWork ? record.matter.workStageId : record.matter.intakeStageId;
  const stages = pipeline.stages.filter((s) => s.kind !== "closed" || s.id === now).map((s) => ({ value: s.id, label: s.name }));
  return [chosen("stage", "Stage", now, null, stages)];
}

/** The clients and matters the question could mean, as the member sees them, with the fields chat can change. */
export async function changeableRecords(question: string, allowed: Allowed): Promise<OfferedRecord[]> {
  const { clients, matters } = await recordsMeant(question, FIELD_PLAIN, allowed);
  if (clients.size + matters.size === 0) return [];
  const field = <R,>(r: R) => (f: { name: string; label: string; of: (r: R) => string | null; options?: readonly string[] }): OfferedField => ({ name: f.name, label: f.label, value: f.of(r), ...(f.options ? { options: f.options } : {}) });
  // The firm's lawyers, as the records' own pickers offer them.
  const lawyers: Choice[] = (await clientFacets()).attorneys;
  const stages = new Map(await Promise.all([...matters.keys()].map(async (id) => [id, await stageField(id)] as const)));
  return [
    ...[...clients.values()].map((r): OfferedRecord => ({ id: r.id, kind: "client", name: r.name, fields: [...CLIENT_FIELDS.map(field(r)), chosen("responsible_id", "Responsible lawyer", r.responsibleId, r.responsibleName, lawyers)] })),
    ...[...matters.values()].map(
      (r): OfferedRecord => ({
        id: r.id,
        kind: "matter",
        name: `${r.name} (${r.clientName})`,
        fields: [...MATTER_FIELDS.map(field(r)), chosen("lead_id", "Lead lawyer", r.leadId, r.leadName, lawyers), ...(stages.get(r.id) ?? [])],
      }),
    ),
  ];
}

async function proposedFieldChanges(question: string, model: StructuredModel, allowed: Allowed): Promise<ChangeProposal[]> {
  if (!asksToSetField(question)) return [];
  const records = await changeableRecords(question, allowed);
  if (records.length === 0) return [];
  const byId = new Map(records.map((r) => [r.id, r]));
  const changes = await proposeFieldChanges(question, records, model);
  const cards = changes.flatMap((c): ChangeProposal[] => {
    const record = byId.get(c.id)!;
    const field = record.fields.find((f) => f.name === c.field)!;
    const card = { kind: "set_field" as const, object: record.kind, recordId: record.id, title: record.name.slice(0, 300), property: field.name, label: field.label };
    if (field.choices) {
      // A person or a stage, by the one name that is theirs: the id is what is saved, the names are what the card reads.
      const picked = field.choices.filter((o) => o.label === c.value);
      if (picked.length !== 1 || picked[0]!.value === field.id) return [];
      if (field.name !== "stage" && !checkProperty(record.kind, field.name, picked[0]!.value).ok) return [];
      return [{ ...card, was: field.id ?? null, value: picked[0]!.value, shown: { was: field.value?.slice(0, 300) ?? null, value: picked[0]!.label.slice(0, 300) } }];
    }
    // The record's own rule for the field: an email that is no email is never offered.
    const checked = checkProperty(record.kind, field.name, c.value);
    if (!checked.ok || typeof checked.value !== "string" || checked.value === (field.value ?? "")) return [];
    return [{ ...card, was: field.value, value: checked.value }];
  });
  if (cards.some((c) => c.kind === "set_field" && c.property === "stage")) return cards;
  return [...cards, ...stageAlong(question, records)];
}

/** "The next stage", "the stage before": no stage is named, so the finder offers none; the matter's own order says which. */
const STAGE_ALONG = /\b(?:(next|following|subsequent)|(previous|prior|earlier|preceding))\s+(?:stage|step|phase)\b|\bstage\s+(?:(after|forward|ahead|up)|(before|back|down))\b|\b(?:advance|move)\b.{0,60}\b(?:(forward|along|ahead)|(back))\b\s*(?:a|one)?\s*(?:stage|step)?\s*$/i;
/**
 * The matter moved one stage along its own pipeline, when the message names no stage ("move the Hale matter to the
 * next stage", seen live 2027-01-01: no card). Only when one matter alone was found, and it has a stage that way.
 */
function stageAlong(question: string, records: readonly OfferedRecord[]): ChangeProposal[] {
  const said = STAGE_ALONG.exec(question);
  if (!said) return [];
  const matters = records.filter((r) => r.kind === "matter");
  if (matters.length !== 1) return [];
  const record = matters[0]!;
  const field = record.fields.find((f) => f.name === "stage");
  const at = field?.choices?.findIndex((c) => c.value === field.id) ?? -1;
  if (!field?.choices || at < 0) return [];
  const to = field.choices[at + (said[1] || said[3] || said[5] ? 1 : -1)];
  if (!to) return [];
  return [{ kind: "set_field", object: "matter", recordId: record.id, title: record.name.slice(0, 300), property: "stage", label: field.label, was: field.id ?? null, value: to.value, shown: { was: field.value?.slice(0, 300) ?? null, value: to.label.slice(0, 300) } }];
}

/* ───────────────────────── a message for a firm channel (slice 3) ───────────────────────── */

/**
 * The words that ask for a message, and those that say it is for the firm's own people. Messages in Spector are
 * the firm's own: a client's and a matter's channel is read by the firm, never by the client. Without both, nothing
 * is looked up.
 */
const MESSAGES = /\b(messag\w*|dm|post\w*|tell|notify|notif\w+|ping|remind|inform|announc\w*|flag\w*|shar\w+|let\b.{0,24}\bknow|write\s+to|updat\w+\s+the\s+team|heads[\s-]?up|loop\w*\s+in|draft\w*\s+(?:a\s+|an\s+)?(?:note|update|message)|(?:send|leave|drop)\w*\s+(?:a\s+|an\s+)?(?:note|update|line))\b/i;
const FIRM_WORDS = /\b(team|channel|firm|colleagues?|everyone|everybody|associates?|paralegals?|partners?|staff|group|internal\w*)\b/i;
/** A channel by its name, or a direct message. */
const NAMED_PLACE = /#[a-z0-9_]|\b(dm|direct\s+message)\b/i;
/** A telling word straight before somebody ("tell Dana", "ping marcus"), never before the member ("tell me"). */
const TELLS_SOMEONE = /\b(?:messag\w*|dm|ping|tell|notify|remind|inform|write\s+to|let|loop\s+in)\s+@?(?!(?:me|us|him|her|them|the|a|an|my|our|your|you|it|this|that|about|in|to|on|if|when|spector)\b)[a-z][\w'-]*/i;
export const asksToMessage = (question: string): boolean => MESSAGES.test(question) && (FIRM_WORDS.test(question) || NAMED_PLACE.test(question) || TELLS_SOMEONE.test(question));

const MESSAGE_PLAIN = new Set(
  "message messages post tell notify ping remind inform announce flag share know write team channel firm colleague colleagues everyone everybody associate associates paralegal paralegals partner partners staff group internal internally client clients matter matters about saying says draft note update line heads loop send leave drop".split(" "),
);

/** Somewhere a message could go. `to` is the colleague, when it is a direct message (opened once the card is confirmed). */
export type MessagePlace = MessageChannel & { name: string; to?: string };
const PLACES_MAX = 8;

/**
 * The firm's named channels and the colleagues the question names: a channel by its name, a colleague by their whole
 * name or by a first name nobody else in the firm has. Read as the member: a channel they can't post in isn't one.
 */
/** The firm's one main channel, whatever the firm named it: "#general", "the general channel", "the firm-wide channel". */
const MAIN_CHANNEL = /#general\b|\b(general|main|firm[\s-]?wide|whole[\s-]firm|all[\s-]firm)\s+channel\b/i;

async function placesNamed(question: string): Promise<MessagePlace[]> {
  const said = question.toLowerCase();
  const words = new Set(said.match(/[a-z0-9_][a-z0-9_'-]*/g) ?? []);
  if (words.size === 0) return [];
  const { channels, people } = await asViewer(async (q, viewer) => ({
    channels: await rows<{ id: string; name: string }>(
      q,
      `select c.id, c.name from public.channels c
       where c.workspace_id = $1 and c.archived_at is null and c.kind in ('general', 'open', 'private') and (c.name = any($2::text[]) or (c.kind = 'general' and $3)) and ${CAN_POST}
       order by c.name limit ${PLACES_MAX}`,
      [viewer.firm.id, [...words], MAIN_CHANNEL.test(said)],
    ),
    people: await rows<{ id: string; name: string }>(
      q,
      `select wm.user_id as id, ${NAME} as name from public.workspace_members wm left join public.profiles p on p.id = wm.user_id
       where wm.workspace_id = $1 and wm.user_id <> $2 order by 2`,
      [viewer.firm.id, viewer.id],
    ),
  }));
  const first = (name: string) => name.toLowerCase().split(/\s+/)[0] ?? "";
  const whole = (name: string) => new RegExp(`(^|[^a-z0-9])${name.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^a-z0-9])`).test(said);
  const named = people.filter((p) => whole(p.name) || (words.has(first(p.name)) && people.filter((o) => first(o.name) === first(p.name)).length === 1));
  return [
    ...channels.map((c): MessagePlace => ({ id: c.id, name: `#${c.name}`, about: `firm channel #${c.name}` })),
    ...named.slice(0, PLACES_MAX).map((p): MessagePlace => ({ id: p.id, name: p.name, about: `direct message to colleague ${p.name}`, to: p.id })),
  ];
}

/** Where the message could go, as the member may read them: the channels the firm keeps for the clients and matters the question could mean, its named channels, and its people. */
export async function messageChannels(question: string, allowed: Allowed): Promise<MessagePlace[]> {
  const [{ clients, matters }, places] = await Promise.all([recordsMeant(question, MESSAGE_PLAIN, allowed), placesNamed(question)]);
  if (clients.size + matters.size === 0) return places;
  const found = await asViewer((q, viewer) =>
    rows<{ id: string; client_id: string | null; matter_id: string | null }>(
      q,
      `select id, client_id, matter_id from public.channels
       where workspace_id = $1 and archived_at is null and (client_id = any($2::uuid[]) or matter_id = any($3::uuid[]))`,
      [viewer.firm.id, [...clients.keys()], [...matters.keys()]],
    ),
  );
  return [
    ...found.flatMap((c): MessagePlace[] => {
      const client = c.client_id ? clients.get(c.client_id) : undefined;
      const matter = c.matter_id ? matters.get(c.matter_id) : undefined;
      if (matter) return [{ id: c.id, name: matter.name, about: `matter ${matter.name} (${matter.clientName})` }];
      return client ? [{ id: c.id, name: client.name, about: `client ${client.name}` }] : [];
    }),
    ...places,
  ];
}

async function proposedMessages(question: string, model: StructuredModel, allowed: Allowed): Promise<ChangeProposal[]> {
  if (!asksToMessage(question)) return [];
  const channels = await messageChannels(question, allowed);
  if (channels.length === 0) return [];
  const drafts = await proposeMessageDrafts(question, channels, model);
  return drafts.flatMap((d): ChangeProposal[] => {
    const place = channels.find((c) => c.id === d.id);
    if (!place) return [];
    const card = { kind: "draft_message" as const, title: place.name.slice(0, 300), text: d.text };
    return [place.to ? { ...card, channelId: null, to: place.to } : { ...card, channelId: place.id }];
  });
}

/* ───────────────────────── something new: a task, an event, time worked ───────────────────────── */

/**
 * The words that ask for something new to be made: a task, something on the calendar, time worked. Without them,
 * or without one client or matter it is for, nothing is looked up. A new agreement and a message have their own cards.
 */
const MAKES = /\b(schedul\w*|book\w*|set\s+up|add\w*|creat\w*|make|put|log\w*|record\w*|bill\w*|enter\w*|track\w*|arrang\w*|block\w*|calendar\w*|remind\w*|need\s+(?:a|an)|open\s+(?:a|an))\b/i;
const NEW_THINGS = /\b(tasks?|to-?dos?|reminders?|follow[\s-]?ups?|meetings?|calls?|events?|hearings?|depositions?|deadlines?|consultations?|appointments?|calendar|time|hours?|hrs?|minutes?|mins?)\b/i;
const REMIND_ME = /^\s*remind\s+me\s+to\b/i;
/** A new agreement asked for: "start an NDA for Bob", "draft a new engagement letter". Never one that is there ("make the NDA mutual"). */
const NEW_AGREEMENT =
  /\b(?:start|creat|mak|open|set\s+up|prepar|generat|draft|need|want|send|get)\w*\s+(?:me\s+|us\s+)?(?:a|an|another|a\s+new|new|our)\s+(?:[\w-]+\s+){0,4}?(?:agreements?|ndas?|engagement\s+letters?|retainers?|contracts?)\b/i;
export const asksForNewAgreement = (question: string): boolean => NEW_AGREEMENT.test(question) && !ASKS_ABOUT.test(question);
export const asksForNew = (question: string): boolean =>
  REMIND_ME.test(question) || asksForNewAgreement(question) || (MAKES.test(question) && NEW_THINGS.test(question) && !ASKS_ABOUT.test(question) && !asksToMove(question) && !asksToSetField(question) && !(asksToCancel(question) && !NEW_EVENT.test(question)));

const NEW_PLAIN = new Set(
  "start draft prepare generate send get want new another agreement agreements nda ndas engagement letter letters retainer retainers contract contracts template standard schedule book set up add create make put log record bill enter track arrange block calendar remind reminder reminders need open task tasks todo todos follow followup meeting meetings call calls event events hearing hearing deposition depositions deadline deadlines consultation consultations appointment appointments time hour hours hrs minutes mins client clients matter matters new with for about today tomorrow monday tuesday wednesday thursday friday saturday sunday morning afternoon noon next week".split(
    " ",
  ),
);

/** The one client or matter the new thing is for: one matter, or with no matter found, one client. Two that fit name neither. */
async function filedTo(question: string, allowed: Allowed): Promise<HandOnContext["doc"] | null> {
  const { clients, matters } = await recordsMeant(question, NEW_PLAIN, allowed);
  if (matters.size === 1) {
    const m = [...matters.values()][0]!;
    return { client: { id: m.clientId, name: m.clientName }, matter: { id: m.id, number: m.number, title: m.name } };
  }
  if (matters.size === 0 && clients.size === 1) {
    const c = [...clients.values()][0]!;
    return { client: { id: c.id, name: c.name }, matter: null };
  }
  return null;
}

async function proposedNew(question: string, model: StructuredModel, allowed: Allowed, now: Date): Promise<ChangeProposal[]> {
  if (!asksForNew(question)) return [];
  const doc = await filedTo(question, allowed);
  if (!doc) return [];
  // The finder that hands work on from a document, with the member's own words as all there is to read.
  const said = `Asked in chat, about ${doc.matter ? `the matter ${doc.matter.title}` : `the client ${doc.client.name}`}. There is no document.`;
  const { firmId, timeZone, templates } = await asViewer(async (q, viewer) => ({
    firmId: viewer.firm.id,
    timeZone: viewer.firm.timezone,
    // The firm's templates, only when a new agreement is asked for: it then starts from the one that fits, or blank.
    templates: asksForNewAgreement(question) ? await templatesFor(q, viewer.firm.id, `${question} agreement`) : [],
  }));
  const found = await findHandOn({ title: "Chat", passages: [plainPassage(0, said)], ask: question, client: doc.client.name, matter: doc.matter?.title ?? null, templates: templates.map((t) => t.name) }, model);
  if (found.status !== "found") return [];
  const people = await firmMembers();
  const { items } = await asViewer(async (q) => cardsFor(found, { doc, people, templates, ...(await alreadyOn(q, firmId, doc, zonedParts(now, timeZone).date)), channel: null, now, timeZone, ask: question }));
  // A card in chat can't be filled in: only what is whole is offered, and only what rests on the member's own words.
  return items.flatMap((it): ChangeProposal[] => {
    const p = it.proposal;
    const kind = p.kind === "add_task" || p.kind === "add_event" || p.kind === "log_time" || (p.kind === "start_agreement" && asksForNewAgreement(question));
    return kind && changeWaits(p) === null ? [p] : [];
  });
}

/**
 * What the answer is told when the question asks for a change, so it doesn't say Spector can't make one (seen live,
 * 2026-12-28: "Spector does not edit documents", over the card that offered the edit). `offered` is whether a card
 * was found for this question: the answer then points to it, or says nothing was found, in place of hedging ("a
 * card should appear if the record was found", seen live the same day). `null` (the search isn't back yet) keeps
 * the careful wording, which promises no card.
 */
export function changeNote(typed: string, offered: boolean | null = null, cards: readonly ChangeProposal[] = [], zone: string | null = null): { name: string; is: string } | null {
  const question = spelledOut(typed);
  if (!asksToMove(question) && !asksToCancel(question) && !asksToEditDocument(question) && !asksToEditAgreement(question) && !asksToSetField(question) && !asksToMessage(question) && !asksForNew(question)) return null;
  // What each card reads, in the card's own words, so the answer gives the same day and time as the card.
  const reads = cards.map((p) => [changeTitle(p), ...changeLines(p, zone ?? undefined).map((l) => `${l.label}: ${l.text}`)].join("; ").slice(0, 400));
  return changeNoteFor(offered, reads);
}

/**
 * The changes to confirm under an answer: an event moved, a document's words changed (as a suggestion), a draft
 * agreement changed. Each kind is looked for only when the question asks for it, and each failure is logged and
 * proposes nothing: it never costs the answer or the other kinds.
 */
export async function proposedChanges(typed: string, zone: string | null, model: StructuredModel, allowed: Allowed, now: Date = new Date()): Promise<ChangeProposal[]> {
  // A command word typed with a slip ("cancle", "calender") is read as the word meant, here and by the finders.
  const question = spelledOut(typed);
  const quiet = (what: string) => (err: unknown): ChangeProposal[] => {
    console.error(`A chat couldn't propose ${what}`, err instanceof Error ? err.name : "unknown");
    return [];
  };
  const [moves, cancels, agreements, edits, fields, messages, made] = await Promise.all([
    proposedMoves(question, zone, model, allowed, now).catch(quiet("a move")),
    proposedCancels(question, zone, model, allowed, now).catch(quiet("a cancellation")),
    proposedAgreementChanges(question, model, allowed).catch(quiet("an agreement change")),
    proposedEdits(question, model, allowed).catch(quiet("a document edit")),
    proposedFieldChanges(question, model, allowed).catch(quiet("a record change")),
    proposedMessages(question, model, allowed).catch(quiet("a message")),
    proposedNew(question, model, allowed, now).catch(quiet("something new")),
  ]);
  // "Cancel and reschedule for Friday" is one move: an event offered at another time isn't also offered cancelled.
  const moved = new Set(moves.flatMap((m) => (m.kind === "move_event" ? [m.eventId] : [])));
  const gone = cancels.filter((c) => c.kind !== "cancel_event" || !moved.has(c.eventId));
  return [...moves, ...gone, ...fields, ...made, ...messages, ...agreements, ...edits].slice(0, MAX_CHANGE_PROPOSALS);
}
