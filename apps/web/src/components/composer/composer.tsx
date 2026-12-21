"use client";

import {
  Button,
  Chip,
  Dialog,
  DialogClose,
  FOCUS_RING,
} from "@/components/ui";
import type { FilingTarget } from "@/lib/check-filing";
import type { CheckInput } from "@/lib/check-session";
import { cn } from "@/lib/cn";
import {
  ANSWERS_NOT_OPEN_COPY,
  canSend,
  checkCitationsLabel,
  composerReducer,
  depthOf,
  initComposer,
  isDocumentChip,
  isLongPaste,
  isScopeChip,
  NOTHING_TO_RESEARCH_COPY,
  NOTHING_TO_SEND_COPY,
  slashMatches,
  statusLine,
  STOP_DESCRIPTION,
  STOP_LABEL,
  STOP_KEEP_LABEL,
  STOP_ONGOING_LABEL,
  STOP_TITLE,
  submission,
  TYPED_TEXT_NOT_SENT_COPY,
  typedTextNotSent,
  type ChatAsk,
  type ComposerState,
  type SlashCommand,
  type Submission,
} from "@/lib/composer-state";
import { isDeepTab, tabInfo } from "@/lib/composer-tabs";
import { sameScope, UNFILED, type ChatScope } from "@/lib/chat-scope";
import { IntegrationsButton } from "@/components/integrations/integrations-overlay";
import { contextLineText } from "@/components/chat/context-line";
import { fileProblem } from "@/lib/run-ui";
import { usePersistentState } from "@/lib/use-persistent-state";
import { DEFAULT_RUN_MODE, MODE_LABELS, RunMode } from "@spector/core";
import { ArrowUp, FileUp, MessageSquare, Paperclip, Square } from "lucide-react";
import {
  useEffect,
  useId,
  useReducer,
  useRef,
  useState,
  type ClipboardEvent,
  type KeyboardEvent,
} from "react";
import {
  atQuery,
  ChatPickerList,
  filterChats,
  PICK_LIMIT_COPY,
  pickerOptionId,
  RECALL_PICK_LIMIT,
  shortDate,
  useRecentChats,
  type PickerChat,
} from "./chat-picker";
import { ContextChips } from "./context-chips";
import { MatterPicker } from "./matter-picker";
import { BAR_CHIP, ModeSelect } from "./mode-select";
import { ModeTabs, TabOptionPills, tabId } from "./mode-tabs";
import { DEBRIEF_PROMPT, QuickActions, REVIEW_PROMPT } from "./quick-actions";
import { optionId, SlashMenu } from "./slash-menu";

const ACCEPT = ".pdf,.docx,.doc,.txt,image/*";
export const MODE_KEY = "spector:mode";
export const FILE_KINDS_COPY = "PDF, Word, text or a photo, up to 4 MB";
export const PLACEHOLDER = "Paste a brief, add a file, or type / for actions";
export const MATTER_PLACEHOLDER = "Ask about this matter…";
export const CLIENT_PLACEHOLDER = "Ask about this client…";
export const DOCUMENT_PLACEHOLDER = "Ask about this document…";
export const STOP_ANSWER_LABEL = "Stop answering";

/** The input's hint: the tab's own words; on Ask, what the next question is about, a document first, then the chat's matter. */
export function composerPlaceholder(state: ComposerState, chatOn: boolean): string {
  if (!chatOn) return PLACEHOLDER;
  if (state.tab !== "ask") return tabInfo(state.tab).placeholder;
  if (state.chips.some(isDocumentChip)) return DOCUMENT_PLACEHOLDER;
  if (state.chips.some((c) => c.kind === "matter")) return MATTER_PLACEHOLDER;
  if (state.chips.some((c) => c.kind === "client")) return CLIENT_PLACEHOLDER;
  return tabInfo("ask").placeholder;
}

/** The send button's words: the tab's, or "Check citations" when what's there would be checked rather than asked. */
export function sendLabel(state: ComposerState, kind: Submission["kind"]): string {
  return tabInfo(state.tab === "ask" && kind === "check" ? "citations" : state.tab).send;
}

export interface ComposerProps {
  /** Text to start with: the shell's New chat or a module's "start in chat" hands it over. */
  initialText?: string;
  /** Starts a check. Resolves true once the run has started; the composer then clears. */
  onStart: (input: CheckInput) => Promise<boolean>;
  /** A start request is in flight: Send waits. */
  starting: boolean;
  /** A check is running in this session: Esc offers to stop it. */
  running: boolean;
  /** A stop is under way: the stop control reads "Stopping…" and is off until the check ends or the stop fails. */
  stopping?: boolean;
  /** Stop the running check on the server (the session's `stop`); called once when the offer is confirmed. */
  onStop: () => void | Promise<void>;
  /** The viewer may stop the running check (they ran it). False on a colleague's check: no Stop, and Esc offers nothing. Default true. */
  canStop?: boolean;
  /** A new session: show the suggestion row under the composer. */
  firstRun?: boolean;
  /** Chat is on (C4): a typed question is answered. Left out: chat is off and nothing changes. */
  chat?: ComposerChat;
}

export interface ComposerChat {
  /** Sends a question, with what it is about (its client or matter chip, else unfiled). Resolves true once it is on its way; the input then clears. */
  onAsk: (ask: ChatAsk, scope: ChatScope) => Promise<boolean>;
  /** The check on screen's document, sent with a question when nothing is attached. */
  currentDocument?: { name: string; text: string } | null;
  /** The chat's matter, shown as a chip, with the client it was picked under (null or left out where unknown); `locked` once the chat has a message. */
  matter?: { id: string; name: string; locked: boolean; clientId?: string | null } | null;
  /** The chat's client when no matter is chosen (D1), shown as a chip; ignored beside `matter`. */
  client?: { id: string; name: string; locked: boolean } | null;
  /** The client or matter chip changed (picked, removed): Home keeps it in its address, so a reload or Back keeps it. */
  onScopeChange?: (scope: ChatScope) => void;
  /** A document to start with (handed over from a check, or kept from the chat's last question). */
  initialDocument?: { name: string; text: string } | null;
  /** The chat's stored document after a reload (its name only): a chip that keeps it attached until removed. */
  storedDocument?: { name: string } | null;
  /** A document chip was removed: the chat's stored document is cleared on the server. */
  onDocumentRemoved?: () => void;
  /** Filed checks the matter's answers read. */
  filedChecks?: number;
  /**
   * Inside a chat: the status line under the composer says what the next answer reads ("Reads brief.pdf ·
   * Quick") instead of "In context: …". Left out on the first screen. Nothing is added inside the form.
   */
  reads?: boolean;
  /** A signed-in member's chat: the slash menu offers `/remember`, sent as typed (C6). */
  remember?: boolean;
  /**
   * The slash menu offers `/send-for-signature`: picked, the input clears and this opens a new agreement (the
   * chat's client and matter filled in). Nothing is sent to the chat.
   */
  onStartAgreement?: () => void;
  /**
   * A next prompt picked under an answer: sent once per `key`, as if it were typed and sent now, with the
   * attached document, the mode and the matter as they stand; what is typed stays in place. Nothing is sent
   * while a turn is on its way, or when the text isn't a question.
   */
  prompt?: { text: string; key: number } | null;
  /** An answer is being written: the send button becomes a stop button that calls `onStopAnswer`. */
  answering?: boolean;
  onStopAnswer?: () => void;
  /**
   * The @ picker (chat recall): an @ at a word start lists recent chats, and the picked ones go with the next
   * question as `recall`. `chatId`: the chat in view, never offered (null before it exists).
   */
  recall?: { chatId: string | null };
  /** The member's matters, for "Client" on the first screen. Left out in a chat, whose matter is set from its menu. */
  matters?: () => Promise<FilingTarget[]>;
}

/** What the chips say the chat is about, as a chat is started on it: its client, its matter, or nothing yet. */
export function chosenScope(state: ComposerState): ChatScope {
  const chip = state.chips.find(isScopeChip);
  if (chip?.kind === "matter") return { kind: "matter", matter: { id: chip.matterId, name: chip.name }, clientId: chip.clientId };
  if (chip?.kind === "client") return { kind: "client", client: { id: chip.clientId, name: chip.name } };
  return UNFILED;
}

/** The first state with the chat's matter and starting document as chips. */
function initWithChat(
  storedMode: string,
  chat: ComposerChat | undefined,
  initialText = "",
): ComposerState {
  let state = initComposer(storedMode);
  if (initialText) state = { ...state, input: initialText };
  if (chat?.remember) state = { ...state, remember: true };
  if (chat?.onStartAgreement) state = { ...state, agreements: true };
  if (chat?.matter) state = composerReducer(state, { type: "setMatter", matter: chat.matter });
  else if (chat?.client) state = composerReducer(state, { type: "setClient", client: chat.client });
  if (chat?.initialDocument)
    state = {
      ...composerReducer(state, { type: "attachDocument", document: chat.initialDocument }),
      announcement: null,
    };
  else if (chat?.storedDocument)
    state = { ...composerReducer(state, { type: "keptDocument", document: chat.storedDocument }), announcement: null };
  return state;
}

/**
 * The composer: the one input that is the front door to everything. It holds the typed message, the
 * context chips (one file or one pasted brief), the mode and the slash menu (`composerReducer`).
 * Pasted text and files stay in memory only; the mode is the only thing remembered between visits.
 */
export function Composer({
  onStart,
  starting,
  running,
  stopping = false,
  onStop,
  canStop = true,
  firstRun = false,
  chat,
  initialText,
}: ComposerProps) {
  const [storedMode, setStoredMode] = usePersistentState(MODE_KEY, DEFAULT_RUN_MODE);
  // Start in the remembered mode (the default while hydrating, then the effect below catches up).
  const [state, dispatch] = useReducer(composerReducer, storedMode, (mode) =>
    initWithChat(mode, chat, initialText),
  );
  const [confirmStop, setConfirmStop] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [pickingMatter, setPickingMatter] = useState(false);
  // "Review document" opened the file picker: its words go in with the file, and not at all if none is chosen.
  const reviewNext = useRef(false);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const sending = useRef(false);
  const id = useId();
  const listboxId = `${id}-actions`;
  const pickerId = `${id}-chats`;
  const reasonId = `${id}-reason`;
  const statusId = `${id}-status`;

  // The client or matter chip, told to the page as it changes (Home keeps it in its address). Not on the first render:
  // that scope came from the page.
  const scopeNow = chosenScope(state);
  const toldScope = useRef(scopeNow);
  const onScopeChange = chat?.onScopeChange;
  useEffect(() => {
    if (sameScope(toldScope.current, scopeNow)) return;
    toldScope.current = scopeNow;
    onScopeChange?.(scopeNow);
  }, [scopeNow, onScopeChange]);

  // During hydration the stored mode arrives one render late (the server renders the default).
  useEffect(() => {
    const parsed = RunMode.safeParse(storedMode);
    if (parsed.success) dispatch({ type: "mode", mode: parsed.data });
  }, [storedMode]);

  const matches = slashMatches(state.input, state);
  const menuOpen = state.menu.open && matches.length > 0;
  const active = matches[Math.min(state.menu.active, matches.length - 1)];
  const sendable = canSend(state) && !starting;
  // What Send would do, for its words: a brief typed or attached on Ask is checked, not asked.
  const would = submission(state, { chatOn: chat !== undefined, currentDocument: chat?.currentDocument ?? null });
  const sendWords = starting ? "Starting…" : sendLabel(state, would.kind);

  // The @ picker: where the caret is, an @ whose list Esc closed, the picked chats and a refused pick's notice.
  const [caret, setCaret] = useState<number | null>(null);
  const [dismissed, setDismissed] = useState<number | null>(null);
  const [picked, setPicked] = useState<PickerChat[]>([]);
  const [pickNotice, setPickNotice] = useState<string | null>(null);
  const [pickActive, setPickActive] = useState(0);
  const placeCaret = useRef<number | null>(null);
  const at = chat?.recall && caret !== null && !menuOpen ? atQuery(state.input, caret) : null;
  const recentChats = useRecentChats(at !== null, chat?.recall?.chatId ?? null);
  const pickOptions = at && at.at !== dismissed ? filterChats(recentChats, at.text, picked.map((c) => c.id)) : [];
  const pickerOpen = pickOptions.length > 0;
  const pickCurrent = Math.min(pickActive, pickOptions.length - 1);
  // A new @query starts at the top of its list.
  const typedAt = at ? `${at.at}:${at.text}` : "";
  const [pickShownFor, setPickShownFor] = useState(typedAt);
  if (pickShownFor !== typedAt) {
    setPickShownFor(typedAt);
    setPickActive(0);
  }
  useEffect(() => {
    if (placeCaret.current === null || !textarea.current) return;
    textarea.current.setSelectionRange(placeCaret.current, placeCaret.current);
    setCaret(placeCaret.current);
    placeCaret.current = null;
  }, [state.input]);

  const readCaret = (el: HTMLTextAreaElement) => setCaret(el.selectionStart === el.selectionEnd ? el.selectionStart : null);

  /** A pick takes the @query out of the text and adds the chat as a token; a fourth is refused. */
  function pickChat(c: PickerChat) {
    if (!at || caret === null) return;
    if (picked.length >= RECALL_PICK_LIMIT) {
      setPickNotice(PICK_LIMIT_COPY);
      setDismissed(at.at);
      return;
    }
    setPicked((p) => [...p, c]);
    setPickNotice(null);
    placeCaret.current = at.at;
    dispatch({ type: "input", value: state.input.slice(0, at.at) + state.input.slice(caret) });
  }

  const focusInput = () => textarea.current?.focus({ preventScroll: true });

  async function run(sub: Submission) {
    if (sub.kind === "none") return;
    if (sub.kind === "question") {
      dispatch({ type: "asked", text: sub.text, citations: sub.citations });
      return;
    }
    if (starting || sending.current) return;
    if (sub.kind === "ask") {
      if (!chat) return;
      sending.current = true;
      const ask = picked.length > 0 ? { ...sub.ask, recall: picked.map((c) => c.id) } : sub.ask;
      try {
        if (await chat.onAsk(ask, chosenScope(state))) {
          dispatch({ type: "askSent" });
          // The picked chats go with that question only.
          setPicked([]);
          setPickNotice(null);
        }
      } finally {
        sending.current = false;
      }
      return;
    }
    sending.current = true;
    setConfirmStop(false); // an offer left over from a check that ended must not open on the next one
    try {
      if (await onStart(sub.input)) dispatch({ type: "sent" });
    } finally {
      sending.current = false;
    }
  }

  async function sendText(text: string): Promise<boolean> {
    if (!chat || starting || sending.current) return false;
    // A next prompt is a plain question, whichever tab is in front.
    const sub = submission({ ...state, input: text, tab: "ask" }, { chatOn: true, currentDocument: chat.currentDocument ?? null });
    if (sub.kind !== "ask") return false;
    sending.current = true;
    try {
      return await chat.onAsk(sub.ask, chosenScope(state));
    } finally {
      sending.current = false;
    }
  }

  // A next prompt picked under an answer is sent once, through the same path as a typed question.
  const promptSent = useRef<number | null>(null);
  const prompt = chat?.prompt ?? null;
  useEffect(() => {
    if (!prompt || promptSent.current === prompt.key) return;
    promptSent.current = prompt.key;
    void sendText(prompt.text);
    // Once per picked prompt.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prompt?.key]);

  function send() {
    if (!sendable) return;
    // Citations with nothing to check in what was typed: say what it needs, and keep the text.
    if (would.kind === "none") dispatch({ type: "needDocument" });
    else void run(would);
  }

  /** Puts a quick action's words in an empty input, the caret after them; never over what someone has typed. */
  function startWith(text: string) {
    dispatch({ type: "tab", tab: "ask" });
    if (!state.input.trim()) {
      placeCaret.current = text.length;
      dispatch({ type: "input", value: text });
    }
    focusInput();
  }

  function reviewDocument() {
    if (state.chips.some(isDocumentChip)) return startWith(REVIEW_PROMPT);
    reviewNext.current = true;
    fileInput.current?.click();
  }

  function debriefClient() {
    startWith(DEBRIEF_PROMPT);
    // The debrief goes on the client's matter: ask which, unless one is chosen. The caret is in the notes after.
    if (chat?.matters && chosenScope(state).kind !== "matter") setPickingMatter(true);
  }

  function pick(command: SlashCommand) {
    dispatch({ type: "pickCommand" });
    focusInput();
    switch (command.id) {
      case "cite-check":
        if (state.chips.some((c) => c.kind === "file" || c.kind === "paste")) void run(submission({ ...state, input: "", tab: "citations" }));
        else {
          if (chat) dispatch({ type: "tab", tab: "citations" });
          dispatch({ type: "needDocument" });
        }
        break;
      case "remember":
        // What to remember is typed after the command; the menu stays closed once a space follows it.
        dispatch({ type: "input", value: `${command.name} ` });
        break;
      case "send-for-signature":
        chat?.onStartAgreement?.();
        break;
    }
  }

  function addFiles(files: File[]) {
    if (files.length === 0) return;
    const review = reviewNext.current;
    reviewNext.current = false;
    // A refused file leaves the input as it was: the refusal is under it.
    if (review && files.some((f) => fileProblem(f) === null)) startWith(REVIEW_PROMPT);
    dispatch({ type: "addFiles", files });
    focusInput();
  }

  function onPaste(e: ClipboardEvent<HTMLTextAreaElement>) {
    const text = e.clipboardData?.getData("text") ?? "";
    if (!isLongPaste(text)) return;
    e.preventDefault();
    dispatch({ type: "paste", text });
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    const enter = e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing;
    if (pickerOpen && at) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        setPickActive((pickCurrent + (e.key === "ArrowDown" ? 1 : pickOptions.length - 1)) % pickOptions.length);
        return;
      }
      if (enter || (e.key === "Tab" && !e.shiftKey)) {
        e.preventDefault();
        pickChat(pickOptions[pickCurrent]!);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault(); // closes the list only, and keeps the text
        setDismissed(at.at);
        return;
      }
    }
    if (menuOpen) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        dispatch({ type: "menuMove", delta: e.key === "ArrowDown" ? 1 : -1 });
        return;
      }
      if (enter && active) {
        e.preventDefault();
        pick(active);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault(); // closes the menu only, not the run or a panel
        dispatch({ type: "menuClose" });
        return;
      }
    }
    if (e.key === "ArrowUp" && state.input === "" && state.lastSent) {
      e.preventDefault();
      dispatch({ type: "restore" });
      return;
    }
    if (enter) {
      e.preventDefault();
      send();
    }
  }

  // Esc anywhere in the composer, while a check runs (and isn't already stopping), offers to stop it.
  function onComposerKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key !== "Escape" || e.defaultPrevented || !running || !canStop || stopping) return;
    // Esc in a menu (portalled, but still bubbling through React) closes that menu only.
    if (!e.currentTarget.contains(e.target as Node)) return;
    e.preventDefault();
    setConfirmStop(true);
  }

  // The whole window takes dropped files.
  useEffect(() => {
    let depth = 0;
    const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes("Files");
    const enter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth++;
      setDragging(true);
    };
    const leave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth = Math.max(0, depth - 1);
      if (depth === 0) setDragging(false);
    };
    const over = (e: DragEvent) => {
      if (hasFiles(e)) e.preventDefault();
    };
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth = 0;
      setDragging(false);
      dispatch({ type: "addFiles", files: Array.from(e.dataTransfer?.files ?? []) });
      textarea.current?.focus({ preventScroll: true });
    };
    window.addEventListener("dragenter", enter);
    window.addEventListener("dragleave", leave);
    window.addEventListener("dragover", over);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragenter", enter);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("dragover", over);
      window.removeEventListener("drop", drop);
    };
  }, []);

  const depth = (
    <ModeSelect
      value={depthOf(state)}
      models={chat !== undefined}
      onChange={(mode) => {
        if (isDeepTab(state.tab)) return dispatch({ type: "options", options: { deepMode: mode } });
        dispatch({ type: "mode", mode });
        setStoredMode(mode);
      }}
    />
  );

  return (
    <>
      <div className="group/composer flex flex-col gap-2" onKeyDown={onComposerKeyDown}>
        <div className="relative">
          {pickerOpen ? (
            <ChatPickerList
              id={pickerId}
              chats={pickOptions}
              active={pickCurrent}
              onPick={(c) => {
                pickChat(c);
                focusInput();
              }}
              onHover={setPickActive}
              className="absolute bottom-full left-0 mb-2"
            />
          ) : null}
          <SlashMenu
            id={listboxId}
            open={menuOpen}
            commands={matches}
            active={state.menu.active}
            onPick={pick}
          />
          {chat ? (
            <div className="@container flex items-end justify-between gap-1">
              <ModeTabs
                base={id}
                value={state.tab}
                onChange={(tab) => dispatch({ type: "tab", tab })}
                onPointerPick={focusInput}
              />
              {depth}
            </div>
          ) : null}
          <form
            id={chat ? `${id}-panel` : undefined}
            role={chat ? "tabpanel" : undefined}
            aria-labelledby={chat ? tabId(id, state.tab) : undefined}
            onSubmit={(e) => {
              e.preventDefault();
              send();
            }}
            className={cn(
              // 12px inside on every side; chips, the input text and the control row all start on that edge.
              // One edge only: the shell's field border, with a soft lift that has no ring of its own.
              "flex flex-col gap-2 rounded-2xl border border-line-strong bg-card p-3 shadow-raise transition-[border-color,box-shadow] duration-[var(--dur)] ease-out",
              // The first tab stands on the box's corner, so that corner is square while it is in front.
              chat && state.tab === "ask" && "rounded-tl-none",
              // The soft halo outside a --ring edge (3:1) marks focus anywhere in the bar.
              "focus-within:border-ring focus-within:shadow-halo",
              // Forced colours drop the halo: a transparent outline, painted in the system colour, marks focus there.
              "focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-solid focus-within:outline-transparent forced-colors:focus-within:outline-[Highlight]",
            )}
          >
            {chat && (!chat.reads || isDeepTab(state.tab)) ? (
              <div className="flex min-h-7 flex-wrap items-center gap-2 px-1">
                {/* In a chat the line is only for the options: the tabs are known by then. */}
                {chat.reads ? null : <p className="mr-1 text-sm text-muted">{tabInfo(state.tab).description}</p>}
                <TabOptionPills tab={state.tab} options={state.options} onChange={(options) => dispatch({ type: "options", options })} />
              </div>
            ) : null}
            <ContextChips
              chips={state.chips}
              onRemove={(chipId) => {
                const removed = state.chips.find((c) => c.id === chipId);
                dispatch({ type: "remove", id: chipId });
                if (removed && isDocumentChip(removed)) chat?.onDocumentRemoved?.();
              }}
              focusInput={focusInput}
            />
            {picked.length > 0 ? (
              <ul aria-label="Chats to use" className="flex flex-wrap gap-2 px-1 pt-1">
                {picked.map((c) => (
                  <li key={c.id} className="max-w-full">
                    <Chip
                      label={c.title}
                      detail={shortDate(c.updatedAt)}
                      removeLabel={`Remove ${c.title}`}
                      icon={<MessageSquare />}
                      onRemove={() => {
                        setPicked((p) => p.filter((x) => x.id !== c.id));
                        setPickNotice(null);
                        focusInput();
                      }}
                    />
                  </li>
                ))}
              </ul>
            ) : null}
            <label htmlFor={`${id}-input`} className="sr-only">
              Message Spector
            </label>
            <textarea
              ref={textarea}
              id={`${id}-input`}
              rows={1}
              value={state.input}
              onChange={(e) => {
                dispatch({ type: "input", value: e.target.value });
                readCaret(e.target);
                // Another @ opens its list again.
                if (dismissed !== null && atQuery(e.target.value, e.target.selectionStart)?.at !== dismissed) setDismissed(null);
              }}
              onSelect={(e) => readCaret(e.currentTarget)}
              onBlur={() => setCaret(null)}
              onPaste={onPaste}
              onKeyDown={onKeyDown}
              placeholder={composerPlaceholder(state, chat !== undefined)}
              role="combobox"
              aria-autocomplete="list"
              aria-haspopup="listbox"
              aria-expanded={menuOpen || pickerOpen}
              aria-controls={pickerOpen ? pickerId : listboxId}
              aria-activedescendant={
                pickerOpen
                  ? pickerOptionId(pickerId, pickCurrent)
                  : menuOpen && active
                    ? optionId(listboxId, active)
                    : undefined
              }
              aria-describedby={statusId}
              // A bare field inside the bar: no box of its own, the shell's field text.
              className="max-h-[40dvh] min-h-12 w-full resize-none border-0 bg-transparent px-1 py-1 font-sans text-base text-ink outline-none placeholder:text-faint [field-sizing:content]"
            />
            <div className="flex items-center gap-2">
              {/* Pulled out by the chips' own padding, so their icons start on the text's edge. */}
              <div className="-ml-2 flex items-center">
                <button
                  type="button"
                  aria-label="Attach a file"
                  title={FILE_KINDS_COPY}
                  onClick={() => {
                    reviewNext.current = false;
                    fileInput.current?.click();
                  }}
                  className={cn(BAR_CHIP, "max-sm:size-9 max-sm:justify-center max-sm:px-0")}
                >
                  <Paperclip aria-hidden className="size-4" />
                  <span className="max-sm:hidden">Attach</span>
                </button>
                <input
                  ref={fileInput}
                  type="file"
                  accept={ACCEPT}
                  hidden
                  onChange={(e) => {
                    addFiles(Array.from(e.target.files ?? []));
                    e.target.value = "";
                  }}
                />
                {chat?.matters ? (
                  <MatterPicker
                    load={chat.matters}
                    open={pickingMatter}
                    onOpenChange={setPickingMatter}
                    onPick={(m) => dispatch({ type: "setMatter", matter: { id: m.id, name: m.name, locked: false, clientId: m.clientId } })}
                    focusInput={focusInput}
                  />
                ) : null}
                {chat ? null : depth}
              </div>
              <div className="flex-1" />
              {running && canStop ? (
                <Button
                  variant="secondary"
                  size="sm"
                  className="h-9 rounded-full text-sm"
                  disabled={stopping}
                  onClick={() => setConfirmStop(true)}
                >
                  <Square aria-hidden className="size-3.5" />
                  {stopping ? STOP_ONGOING_LABEL : STOP_LABEL}
                </Button>
              ) : null}
              {/* Clear of the send button, so a press on one is never the other. */}
              {chat ? <IntegrationsButton className="mr-3 sm:mr-4" /> : null}
              {chat?.answering && chat.onStopAnswer ? (
                <button
                  type="button"
                  data-testid="stop-answer"
                  onClick={chat.onStopAnswer}
                  aria-label={STOP_ANSWER_LABEL}
                  className={cn(
                    "tap-target inline-flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-full bg-ink text-paper transition-[background-color,transform] duration-[var(--dur-fast)] ease-out select-none hover:bg-ink-2 motion-safe:active:scale-[0.98] [&_svg]:size-3.5 [&_svg]:fill-current",
                    FOCUS_RING,
                  )}
                >
                  <Square aria-hidden />
                </button>
              ) : (
              <button
                type="submit"
                className={cn(
                  // The send button: it says what will happen, with the arrow after it. 40px, a 44px touch target.
                  "tap-target inline-flex h-10 shrink-0 cursor-pointer items-center justify-center gap-2 rounded-full bg-cta pr-3 pl-4 max-[379px]:pl-3 text-base font-semibold whitespace-nowrap text-cta-fg transition-[background-color,transform] duration-[var(--dur-fast)] ease-out select-none hover:bg-cta-hover motion-safe:active:scale-[0.98]",
                  "disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none [&_svg]:pointer-events-none [&_svg]:size-[18px] [&_svg]:shrink-0",
                  FOCUS_RING,
                  // Nothing to send: a solid muted fill, not a faded primary. The reason is in aria-describedby.
                  !sendable && "bg-surface text-muted hover:bg-surface aria-disabled:opacity-100",
                )}
                aria-disabled={!sendable || undefined}
                aria-describedby={!canSend(state) ? reasonId : undefined}
              >
                {/* On the narrowest phones the arrow alone; the words are still read out. */}
                <span className="max-[379px]:sr-only">{sendWords}</span>
                <ArrowUp aria-hidden />
              </button>
              )}
              <span id={reasonId} hidden>
                {isDeepTab(state.tab) ? NOTHING_TO_RESEARCH_COPY : NOTHING_TO_SEND_COPY}
              </span>
            </div>
          </form>
        </div>

        <p
          id={statusId}
          data-testid="composer-status"
          // On the first screen the line is shown once there is something in context: the rest is on the tabs' row.
          className={cn("px-3 text-xs text-muted", chat && !chat.reads && state.chips.length === 0 && "sr-only")}
        >
          {chat?.reads ? chatStatusLine(state, chat) : statusLine(state, chat !== undefined)}
        </p>

        {/* Refusals: the alert region alone announces them (assertive), so they are never said twice. */}
        <div role="alert" className="max-w-prose px-3 text-sm text-danger empty:hidden">
          {state.message?.tone === "error" ? state.message.text : pickNotice}
        </div>
        <div
          aria-live="polite"
          className="flex max-w-prose flex-col gap-2 px-3 text-sm empty:hidden"
        >
          {state.message?.tone === "hint" ? <p>{state.message.text}</p> : null}
          {typedTextNotSent(state, chat !== undefined) ? (
            <p className="text-muted">{TYPED_TEXT_NOT_SENT_COPY}</p>
          ) : null}
          {state.announcement ? <p className="sr-only">{state.announcement}</p> : null}
        </div>

        <div aria-live="polite" className="empty:hidden">
          {state.reply ? (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-md bg-surface px-3 py-2 text-sm">
              <p>{ANSWERS_NOT_OPEN_COPY}</p>
              {state.reply.citations > 0 ? (
                <Button
                  variant="secondary"
                  size="sm"
                  className="text-sm"
                  onClick={() =>
                    void run({
                      kind: "check",
                      input: { text: state.reply!.text, mode: state.mode },
                    })
                  }
                >
                  {checkCitationsLabel(state.reply.citations)}
                </Button>
              ) : null}
            </div>
          ) : null}
        </div>

        {firstRun && chat ? (
          <QuickActions onReview={reviewDocument} onDebrief={debriefClient} onCollectSignature={chat.onStartAgreement} />
        ) : firstRun && state.chips.length === 0 ? (
          // 16 + the column gap of 8 = 24 between the composer group and the suggestions.
          <ul aria-label="Suggestions" className="mt-4 flex flex-wrap gap-2">
            <li>
              <button
                type="button"
                onClick={() => {
                  dispatch({ type: "needDocument" });
                  focusInput();
                }}
                className={cn(
                  "tap-target h-9 cursor-pointer rounded-full border border-line bg-card px-4 text-sm text-ink transition-[background-color,transform] duration-[var(--dur-fast)] ease-out hover:bg-surface motion-safe:active:scale-[0.98]",
                  FOCUS_RING,
                )}
              >
                Check citations
              </button>
            </li>
          </ul>
        ) : null}

        {dragging ? (
          <div
            aria-hidden
            className="pointer-events-none fixed inset-3 z-[var(--z-toast)] flex items-center justify-center rounded-2xl border-2 border-dashed border-cta bg-paper/90"
          >
            <div className="text-center">
              <FileUp className="mx-auto mb-3 size-8 text-cta-ink" />
              <p className="text-lg font-medium tracking-headline">{!chat || state.tab === "citations" ? "Drop to check citations" : "Drop to attach it"}</p>
              <p className="text-sm text-muted">{FILE_KINDS_COPY}</p>
            </div>
          </div>
        ) : null}
      </div>

      {/* Outside the composer's key handler: Esc inside the dialog must not reopen it. */}
      {/* Nothing to stop once the check is over. */}
      <Dialog
        open={confirmStop && running && canStop && !stopping}
        onOpenChange={setConfirmStop}
        showClose={false}
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          focusInput();
        }}
        title={STOP_TITLE}
        description={STOP_DESCRIPTION}
        footer={
          <>
            <DialogClose asChild>
              <Button variant="secondary">{STOP_KEEP_LABEL}</Button>
            </DialogClose>
            <Button
              variant="primary"
              onClick={() => {
                setConfirmStop(false);
                void onStop();
              }}
            >
              {STOP_LABEL}
            </Button>
          </>
        }
      />
    </>
  );
}

/**
 * Inside a chat, the status line: what the next answer reads, from the chips (else the check on screen's
 * document) and the chat's matter, then the mode: "Reads brief.pdf · Bellhaven contract dispute fact sheet ·
 * 1 filed check · Quick".
 */
export function chatStatusLine(state: ComposerState, chat: ComposerChat): string {
  const doc = state.chips.find(isDocumentChip);
  const matter = state.chips.find((c) => c.kind === "matter");
  const reads = contextLineText({
    document: doc?.name ?? chat.currentDocument?.name ?? null,
    matter: matter?.name ?? null,
    filedChecks: matter ? (chat.filedChecks ?? 0) : 0,
  });
  return `${reads.replace(/\.$/, "")} · ${MODE_LABELS[depthOf(state)]}`;
}
