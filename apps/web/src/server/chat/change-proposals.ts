import "server-only";
import {
  proposeAgreementChanges,
  proposeChanges,
  proposeDocumentEdits,
  type ChangeableAgreement,
  type EditableDocument,
  type MovableEvent,
  type StructuredModel,
} from "@spector/brain";
import { MAX_CHANGE_PROPOSALS, NO_SEARCH, searchWords, zonedParts, zonedTime, type ChangeProposal } from "@spector/core";
import { bodyText, timesInDocument } from "@spector/core/docs";
import { runAgreementAction } from "@/server/agreements/run";
import type { AgreementDetail, AgreementRow } from "@/server/agreements/queries";
import { searchEvents, type FoundEvent } from "@/server/calendar/search";
import { getDocumentOn, listRecentDocumentsOn, type EditorDoc } from "@/server/docs/queries";
import { asViewer } from "@/server/sql";

/*
 * The changes a member asks for in chat, as proposals to confirm (chat actions, slice 2; owner, 2026-12-27: every
 * change is confirmed before it is made). Here: moving an event. The events it could be are found as the signed-in
 * member (row-level security decides what there is to find); one model call says which moves and to when; code
 * keeps only a move of an event it found. Nothing here changes a record: the card's Confirm does, through the
 * calendar's own `moveEvent`, with its checks.
 */

/** The words that ask for an event to move. Without one, nothing is looked up and no model is called. */
const MOVES = /\b(reschedul\w*|mov(?:e|es|ed|ing)|push(?:ed|ing)?|postpon\w*|shift\w*|delay\w*|bump\w*|bring\s+forward|change\s+the\s+(?:time|date|day))\b/i;
export const asksToMove = (question: string): boolean => MOVES.test(question);

/** Words that find nothing worth finding. */
const PLAIN = new Set(
  "the and for with from that this these those what when where can could would should will please reschedule rescheduled move moved moving push pushed postpone shift delay bump bring forward change time date day meeting call event appointment calendar next week today tomorrow monday tuesday wednesday thursday friday saturday sunday morning afternoon evening noon until back later earlier our his her their your mine".split(" "),
);
const WORDS_MAX = 4;
const EVENTS_MAX = 30;

/** The words of a question that could name an event: "tim", "bellhaven". */
export function findingWords(question: string): string[] {
  return searchWords(question)
    .filter((w) => w.length >= 3 && !PLAIN.has(w) && !/^\d/.test(w))
    .slice(0, WORDS_MAX);
}

/** An event chat may propose to move: timed, one of a kind, and not a deadline (a deadline's date is confirmed on the calendar). */
const movable = (e: FoundEvent): e is FoundEvent & { startsAt: string; endsAt: string } =>
  !e.allDay && e.startsAt !== null && e.endsAt !== null && e.kind !== "deadline" && e.seriesId === null && e.repeats === null && e.review === null;

const clock = (iso: string, zone: string) => {
  const p = zonedParts(new Date(iso), zone);
  return `${p.date} ${p.time}`;
};

type Found = FoundEvent & { startsAt: string; endsAt: string };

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
  const startsAt = zonedTime(move.date, move.time, zone);
  const length = Date.parse(event.endsAt) - Date.parse(event.startsAt);
  const endsAt = move.endTime ? zonedTime(move.date, move.endTime, zone) : new Date(Date.parse(startsAt) + length).toISOString();
  const from = { startsAt: new Date(event.startsAt).toISOString(), endsAt: new Date(event.endsAt).toISOString() };
  if (Number.isNaN(Date.parse(startsAt)) || Number.isNaN(Date.parse(endsAt)) || Date.parse(endsAt) <= Date.parse(startsAt)) return null;
  if (startsAt === from.startsAt && endsAt === from.endsAt) return null;
  return { kind: "move_event", eventId: event.id, title: event.title.slice(0, 300), from, to: { startsAt, endsAt } };
}

/** The moves to confirm under an answer. None unless the question asks for one and an event could be meant. */
async function proposedMoves(question: string, zone: string | null, model: StructuredModel, now: Date): Promise<ChangeProposal[]> {
  if (!asksToMove(question)) return [];
  const timeZone = zone ?? "UTC";
  const found = await movableEvents(question);
  if (found.length === 0) return [];
  const events: MovableEvent[] = found.map(({ event, found: how }) => ({
    id: event.id,
    title: event.title,
    kind: event.kind.replaceAll("_", " "),
    starts: clock(event.startsAt, timeZone),
    ends: clock(event.endsAt, timeZone),
    found: how,
  }));
  const today = new Intl.DateTimeFormat("en-US", { weekday: "long", timeZone }).format(now);
  const moves = await proposeChanges(question, events, `${clock(now.toISOString(), timeZone)}, ${today}`, model);
  const byId = new Map(found.map((f) => [f.event.id, f.event]));
  return moves.flatMap((m) => moveOf(byId.get(m.id)!, m, timeZone) ?? []);
}

/* ───────────────────────── words in a document, and a draft agreement ───────────────────────── */

/** The words that ask for a text to be changed, and the kinds of text. Without both, nothing is looked up. */
const EDITS = /\b(chang\w*|edit\w*|updat\w*|revis\w*|rewrit\w*|rewrote|replac\w*|fix\w*|correct\w*|amend\w*|add\w*|insert\w*|remov\w*|delet\w*|strik\w*|renam\w*|set|make|fill\w*|shorten\w*|tighten\w*)\b/i;
const AGREEMENT_WORDS = /\b(agreements?|contracts?|engagement|retainers?|nda|ndas|waivers?|consents?|addend\w+)\b/i;
const DOCUMENT_WORDS = /\b(docs?|documents?|letters?|memos?|memorand\w+|briefs?|motions?|drafts?|complaints?|notices?|pleadings?)\b/i;
export const asksToEditAgreement = (question: string): boolean => EDITS.test(question) && AGREEMENT_WORDS.test(question);
export const asksToEditDocument = (question: string): boolean => EDITS.test(question) && (DOCUMENT_WORDS.test(question) || AGREEMENT_WORDS.test(question));

/** Words that name a kind of text or ask for a change, not a text. */
const EDIT_PLAIN = new Set(
  "change changes changed edit edits update updates revise rewrite replace fix correct amend add adds insert remove delete strike rename set make fill shorten tighten doc docs document documents letter letters memo memos brief briefs motion motions draft drafts agreement agreements contract contracts clause clauses section sections paragraph paragraphs sentence sentences word words text title say says read reads instead into from with for the and that this our his her their your mine please can could would should will".split(" "),
);
const TEXTS_MAX = 3;
const TEXT_MAX = 24_000;

/** The words of a question that could name a document or an agreement: "bellhaven", "engagement". */
export function namingWords(question: string): string[] {
  return searchWords(question)
    .filter((w) => w.length >= 3 && !EDIT_PLAIN.has(w) && !PLAIN.has(w) && !/^[\d$]/.test(w))
    .slice(0, WORDS_MAX);
}

/** The documents the question could mean, as the member may edit them: found by its words, in its title or its text. */
export async function editableDocuments(question: string): Promise<EditorDoc[]> {
  return asViewer(async (q, viewer) => {
    const ids: string[] = [];
    for (const word of namingWords(question)) {
      const { docs } = await listRecentDocumentsOn(q, viewer, { q: word, client: null, matter: null, owner: "anyone", sort: "modified", layout: "list" });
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

async function proposedEdits(question: string, model: StructuredModel): Promise<ChangeProposal[]> {
  if (!asksToEditDocument(question)) return [];
  const found = await editableDocuments(question);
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

async function proposedAgreementChanges(question: string, model: StructuredModel): Promise<ChangeProposal[]> {
  if (!asksToEditAgreement(question)) return [];
  const found = await changeableAgreements(question);
  if (found.length === 0) return [];
  // Every variable the body uses, the unfilled ones as empty: filling one in is the commonest change asked for.
  const variablesOf = (a: AgreementDetail): Record<string, string> => ({ ...Object.fromEntries((a.usedVariables ?? []).map((k) => [k, ""])), ...a.variables });
  const drafts: ChangeableAgreement[] = found.map((a) => ({ id: a.id, title: a.title, text: a.body_text.slice(0, TEXT_MAX), variables: variablesOf(a) }));
  const byId = new Map(found.map((a) => [a.id, a]));
  const changes = await proposeAgreementChanges(question, drafts, model);
  return changes.map((c): ChangeProposal => {
    const a = byId.get(c.id)!;
    const change =
      c.action === "rename"
        ? { action: "rename" as const, title: c.title }
        : c.action === "set_variable"
          ? { action: "set_variable" as const, key: c.key, value: c.value, was: a.variables[c.key]?.trim() ? a.variables[c.key]! : null }
          : { action: "add_text" as const, markup: c.markup, after: c.after };
    return { kind: "change_agreement", agreementId: a.id, title: a.title.slice(0, 300), change };
  });
}

/**
 * What the answer is told when the question asks for a change, so it doesn't say Spector can't make one (seen live,
 * 2026-12-28: "Spector does not edit documents", over the card that offered the edit). It promises no card: one is
 * shown only when the event, document or draft agreement is found.
 */
export function changeNote(question: string): { name: string; is: string } | null {
  if (!asksToMove(question) && !asksToEditDocument(question) && !asksToEditAgreement(question)) return null;
  return {
    name: "Changes in Spector",
    is: "Spector can move a calendar event, suggest an edit to a firm document (as a tracked suggestion) and change a draft agreement. It never does so by itself: when it finds the event, document or draft the member means, a card under this answer shows the change for the member to confirm. Do not say Spector cannot make such a change, and do not tell the member to make it by hand. Say in a sentence what the change would be, and that a card to confirm it appears below when the item was found.",
  };
}

/**
 * The changes to confirm under an answer: an event moved, a document's words changed (as a suggestion), a draft
 * agreement changed. Each kind is looked for only when the question asks for it, and each failure is logged and
 * proposes nothing: it never costs the answer or the other kinds.
 */
export async function proposedChanges(question: string, zone: string | null, model: StructuredModel, now: Date = new Date()): Promise<ChangeProposal[]> {
  const quiet = (what: string) => (err: unknown): ChangeProposal[] => {
    console.error(`A chat couldn't propose ${what}`, err instanceof Error ? err.name : "unknown");
    return [];
  };
  const [moves, agreements, edits] = await Promise.all([
    proposedMoves(question, zone, model, now).catch(quiet("a move")),
    proposedAgreementChanges(question, model).catch(quiet("an agreement change")),
    proposedEdits(question, model).catch(quiet("a document edit")),
  ]);
  return [...moves, ...agreements, ...edits].slice(0, MAX_CHANGE_PROPOSALS);
}
