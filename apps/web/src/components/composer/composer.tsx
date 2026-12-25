"use client";

import { Button, FOCUS_RING } from "@/components/ui";
import { cn } from "@/lib/cn";
import {
  ANSWERS_NOT_OPEN_COPY,
  canSend,
  checkCitationsLabel,
  composerReducer,
  initComposer,
  isDocumentChip,
  isLongPaste,
  NOTHING_TO_SEND_COPY,
  slashMatches,
  statusLine,
  submission,
  TYPED_TEXT_NOT_SENT_COPY,
  typedTextNotSent,
  type SlashCommand,
  type Submission,
} from "@/lib/composer-state";
import { usePersistentState } from "@/lib/use-persistent-state";
import { DEFAULT_RUN_MODE, RunMode } from "@spector/core";
import { ArrowUp, Paperclip } from "lucide-react";
import { useEffect, useId, useReducer, useRef, useState, type ClipboardEvent, type KeyboardEvent } from "react";
import { ACCEPT, DropTarget, FILE_KINDS_COPY, MODE_KEY, StopCheckButton, StopCheckDialog, useFileDrop, type ComposerProps } from "./composer-parts";
import { ContextChips } from "./context-chips";
import { BAR_CHIP, ModeSelect } from "./mode-select";
import { optionId, SlashMenu } from "./slash-menu";
import { SmartComposer } from "./smart/smart-composer";

export { MODE_KEY } from "./composer-parts";
export type { ComposerChat, ComposerProps } from "./composer-parts";

export const PLACEHOLDER = "Paste a brief, add a file, or type / for actions";

/**
 * The composer: the one input that is the front door to everything. A signed-in member's reads names and does the
 * twelve things of lib/smart/functions.ts (SmartComposer); a visitor's checks a brief.
 */
export function Composer(props: ComposerProps) {
  const { chat } = props;
  return chat ? <SmartComposer {...props} chat={chat} /> : <CheckComposer {...props} />;
}

/**
 * A visitor's box. It holds the typed message, the context chips (one file or one pasted brief), the mode and the
 * slash menu (`composerReducer`). Pasted text and files stay in memory only; the mode is the only thing remembered
 * between visits.
 */
function CheckComposer({ onStart, starting, running, stopping = false, onStop, canStop = true, firstRun = false, initialText = "" }: Omit<ComposerProps, "chat">) {
  const [storedMode, setStoredMode] = usePersistentState(MODE_KEY, DEFAULT_RUN_MODE);
  // Start in the remembered mode (the default while hydrating, then the effect below catches up).
  const [state, dispatch] = useReducer(composerReducer, storedMode, (mode) => ({ ...initComposer(mode), input: initialText }));
  const [confirmStop, setConfirmStop] = useState(false);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const sending = useRef(false);
  const id = useId();
  const listboxId = `${id}-actions`;
  const reasonId = `${id}-reason`;
  const statusId = `${id}-status`;

  // During hydration the stored mode arrives one render late (the server renders the default).
  useEffect(() => {
    const parsed = RunMode.safeParse(storedMode);
    if (parsed.success) dispatch({ type: "mode", mode: parsed.data });
  }, [storedMode]);

  const matches = slashMatches(state.input, state);
  const menuOpen = state.menu.open && matches.length > 0;
  const active = matches[Math.min(state.menu.active, matches.length - 1)];
  const sendable = canSend(state) && !starting;
  // What Send would do, for its words: a brief typed or attached is checked.
  const would = submission(state);
  const sendWords = starting ? "Starting…" : would.kind === "check" ? "Check citations" : "Send";

  const focusInput = () => textarea.current?.focus({ preventScroll: true });
  const addFiles = (files: File[]) => {
    if (files.length === 0) return;
    dispatch({ type: "addFiles", files });
    focusInput();
  };
  const dragging = useFileDrop(addFiles);

  async function run(sub: Submission) {
    if (sub.kind === "question") return dispatch({ type: "asked", text: sub.text, citations: sub.citations });
    if (sub.kind !== "check" || starting || sending.current) return;
    sending.current = true;
    setConfirmStop(false); // an offer left over from a check that ended must not open on the next one
    try {
      if (await onStart(sub.input)) dispatch({ type: "sent" });
    } finally {
      sending.current = false;
    }
  }

  function send() {
    if (sendable) void run(would);
  }

  function pick(command: SlashCommand) {
    dispatch({ type: "pickCommand" });
    focusInput();
    if (command.id !== "cite-check") return;
    if (state.chips.some(isDocumentChip)) void run(submission({ ...state, input: "", tab: "citations" }));
    else dispatch({ type: "needDocument" });
  }

  function onPaste(e: ClipboardEvent<HTMLTextAreaElement>) {
    const text = e.clipboardData?.getData("text") ?? "";
    if (!isLongPaste(text)) return;
    e.preventDefault();
    dispatch({ type: "paste", text });
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    const enter = e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing;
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

  return (
    <>
      <div className="flex flex-col gap-2" onKeyDown={onComposerKeyDown}>
        <div className="relative">
          <SlashMenu id={listboxId} open={menuOpen} commands={matches} active={state.menu.active} onPick={pick} />
          <form
            onSubmit={(e) => {
              e.preventDefault();
              send();
            }}
            className={cn(
              // 12px inside on every side; chips, the input text and the control row all start on that edge.
              // One edge only: the shell's field border, with a soft lift that has no ring of its own.
              "flex flex-col gap-2 rounded-2xl border border-line-strong bg-card p-3 shadow-raise transition-[border-color,box-shadow] duration-[var(--dur)] ease-out",
              // The soft halo outside a --ring edge (3:1) marks focus anywhere in the bar.
              "focus-within:border-ring focus-within:shadow-halo",
              // Forced colours drop the halo: a transparent outline, painted in the system colour, marks focus there.
              "focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-solid focus-within:outline-transparent forced-colors:focus-within:outline-[Highlight]",
            )}
          >
            <ContextChips chips={state.chips} onRemove={(chipId) => dispatch({ type: "remove", id: chipId })} focusInput={focusInput} />
            <label htmlFor={`${id}-input`} className="sr-only">
              Message Spector
            </label>
            <textarea
              ref={textarea}
              id={`${id}-input`}
              data-composer-input=""
              rows={1}
              value={state.input}
              onChange={(e) => dispatch({ type: "input", value: e.target.value })}
              onPaste={onPaste}
              onKeyDown={onKeyDown}
              placeholder={PLACEHOLDER}
              role="combobox"
              aria-autocomplete="list"
              aria-haspopup="listbox"
              aria-expanded={menuOpen}
              aria-controls={listboxId}
              aria-activedescendant={menuOpen && active ? optionId(listboxId, active) : undefined}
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
                  onClick={() => fileInput.current?.click()}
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
                <ModeSelect
                  value={state.mode}
                  onChange={(mode) => {
                    dispatch({ type: "mode", mode });
                    setStoredMode(mode);
                  }}
                />
              </div>
              <div className="flex-1" />
              {running && canStop ? <StopCheckButton stopping={stopping} onPress={() => setConfirmStop(true)} /> : null}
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
              <span id={reasonId} hidden>
                {NOTHING_TO_SEND_COPY}
              </span>
            </div>
          </form>
        </div>

        <p id={statusId} data-testid="composer-status" className="px-3 text-xs text-muted">
          {statusLine(state)}
        </p>

        {/* Refusals: the alert region alone announces them (assertive), so they are never said twice. */}
        <div role="alert" className="max-w-prose px-3 text-sm text-danger empty:hidden">
          {state.message?.tone === "error" ? state.message.text : null}
        </div>
        <div aria-live="polite" className="flex max-w-prose flex-col gap-2 px-3 text-sm empty:hidden">
          {state.message?.tone === "hint" ? <p>{state.message.text}</p> : null}
          {typedTextNotSent(state) ? <p className="text-muted">{TYPED_TEXT_NOT_SENT_COPY}</p> : null}
          {state.announcement ? <p className="sr-only">{state.announcement}</p> : null}
        </div>

        <div aria-live="polite" className="empty:hidden">
          {state.reply ? (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-md bg-surface px-3 py-2 text-sm">
              <p>{ANSWERS_NOT_OPEN_COPY}</p>
              {state.reply.citations > 0 ? (
                <Button variant="secondary" size="sm" className="text-sm" onClick={() => void run({ kind: "check", input: { text: state.reply!.text, mode: state.mode } })}>
                  {checkCitationsLabel(state.reply.citations)}
                </Button>
              ) : null}
            </div>
          ) : null}
        </div>

        {firstRun && state.chips.length === 0 ? (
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

        {dragging ? <DropTarget title="Drop to check citations" /> : null}
      </div>

      {/* Nothing to stop once the check is over. */}
      <StopCheckDialog open={confirmStop && running && canStop && !stopping} onOpenChange={setConfirmStop} onStop={onStop} focusInput={focusInput} />
    </>
  );
}
