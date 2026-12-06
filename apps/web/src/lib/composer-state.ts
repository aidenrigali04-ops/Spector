import { briefPasteOffer, countCitations, DEFAULT_RUN_MODE, MODE_LABELS, RunMode } from "@spector/core";
import type { CheckInput } from "./check-session";
import { PASTED_NAME } from "./check-session";
import { fileProblem, formatBytes } from "./run-ui";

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
export const NOTHING_TO_SEND_COPY = "Type a message, paste a brief or add a file to send.";
export const STOP_TITLE = "Stop following this check?";
export const STOP_DESCRIPTION = "It will finish in the background.";
export const STOP_RECENT_COPY = "You'll find it under Recent.";
export const STOP_LABEL = "Stop following";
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
];

const SLASH_QUERY = /^\/(\S*)$/;

/** The commands matching the input, when the input is a slash command being typed; else none. */
export function slashMatches(input: string): SlashCommand[] {
  const query = SLASH_QUERY.exec(input)?.[1];
  if (query === undefined) return [];
  const q = query.toLowerCase();
  return SLASH_COMMANDS.filter(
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

export type ComposerChip = ({ id: string; kind: "file"; file: File } | { id: string; kind: "paste"; text: string }) & ChipText;

const chipText = (name: string, detail: string, removeLabel: string): ChipText => ({
  name,
  detail,
  label: `${name} · ${detail}`,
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
  mode: RunMode;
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
}

export const INITIAL_COMPOSER: ComposerState = {
  input: "",
  chips: [],
  mode: DEFAULT_RUN_MODE,
  menu: { open: false, active: 0, dismissed: null },
  message: null,
  reply: null,
  lastSent: null,
  announcement: null,
  nextId: 1,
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
  | { type: "menuMove"; delta: number }
  | { type: "menuClose" }
  | { type: "pickCommand" }
  | { type: "needDocument" }
  | { type: "asked"; text: string; citations: number }
  | { type: "sent" }
  | { type: "restore" }
  | { type: "dismissMessage" };

function withInput(state: ComposerState, value: string): ComposerState {
  const dismissed = state.menu.dismissed === value ? value : null;
  const open = dismissed === null && slashMatches(value).length > 0;
  return { ...state, input: value, menu: { open, active: 0, dismissed }, message: null, announcement: null };
}

/** Adds a chip unless a document is already attached. */
function addChip(state: ComposerState, make: (id: string) => ComposerChip): ComposerState {
  const held = state.chips[0];
  if (state.chips.length >= MAX_CHIPS && held) {
    const name = held.kind === "file" ? held.file.name : "the pasted text";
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
      return { ...state, chips: state.chips.filter((c) => c.id !== action.id), message: null };
    case "mode":
      return state.mode === action.mode ? state : { ...state, mode: action.mode };
    case "menuMove": {
      const n = slashMatches(state.input).length;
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
      const keepInput = state.chips.length > 0;
      return {
        ...state,
        input: keepInput ? state.input : "",
        chips: [],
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

/** A document is attached and the input holds text that isn't a slash command: that text won't be sent. */
export function typedTextNotSent(state: ComposerState): boolean {
  return state.chips.length > 0 && state.input.trim().length > 0 && slashMatches(state.input).length === 0;
}

export function canSend(state: ComposerState): boolean {
  return state.chips.length > 0 || state.input.trim().length > 0;
}

export type Submission =
  | { kind: "none" }
  | { kind: "check"; input: CheckInput }
  | { kind: "question"; text: string; citations: number };

/**
 * What Send does. An attached document is checked. Typed text that looks like a brief (two or more
 * citations, or long with one) is checked too. Anything else is a question, which isn't answered yet.
 */
export function submission(state: ComposerState): Submission {
  const chip = state.chips[0];
  if (chip?.kind === "file") return { kind: "check", input: { file: chip.file, mode: state.mode } };
  if (chip?.kind === "paste") return { kind: "check", input: { text: chip.text, name: PASTED_NAME, mode: state.mode } };
  const text = state.input;
  if (!text.trim()) return { kind: "none" };
  if (briefPasteOffer(text)) return { kind: "check", input: { text, mode: state.mode } };
  return { kind: "question", text, citations: countCitations(text) };
}

/** "In context: 1 file · Quick": what will be read and the mode, from the state alone. */
export function statusLine(state: ComposerState): string {
  const files = state.chips.filter((c) => c.kind === "file").length;
  const pasted = state.chips.some((c) => c.kind === "paste");
  const parts = [files ? `${files} ${files === 1 ? "file" : "files"}` : null, pasted ? "pasted text" : null].filter(Boolean);
  const context = parts.length ? `In context: ${parts.join(", ")}` : "Nothing in context";
  const note = typedTextNotSent(state) ? " · typed text not sent" : "";
  return `${context}${note} · ${MODE_LABELS[state.mode]}`;
}
