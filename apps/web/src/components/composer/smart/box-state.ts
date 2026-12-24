import { contextLineText } from "@/components/chat/context-line";
import { UNFILED, type ChatScope } from "@/lib/chat-scope";
import { composerReducer, depthOf, initComposer, isDocumentChip, isScopeChip, keptReads, statusLine, withReads, type ComposerState } from "@/lib/composer-state";
import { FUNCTIONS, functionOf, type FunctionId } from "@/lib/smart/functions";
import type { Names } from "@/lib/smart/names";
import { answersInChat, cap, chipsOf, joinAll, readsDocuments, scopeOf, writesText } from "@/lib/smart/plan";
import { readsOf } from "@/lib/smart/sent";
import { holdsText, type SmartState } from "@/lib/smart/state";
import { MODE_LABELS } from "@spector/core";
import type { ComposerChat } from "../composer-parts";

/*
 * What the member's box starts with, and what it says about itself: the words in it while it's empty, the line under
 * it, and what a chat sent from it is about.
 */

export const PLACEHOLDER = "Ask anything, or name a client, a file or a date";
export const MATTER_PLACEHOLDER = "Ask about this matter…";
export const CLIENT_PLACEHOLDER = "Ask about this client…";
export const DOCUMENT_PLACEHOLDER = "Ask about this document…";
export const DOCUMENTS_PLACEHOLDER = "Ask about these documents…";

/** What each thing it does wants to be told, once it's been chosen. */
const TELL_IT: Readonly<Partial<Record<FunctionId, string>>> = {
  research: "What should Spector research?",
  strategy: "Describe the matter and the outcome you want",
  citations: "Drop a brief here, or paste the citations to check",
  review: "Name a file, or drop one here",
  conflicts: "Name a person or a company",
  draft: "A letter, a motion or a memo, and who it’s for",
  agreement: "Who is the agreement for?",
  message: "Who is it to, and what should it say?",
  invoice: "Which client, and for what?",
  event: "Who with, and when?",
  debrief: "Paste your notes, and say who was there",
};

/** The empty box's words: what was chosen wants, else what the next question is about, a document before its matter. */
export function placeholderFor(box: ComposerState, fn: FunctionId): string {
  const documents = box.chips.filter((c) => isDocumentChip(c) || c.kind === "record").length;
  if (documents > 0 && (fn === "ask" || fn === "citations" || fn === "review")) return documents > 1 ? DOCUMENTS_PLACEHOLDER : DOCUMENT_PLACEHOLDER;
  if (TELL_IT[fn]) return TELL_IT[fn];
  if (box.chips.some((c) => c.kind === "matter")) return MATTER_PLACEHOLDER;
  if (box.chips.some((c) => c.kind === "client")) return CLIENT_PLACEHOLDER;
  return PLACEHOLDER;
}

/** What this member can do from here. Without the firm's names there is no calendar to book in and nobody to look up. */
export function offeredHere(r: { services: boolean; invoices: boolean; agreements: boolean }): ReadonlySet<FunctionId> {
  const may: Partial<Record<FunctionId, boolean>> = { agreement: r.agreements, invoice: r.invoices, event: r.services, conflicts: r.services };
  return new Set(FUNCTIONS.map((f) => f.id).filter((id) => may[id] ?? true));
}

/** The first state: the remembered depth, with the chat's matter and the document it starts with as chips. */
export function initWithChat(storedMode: string, chat: ComposerChat, initialText: string): ComposerState {
  let box: ComposerState = { ...initComposer(storedMode), input: initialText, remember: chat.remember === true, agreements: chat.onStartAgreement !== undefined, checksOff: chat.checksOff === true };
  if (chat.matter) box = composerReducer(box, { type: "setMatter", matter: chat.matter });
  else if (chat.client) box = composerReducer(box, { type: "setClient", client: chat.client });
  if (chat.initialDocument) box = composerReducer(box, { type: "attachDocument", document: chat.initialDocument });
  else if (chat.storedDocument) box = composerReducer(box, { type: "keptDocument", document: chat.storedDocument });
  return { ...withReads(box, chat.initialReads ?? []), announcement: null };
}

/** What the box's own chip says the chat is about: its client, its matter, or nothing yet. */
export function chosenScope(box: ComposerState): ChatScope {
  const chip = box.chips.find(isScopeChip);
  if (chip?.kind === "matter") return { kind: "matter", matter: { id: chip.matterId, name: chip.name }, clientId: chip.clientId };
  if (chip?.kind === "client") return { kind: "client", client: { id: chip.clientId, name: chip.name } };
  return UNFILED;
}

/** What a question goes to: the chat's own client or matter, else (for a new chat) the first one its words name. */
export function scopeFor(state: SmartState, names: Names, chat: ComposerChat): ChatScope {
  const chosen = chosenScope(state.box);
  return chosen.kind === "unfiled" && !chat.reads ? scopeOf(state.sentence, names) : chosen;
}

/** What Send reads besides what is attached: the firm's documents, kept or named, and the chats the sentence names. */
export function readsNamed({ fn, sentence, box }: SmartState): string[] {
  // One document per check: the attached one.
  const documents = readsDocuments(fn) && !(fn === "citations" && holdsText(box)) ? readsOf(sentence, keptReads(box)).map((r) => r.name) : [];
  return [...documents, ...(answersInChat(fn) ? chipsOf(sentence, "chat").map((c) => c.label) : [])];
}

/**
 * A message, a letter or notes: what they're written from, and what they name that isn't read for them yet. With
 * something to read, the answer comes in points (owner, 2026-12-07; docs/OPEN-ITEMS.md), and this says so.
 */
function writingLine(state: SmartState, chat: ComposerChat): string {
  const { box, fn, sentence } = state;
  const depth = MODE_LABELS[depthOf(box)];
  const attached = box.chips.find(isDocumentChip)?.name ?? chat.currentDocument?.name;
  const read = [...(attached ? [attached] : []), ...(readsDocuments(fn) ? readsOf(sentence, keptReads(box)).map((r) => r.name) : [])];
  if (read.length > 0) return `Reads ${joinAll(read)} and answers in points with quotes. Writing from a file isn’t open yet · ${depth}`;
  const chats = chipsOf(sentence, "chat").map((c) => c.label);
  const unread = [...chipsOf(sentence, "document").map((c) => c.label), ...(box.chips.some((c) => c.kind === "matter") ? ["the fact sheet"] : [])];
  const from = chats.length > 0 ? `what you type and ${joinAll(chats)}` : "what you type";
  return `Writes from ${from}${unread.length > 0 ? `. ${cap(joinAll(unread))} ${unread.length === 1 ? "isn’t" : "aren’t"} read yet` : ""} · ${depth}`;
}

/** In a chat: what the next answer reads, then how deep: "Reads brief.pdf · Bellhaven contract dispute fact sheet · 1 filed check · Quick". */
export function chatStatusLine(box: ComposerState, chat: ComposerChat, named: readonly string[] = []): string {
  const attached = box.chips.find(isDocumentChip)?.name ?? chat.currentDocument?.name;
  const matter = box.chips.find((c) => c.kind === "matter");
  const reads = contextLineText({
    document: [...(attached ? [attached] : []), ...named].join(", ") || null,
    matter: matter?.name ?? null,
    filedChecks: matter ? (chat.filedChecks ?? 0) : 0,
  });
  return `${reads.replace(/\.$/, "")} · ${MODE_LABELS[depthOf(box)]}`;
}

/**
 * The line under the box: what Send opens, where the answer isn't in the chat, else what will be read. `quiet`: there
 * is nothing in it to see (Home, before anything is said); it is still read out with the box.
 */
export function statusOf(state: SmartState, names: Names, chat: ComposerChat): { text: string; quiet: boolean } {
  const typed = state.sentence.scan.trim() !== "";
  const leaves = typed ? functionOf(state.fn).leaves : null;
  if (leaves) return { text: leaves, quiet: false };
  if (writesText(state.fn) && (typed || chat.reads)) return { text: writingLine(state, chat), quiet: false };
  const reads = readsNamed(state);
  if (chat.reads) return { text: chatStatusLine(state.box, chat, reads), quiet: false };
  // A new chat is filed on the matter its words name, and reads that fact sheet like one started from the matter.
  const about = answersInChat(state.fn) && chosenScope(state.box).kind === "unfiled" ? scopeFor(state, names, chat) : UNFILED;
  const named = [...(about.kind === "matter" ? [about.matter.name] : []), ...reads];
  return { text: statusLine(state.box, true, named), quiet: state.box.chips.length === 0 && named.length === 0 };
}
