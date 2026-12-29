import "server-only";
import {
  proposeAgreementChanges,
  proposeChanges,
  proposeDocumentEdits,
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
import { bodyText, timesInDocument } from "@spector/core/docs";
import { runAgreementAction } from "@/server/agreements/run";
import type { AgreementDetail, AgreementRow } from "@/server/agreements/queries";
import { calendarPreferences } from "@/server/calendar/preferences";
import { searchEvents, type FoundEvent } from "@/server/calendar/search";
import { listClients, type ClientRow } from "@/server/crm/clients";
import { listMatters, type MatterRow } from "@/server/crm/matters";
import { getDocumentOn, listRecentDocumentsOn, type EditorDoc } from "@/server/docs/queries";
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

/* ───────────────────────── a field of a client or a matter (slice 3) ───────────────────────── */

/** The words that ask for a record's field to change, and the fields chat can change. Without both, nothing is looked up. */
const SETS = /\b(chang\w*|updat\w*|set|correct\w*|fix\w*|make|mark|switch\w*|replac\w*)\b/i;
const FIELD_WORDS = /\b(phone|e-?mail|address|website|domain|industry|status|jurisdiction|fee\s+terms?|billing\s+terms?)\b/i;
export const asksToSetField = (question: string): boolean => SETS.test(question) && FIELD_WORDS.test(question);

/** Words that name a field or a value, not a record. */
const FIELD_PLAIN = new Set(
  "phone number email e-mail address website domain industry status jurisdiction fee fees terms billing client clients matter matters record records new old lead former hourly flat contingency mark switch correct their its".split(" "),
);
const RECORDS_MAX = 3;

/** The fields chat can change, with what a record holds in each: plain text and two short lists, nothing that names the record or moves a matter. */
const CLIENT_FIELDS: readonly { name: string; label: string; of: (r: ClientRow) => string | null; options?: readonly string[] }[] = [
  { name: "email", label: "Email", of: (r) => r.email },
  { name: "phone", label: "Phone", of: (r) => r.phone },
  { name: "address", label: "Address", of: (r) => r.address },
  { name: "domain", label: "Website", of: (r) => r.domain },
  { name: "industry", label: "Industry", of: (r) => r.industry },
  { name: "status", label: "Status", of: (r) => r.status, options: CLIENT_STATUSES },
];
const MATTER_FIELDS: readonly { name: string; label: string; of: (r: MatterRow) => string | null; options?: readonly string[] }[] = [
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

/** The clients and matters the question could mean, as the member sees them, with the fields chat can change. */
export async function changeableRecords(question: string, allowed: Allowed): Promise<ChangeableRecord[]> {
  const { clients, matters } = await recordsMeant(question, FIELD_PLAIN, allowed);
  const field = <R,>(r: R) => (f: { name: string; label: string; of: (r: R) => string | null; options?: readonly string[] }) => ({ name: f.name, label: f.label, value: f.of(r), ...(f.options ? { options: f.options } : {}) });
  return [
    ...[...clients.values()].map((r): ChangeableRecord => ({ id: r.id, kind: "client", name: r.name, fields: CLIENT_FIELDS.map(field(r)) })),
    ...[...matters.values()].map((r): ChangeableRecord => ({ id: r.id, kind: "matter", name: `${r.name} (${r.clientName})`, fields: MATTER_FIELDS.map(field(r)) })),
  ];
}

async function proposedFieldChanges(question: string, model: StructuredModel, allowed: Allowed): Promise<ChangeProposal[]> {
  if (!asksToSetField(question)) return [];
  const records = await changeableRecords(question, allowed);
  if (records.length === 0) return [];
  const byId = new Map(records.map((r) => [r.id, r]));
  const changes = await proposeFieldChanges(question, records, model);
  return changes.flatMap((c): ChangeProposal[] => {
    const record = byId.get(c.id)!;
    const field = record.fields.find((f) => f.name === c.field)!;
    // The record's own rule for the field: an email that is no email is never offered.
    const checked = checkProperty(record.kind, field.name, c.value);
    if (!checked.ok || typeof checked.value !== "string" || checked.value === (field.value ?? "")) return [];
    return [{ kind: "set_field", object: record.kind, recordId: record.id, title: record.name.slice(0, 300), property: field.name, label: field.label, was: field.value, value: checked.value }];
  });
}

/* ───────────────────────── a message for a firm channel (slice 3) ───────────────────────── */

/**
 * The words that ask for a message, and those that say it is for the firm's own people. Messages in Spector are
 * the firm's own: a client's and a matter's channel is read by the firm, never by the client. Without both, nothing
 * is looked up.
 */
const MESSAGES = /\b(messag\w*|post\w*|tell|notify|ping|remind|let\b.{0,24}\bknow|write\s+to|updat\w+\s+the\s+team)\b/i;
const FIRM_WORDS = /\b(team|channel|firm|colleagues?|everyone|associates?|paralegals?|staff)\b/i;
export const asksToMessage = (question: string): boolean => MESSAGES.test(question) && FIRM_WORDS.test(question);

const MESSAGE_PLAIN = new Set(
  "message messages post tell notify ping remind know write team channel firm colleague colleagues everyone associate associates paralegal paralegals staff client clients matter matters about saying says draft".split(" "),
);

/** The channels the firm keeps for the clients and matters the question could mean, as the member may read them. */
export async function messageChannels(question: string, allowed: Allowed): Promise<(MessageChannel & { name: string })[]> {
  const { clients, matters } = await recordsMeant(question, MESSAGE_PLAIN, allowed);
  if (clients.size + matters.size === 0) return [];
  const found = await asViewer((q, viewer) =>
    rows<{ id: string; client_id: string | null; matter_id: string | null }>(
      q,
      `select id, client_id, matter_id from public.channels
       where workspace_id = $1 and archived_at is null and (client_id = any($2::uuid[]) or matter_id = any($3::uuid[]))`,
      [viewer.firm.id, [...clients.keys()], [...matters.keys()]],
    ),
  );
  return found.flatMap((c) => {
    const client = c.client_id ? clients.get(c.client_id) : undefined;
    const matter = c.matter_id ? matters.get(c.matter_id) : undefined;
    if (matter) return [{ id: c.id, name: matter.name, about: `matter ${matter.name} (${matter.clientName})` }];
    return client ? [{ id: c.id, name: client.name, about: `client ${client.name}` }] : [];
  });
}

async function proposedMessages(question: string, model: StructuredModel, allowed: Allowed): Promise<ChangeProposal[]> {
  if (!asksToMessage(question)) return [];
  const channels = await messageChannels(question, allowed);
  if (channels.length === 0) return [];
  const drafts = await proposeMessageDrafts(question, channels, model);
  return drafts.flatMap((d): ChangeProposal[] => {
    const channel = channels.find((c) => c.id === d.id);
    return channel ? [{ kind: "draft_message", channelId: channel.id, title: channel.name.slice(0, 300), text: d.text }] : [];
  });
}

/**
 * What the answer is told when the question asks for a change, so it doesn't say Spector can't make one (seen live,
 * 2026-12-28: "Spector does not edit documents", over the card that offered the edit). `offered` is whether a card
 * was found for this question: the answer then points to it, or says nothing was found, in place of hedging ("a
 * card should appear if the record was found", seen live the same day). `null` (the search isn't back yet) keeps
 * the careful wording, which promises no card.
 */
export function changeNote(question: string, offered: boolean | null = null): { name: string; is: string } | null {
  if (!asksToMove(question) && !asksToEditDocument(question) && !asksToEditAgreement(question) && !asksToSetField(question) && !asksToMessage(question)) return null;
  const can =
    "Spector can move a calendar event, suggest an edit to a firm document (as a tracked suggestion), change a draft agreement, change a client's email, phone, address, website, industry or status, or a matter's jurisdiction or fee terms, and write a message to the firm's own channel for a client or matter (saved as the member's unsent draft; these channels are never read by the client). It never does so by itself: the member confirms each change on a card under the answer. Do not say Spector cannot make such a change, and do not tell the member to make it by hand. Nothing has been changed, moved, saved or drafted yet, so never say that it has: say what would change, in the future or conditional (\"the card would move\", \"a draft would be saved once you confirm\").";
  const card =
    offered === true
      ? "For this message a card IS shown under this answer, offering the change. Say in a sentence what the change would be and that the card below is there to confirm it. Do not say the card may, might or should appear, or that it depends on anything being found: it is there."
      : offered === false
        ? "For this message NO card is shown: Spector did not find the one event, document, draft agreement, record or channel the member means, or the message did not state the new value. Say so plainly, and ask the member to name it more exactly or state the new value. Do not say a card appears, and do not say a change listed above is one Spector cannot make."
        : "Say in a sentence what the change would be, and that a card to confirm it appears below when the item was found.";
  return { name: "Changes in Spector", is: `${can} ${card}` };
}

/**
 * The changes to confirm under an answer: an event moved, a document's words changed (as a suggestion), a draft
 * agreement changed. Each kind is looked for only when the question asks for it, and each failure is logged and
 * proposes nothing: it never costs the answer or the other kinds.
 */
export async function proposedChanges(question: string, zone: string | null, model: StructuredModel, allowed: Allowed, now: Date = new Date()): Promise<ChangeProposal[]> {
  const quiet = (what: string) => (err: unknown): ChangeProposal[] => {
    console.error(`A chat couldn't propose ${what}`, err instanceof Error ? err.name : "unknown");
    return [];
  };
  const [moves, agreements, edits, fields, messages] = await Promise.all([
    proposedMoves(question, zone, model, allowed, now).catch(quiet("a move")),
    proposedAgreementChanges(question, model, allowed).catch(quiet("an agreement change")),
    proposedEdits(question, model, allowed).catch(quiet("a document edit")),
    proposedFieldChanges(question, model, allowed).catch(quiet("a record change")),
    proposedMessages(question, model, allowed).catch(quiet("a message")),
  ]);
  return [...moves, ...fields, ...messages, ...agreements, ...edits].slice(0, MAX_CHANGE_PROPOSALS);
}
