import { briefPasteOffer, countCitations, DEFAULT_RUN_MODE, MODE_LABELS, RunMode, type ChatFocus } from "@spector/core";
import type { CheckInput } from "./check-session";
import { PASTED_NAME } from "./check-session";
import { focusOf, INITIAL_TAB_OPTIONS, isDeepTab, type ComposerTab, type TabOptions } from "./composer-tabs";
import { fileProblem, formatBytes } from "./run-ui";
import type { NamedRead, SentWith } from "./smart/sent";

/**
 * The composer's state: the typed input, the context chips (what will be read), the mode, the slash
 * menu and the one message under the input. Pure and free of React so it can be tested. Pasted text and
 * files live here, in memory only: nothing in this state is ever written to storage.
 */

/** A paste longer than this becomes a "Pasted text" chip instead of filling the input. */
export const LONG_PASTE_CHARS = 2000;
/** A check reads one document. */
export const MAX_CHIPS = 1;

export const ANSWERS_NOT_OPEN_COPY = "Answers aren't open yet. Spector can check the citations in a brief.";
export const NEED_DOCUMENT_COPY = "Add a file or paste a brief to check.";
/** Why Send waits on Research or Strategy: they answer what is typed, so a document alone isn't enough. */
export const NOTHING_TO_RESEARCH_COPY = "Type what you want to know to send.";
export const NOTHING_TO_SEND_COPY = "Type a message, paste a brief or add a file to send.";
export const STOP_TITLE = "Stop this check?";
export const STOP_DESCRIPTION = 'Citations not checked yet will be marked "Not finished". The results so far are kept.';
export const STOP_KEEP_LABEL = "Keep checking";
export const STOP_LABEL = "Stop check";
export const STOP_ONGOING_LABEL = "Stopping…";
/** Shown while a document is attached and the input has text: only the document is checked. */
export const TYPED_TEXT_NOT_SENT_COPY = "Typed text isn't sent with a document yet. Spector checks the document's citations.";

export const oneDocumentCopy = (name: string) => `One document per check for now. Remove ${name} to add another.`;
export const checkCitationsLabel = (n: number) => `Check ${n} ${n === 1 ? "citation" : "citations"}`;

export function isLongPaste(text: string): boolean {
  return text.length > LONG_PASTE_CHARS;
}

// ---------------------------------------------------------------------------------------------
// Slash commands. Register a new one here; the menu, filtering and keys follow.

export interface SlashCommand {
  id: string;
  /** What the person types and sees, e.g. "/cite-check". */
  name: string;
  description: string;
}

export const SLASH_COMMANDS: readonly SlashCommand[] = [
  { id: "cite-check", name: "/cite-check", description: "Check the citations in this draft" },
  { id: "remember", name: "/remember", description: "Remember this for later answers" },
  { id: "send-for-signature", name: "/send-for-signature", description: "Start an agreement to send for signature" },
];

/** Commands that do something yet; the menu offers only these ("only what works is shown"). */
const WIRED_COMMANDS: ReadonlySet<string> = new Set(["cite-check"]);
/** Offered only where it works: a signed-in member's chat (C6). */
const MEMBER_CHAT_COMMANDS: ReadonlySet<string> = new Set(["remember"]);
/** Offered only where an agreement can be started from: a member's chat that opens the New agreement dialog. */
const AGREEMENT_COMMANDS: ReadonlySet<string> = new Set(["send-for-signature"]);

const SLASH_QUERY = /^\/(\S*)$/;

export interface SlashOptions {
  /** `/remember` works here (a member's chat). Default false. */
  remember?: boolean;
  /** `/send-for-signature` works here (a member's chat that can open a new agreement). Default false. */
  agreements?: boolean;
  /** Citation checking isn't open here: `/cite-check` isn't offered. Default false. */
  checksOff?: boolean;
}

/** The commands matching the input, when the input is a slash command being typed; else none. */
export function slashMatches(input: string, opts: SlashOptions = {}): SlashCommand[] {
  const query = SLASH_QUERY.exec(input)?.[1];
  if (query === undefined) return [];
  const q = query.toLowerCase();
  const offered = (c: SlashCommand) =>
    (opts.checksOff !== true && WIRED_COMMANDS.has(c.id)) ||
    (opts.remember === true && MEMBER_CHAT_COMMANDS.has(c.id)) ||
    (opts.agreements === true && AGREEMENT_COMMANDS.has(c.id));
  return SLASH_COMMANDS.filter(offered).filter(
    (c) => c.id.startsWith(q) || c.description.toLowerCase().split(/\s+/).some((w) => w.startsWith(q)),
  );
}

// ---------------------------------------------------------------------------------------------

interface ChipText {
  /** The chip's name: the file name, or "Pasted text". Cut with an ellipsis when long. */
  name: string;
  /** Its size or word count, never cut. */
  detail: string;
  /** The whole thing, e.g. "brief.pdf · 1.5 MB". */
  label: string;
  removeLabel: string;
}

export type ComposerChip = (
  | { id: string; kind: "file"; file: File }
  | { id: string; kind: "paste"; text: string }
  /** The chat's stored document after a reload: its name only (its text isn't held here). */
  | { id: string; kind: "stored" }
  /** A document of the firm's the last question read, all of it or one part: the next one reads it too, until it's removed. */
  | { id: string; kind: "record"; documentId: string; part: string | null }
  /** The chat's matter (its fact sheet and filed checks are read), and the client it was picked under (null where unknown). `locked` once the chat has a message. */
  | { id: string; kind: "matter"; matterId: string; clientId: string | null; locked: boolean }
  /** The chat's client, with no matter chosen (D1). One scope chip at most: a client or a matter. */
  | { id: string; kind: "client"; clientId: string; locked: boolean }
) &
  ChipText;

/** The chip that says what the chat is about: its client or its matter. */
export type ScopeChip = Extract<ComposerChip, { kind: "matter" | "client" }>;
export const isScopeChip = (c: ComposerChip): c is ScopeChip => c.kind === "matter" || c.kind === "client";

/** The attached document's chip: what a check or a question is sent with. */
export type DocumentChip = Extract<ComposerChip, { kind: "file" | "paste" | "stored" }>;
export const isDocumentChip = (c: ComposerChip): c is DocumentChip => c.kind === "file" || c.kind === "paste" || c.kind === "stored";
const documentChip = (state: ComposerState) => state.chips.find(isDocumentChip);

type RecordChip = Extract<ComposerChip, { kind: "record" }>;
const isRecordChip = (c: ComposerChip): c is RecordChip => c.kind === "record";
/** The firm's documents kept from the last question. */
export const keptReads = (state: ComposerState): NamedRead[] => state.chips.filter(isRecordChip).map((c) => ({ id: c.documentId, name: c.name, part: c.part }));

/**
 * The document sent with a question: text in memory, a file whose text the server extracts, or `kept`: the
 * chat's stored document, which the server attaches by its file (after a reload).
 */
export type ChatDocument = { name: string; text: string } | { name: string; file: File } | { name: string; kept: true };

/** A question for the chat (C4), with the names in it and the firm's documents it reads (`SentWith`). */
export interface ChatAsk extends SentWith {
  text: string;
  mode: RunMode;
  document: ChatDocument | null;
  matterId: string | null;
  /** Chats picked with @ (chat recall), by id, at most three; left out when none. */
  recall?: string[];
  /** Research or Strategy, with its options; left out for a plain question. */
  focus?: ChatFocus;
}

const chipText = (name: string, detail: string, removeLabel: string): ChipText => ({
  name,
  detail,
  label: detail ? `${name} · ${detail}` : name,
  removeLabel,
});

export interface ComposerMessage {
  text: string;
  /** error: something was refused; hint: what to do next. */
  tone: "error" | "hint";
}

export interface ComposerState {
  input: string;
  chips: ComposerChip[];
  /** The remembered depth, for Ask and Citations; Research and Strategy have their own (`depthOf`). */
  mode: RunMode;
  /** The tab in front. Ask when there are no tabs (a visitor). */
  tab: ComposerTab;
  options: TabOptions;
  /** The slash menu. `dismissed` holds the input it was closed on with Esc, so it stays closed until the text changes. */
  menu: { open: boolean; active: number; dismissed: string | null };
  /** Shown under the input: a refused file, or a hint. */
  message: ComposerMessage | null;
  /** The answer to the last typed question, with its citation count for "Check N citations". */
  reply: { text: string; citations: number } | null;
  /** The last typed message, for Up in an empty input. Typed text only, never a pasted brief. */
  lastSent: string | null;
  /** Said once, politely, to screen readers: "brief.pdf added". Never shown. */
  announcement: string | null;
  /** For chip ids. */
  nextId: number;
  /** The slash menu offers `/remember` (a member's chat). */
  remember: boolean;
  /** The slash menu offers `/send-for-signature` (a member's chat that can open a new agreement). */
  agreements: boolean;
  /** Citation checking isn't open here yet: nothing the box does by itself is a check. */
  checksOff: boolean;
}

export const INITIAL_COMPOSER: ComposerState = {
  input: "",
  chips: [],
  mode: DEFAULT_RUN_MODE,
  tab: "ask",
  options: INITIAL_TAB_OPTIONS,
  menu: { open: false, active: 0, dismissed: null },
  message: null,
  reply: null,
  lastSent: null,
  announcement: null,
  nextId: 1,
  remember: false,
  agreements: false,
  checksOff: false,
};

/**
 * The first state, with the remembered mode, so a stored Thorough never renders as Quick and a fast Send
 * can't run the wrong mode. Pass the value `usePersistentState` gives on this render: the default during
 * hydration (server-safe), the stored one on a later mount.
 */
export function initComposer(storedMode: string): ComposerState {
  const parsed = RunMode.safeParse(storedMode);
  return parsed.success ? { ...INITIAL_COMPOSER, mode: parsed.data } : INITIAL_COMPOSER;
}

export type ComposerAction =
  | { type: "input"; value: string }
  | { type: "paste"; text: string }
  | { type: "addFiles"; files: File[] }
  | { type: "remove"; id: string }
  | { type: "mode"; mode: RunMode }
  | { type: "tab"; tab: ComposerTab }
  | { type: "options"; options: Partial<TabOptions> }
  | { type: "menuMove"; delta: number }
  | { type: "menuClose" }
  | { type: "pickCommand" }
  | { type: "needDocument" }
  | { type: "asked"; text: string; citations: number }
  | { type: "setMatter"; matter: { id: string; name: string; locked: boolean; clientId?: string | null } | null }
  | { type: "setClient"; client: { id: string; name: string; locked: boolean } | null }
  | { type: "attachDocument"; document: { name: string; text: string } }
  | { type: "keptDocument"; document: { name: string } }
  /** `reads`: the firm's documents the question read. They stay for the next one, in place of the last one's. */
  | { type: "askSent"; reads?: readonly NamedRead[] }
  | { type: "sent" }
  | { type: "restore" }
  | { type: "dismissMessage" };

function withInput(state: ComposerState, value: string): ComposerState {
  const dismissed = state.menu.dismissed === value ? value : null;
  const open = dismissed === null && slashMatches(value, state).length > 0;
  return { ...state, input: value, menu: { open, active: 0, dismissed }, message: null, announcement: null };
}

/** Adds a chip unless a document is already attached. */
function addChip(from: ComposerState, make: (id: string) => ComposerChip): ComposerState {
  // A new document replaces the chat's kept one.
  const state = { ...from, chips: from.chips.filter((c) => c.kind !== "stored") };
  const held = documentChip(state);
  if (held && state.chips.filter(isDocumentChip).length >= MAX_CHIPS) {
    const name = held.kind === "file" ? held.file.name : held.name === PASTED_NAME ? "the pasted text" : held.name;
    return { ...state, message: { text: oneDocumentCopy(name), tone: "error" } };
  }
  const id = `chip-${state.nextId}`;
  const chip = make(id);
  return {
    ...state,
    chips: [...state.chips, chip],
    nextId: state.nextId + 1,
    message: null,
    reply: null,
    announcement: `${chip.name} added`,
  };
}

/** The chips with these documents of the firm's in place of the ones kept before. One that stays keeps its chip. */
export function withReads(state: ComposerState, reads: readonly NamedRead[]): ComposerState {
  const held = state.chips.filter(isRecordChip);
  if (held.length === 0 && reads.length === 0) return state;
  let nextId = state.nextId;
  const records = reads.map(
    (r): ComposerChip => held.find((c) => c.documentId === r.id && c.part === r.part) ?? { id: `chip-${nextId++}`, kind: "record", documentId: r.id, part: r.part, ...chipText(r.name, "", `Remove ${r.name}`) },
  );
  return { ...state, chips: [...state.chips.filter((c) => !isRecordChip(c)), ...records], nextId };
}

const wordCount = (text: string) => text.trim().split(/\s+/).filter(Boolean).length;

export function composerReducer(state: ComposerState, action: ComposerAction): ComposerState {
  switch (action.type) {
    case "input":
      return withInput(state, action.value);
    case "paste":
      if (!isLongPaste(action.text)) return state;
      return addChip(state, (id) => ({
        id,
        kind: "paste",
        text: action.text,
        ...chipText(PASTED_NAME, `${wordCount(action.text).toLocaleString("en-US")} words`, "Remove pasted text"),
      }));
    case "addFiles": {
      let next = state;
      let refusal: string | null = null;
      for (const file of action.files) {
        const problem = fileProblem(file);
        if (problem) {
          refusal ??= problem;
          continue;
        }
        const added = addChip(next, (id) => ({
          id,
          kind: "file",
          file,
          ...chipText(file.name, formatBytes(file.size), `Remove ${file.name}`),
        }));
        if (added.chips.length === next.chips.length) refusal ??= added.message?.text ?? null;
        next = added;
      }
      return {
        ...next,
        message: refusal ? { text: refusal, tone: "error" } : null,
        // A refusal is announced by the alert alone, never twice.
        announcement: next.chips.length > state.chips.length ? next.announcement : null,
      };
    }
    case "remove":
      return { ...state, chips: state.chips.filter((c) => c.id !== action.id || (isScopeChip(c) && c.locked)), message: null };
    // A matter or a client replaces whichever the chat was about: one scope at a time.
    case "setMatter": {
      const others = state.chips.filter((c) => !isScopeChip(c));
      if (!action.matter) return { ...state, chips: others };
      const { id, name, locked, clientId = null } = action.matter;
      const chip: ComposerChip = { id: `chip-${state.nextId}`, kind: "matter", matterId: id, clientId, locked, ...chipText(name, "Matter", `Remove ${name}`) };
      return { ...state, chips: [chip, ...others], nextId: state.nextId + 1 };
    }
    case "setClient": {
      const others = state.chips.filter((c) => !isScopeChip(c));
      if (!action.client) return { ...state, chips: others };
      const { id, name, locked } = action.client;
      const chip: ComposerChip = { id: `chip-${state.nextId}`, kind: "client", clientId: id, locked, ...chipText(name, "Client", `Remove ${name}`) };
      return { ...state, chips: [chip, ...others], nextId: state.nextId + 1 };
    }
    case "attachDocument":
      return addChip(state, (id) => ({
        id,
        kind: "paste",
        text: action.document.text,
        ...chipText(action.document.name, `${wordCount(action.document.text).toLocaleString("en-US")} words`, `Remove ${action.document.name}`),
      }));
    case "keptDocument":
      return addChip(state, (id) => ({ id, kind: "stored", ...chipText(action.document.name, "Kept with this chat", `Remove ${action.document.name}`) }));
    case "askSent":
      return {
        ...withReads(state, action.reads ?? []),
        input: "",
        // A follow-up is most often a plain question: Research and Strategy are chosen each time, not left on.
        tab: "ask",
        menu: INITIAL_COMPOSER.menu,
        message: null,
        reply: null,
        announcement: null,
        lastSent: state.input.trim() ? state.input : state.lastSent,
      };
    case "mode":
      return state.mode === action.mode ? state : { ...state, mode: action.mode };
    case "tab":
      // What is typed and attached stays; a hint about the tab left behind doesn't.
      return state.tab === action.tab ? state : { ...state, tab: action.tab, message: null, announcement: null };
    case "options":
      return { ...state, options: { ...state.options, ...action.options } };
    case "menuMove": {
      const n = slashMatches(state.input, state).length;
      if (!state.menu.open || n === 0) return state;
      return { ...state, menu: { ...state.menu, active: (((state.menu.active + action.delta) % n) + n) % n } };
    }
    case "menuClose":
      return { ...state, menu: { open: false, active: 0, dismissed: state.input } };
    case "pickCommand":
      return { ...state, input: "", menu: { open: false, active: 0, dismissed: null } };
    case "needDocument":
      return { ...state, message: { text: NEED_DOCUMENT_COPY, tone: "hint" } };
    case "asked":
      return {
        ...state,
        input: "",
        menu: INITIAL_COMPOSER.menu,
        message: null,
        reply: { text: action.text, citations: action.citations },
        lastSent: action.text,
      };
    case "sent": {
      // Text typed beside a document wasn't sent with it: keep it in the input rather than lose it.
      const keepInput = state.chips.some(isDocumentChip);
      return {
        ...state,
        input: keepInput ? state.input : "",
        // The matter or client stays: it belongs to the chat, not to one check.
        chips: state.chips.filter(isScopeChip),
        menu: INITIAL_COMPOSER.menu,
        message: null,
        reply: null,
        announcement: null,
        lastSent: !keepInput && state.input.trim() ? state.input : state.lastSent,
      };
    }
    case "restore":
      return state.input === "" && state.lastSent ? withInput(state, state.lastSent) : state;
    case "dismissMessage":
      return state.message ? { ...state, message: null } : state;
  }
}

// ---------------------------------------------------------------------------------------------

/** How deep the next check or answer goes: the remembered depth, or Research's and Strategy's own. */
export const depthOf = (state: ComposerState): RunMode => (isDeepTab(state.tab) ? state.options.deepMode : state.mode);

/**
 * A document is attached and the input holds text that isn't a slash command: that text won't be sent.
 * Never with chat on, where the text is sent as a question about the document, except on Citations.
 */
export function typedTextNotSent(state: ComposerState, chatOn = false): boolean {
  if (chatOn && state.tab !== "citations") return false;
  return state.chips.some(isDocumentChip) && state.input.trim().length > 0 && slashMatches(state.input, state).length === 0;
}

export function canSend(state: ComposerState): boolean {
  // Research and Strategy answer what is typed: a document alone says nothing about what to look for.
  if (isDeepTab(state.tab)) return state.input.trim().length > 0;
  // A kept document alone can't be checked (its text isn't here): it goes only with a question.
  return state.chips.some((c) => c.kind === "file" || c.kind === "paste") || state.input.trim().length > 0;
}

export type Submission =
  | { kind: "none" }
  | { kind: "check"; input: CheckInput }
  | { kind: "question"; text: string; citations: number }
  | { kind: "ask"; ask: ChatAsk };

export interface ChatSubmitOptions {
  /** Chat is on (`chatOn` on the server): questions are answered. */
  chatOn?: boolean;
  /** The check on screen's document, sent with a question when nothing is attached. */
  currentDocument?: { name: string; text: string } | null;
  /** The words ask something outright, so two citations in them are a question and not a brief to check. */
  asks?: boolean;
}

/** A question as it's sent: the words, with the document, the depth and the matter as they stand. */
export function chatAsk(state: ComposerState, text: string, currentDocument: { name: string; text: string } | null = null): ChatAsk {
  const chip = documentChip(state);
  const document: ChatDocument | null = chip
    ? chip.kind === "file"
      ? { name: chip.file.name, file: chip.file }
      : chip.kind === "stored"
        ? { name: chip.name, kept: true }
        : { name: chip.name, text: chip.text }
    : currentDocument;
  const matter = state.chips.find((c) => c.kind === "matter");
  const focus = focusOf(state.tab, state.options);
  return { text: text.trim(), mode: depthOf(state), document, matterId: matter?.kind === "matter" ? matter.matterId : null, ...(focus ? { focus } : {}) };
}

/**
 * What Send does. An attached document with nothing typed is checked. Typed text that looks like a brief
 * (two or more citations, or long with one) is checked too. Anything else is a question: with chat on, a
 * chat turn (with the attached document, else the current check's); with chat off, it isn't answered yet.
 * The other tabs say it outright: Research and Strategy always ask, and Citations always checks (text with no
 * citation in it is nothing to check).
 */
export function submission(state: ComposerState, opts: ChatSubmitOptions = {}): Submission {
  const chip = documentChip(state);
  const text = state.input;
  const mode = depthOf(state);
  const focus = focusOf(state.tab, state.options);
  const asking = opts.chatOn === true && state.tab !== "citations" && text.trim().length > 0 && slashMatches(text, state).length === 0;
  if (asking && (focus || chip || opts.asks || !briefPasteOffer(text))) return { kind: "ask", ask: chatAsk(state, text, opts.currentDocument) };
  if (focus) return { kind: "none" };
  if (chip?.kind === "file") return { kind: "check", input: { file: chip.file, mode } };
  if (chip?.kind === "paste") return { kind: "check", input: { text: chip.text, name: chip.name, mode } };
  if (!text.trim()) return { kind: "none" };
  if (state.tab === "citations") return countCitations(text) > 0 ? { kind: "check", input: { text, mode } } : { kind: "none" };
  if (briefPasteOffer(text)) return { kind: "check", input: { text, mode } };
  return { kind: "question", text, citations: countCitations(text) };
}

/** "In context: 1 file · Quick": what will be read and the mode. A document handed over goes by its name. `named` is what the sentence itself names. */
export function statusLine(state: ComposerState, chatOn = false, named: readonly string[] = []): string {
  const files = state.chips.filter((c) => c.kind === "file").length;
  const given = state.chips.flatMap((c) => (c.kind === "paste" ? [c.name === PASTED_NAME ? "pasted text" : c.name] : []));
  const scope = state.chips.find(isScopeChip);
  const parts = [files ? `${files} ${files === 1 ? "file" : "files"}` : null, ...given, scope?.name, ...named].filter(Boolean);
  const context = parts.length ? `In context: ${parts.join(", ")}` : "Nothing in context";
  const note = typedTextNotSent(state, chatOn) ? " · typed text not sent" : "";
  return `${context}${note} · ${MODE_LABELS[depthOf(state)]}`;
}
