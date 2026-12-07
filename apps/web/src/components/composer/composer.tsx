"use client";

import { detectJurisdiction } from "@specter/core";
import { clsx } from "clsx";
import {
  ArrowUp,
  Briefcase,
  Building2,
  FileText,
  LayoutTemplate,
  Lock,
  Mail,
  Mic,
  ShieldCheck,
  Slash,
  TriangleAlert,
  User,
  X,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  ACTIONS,
  clientById,
  clientOf,
  mentionables,
  refDetail,
  type ContextRef,
  type ModeId,
  type RefKind,
} from "@/lib/sample-data";
import { usePersistentState } from "@/lib/use-persistent-state";
import { useShell } from "../shell/shell-context";
import { Tip } from "../ui";
import { AddMenu, DEFAULT_OPTIONS, ModeMenu, OptionsMenu, type Options } from "./composer-menus";

export interface ComposerMessage {
  text: string;
  refs: ContextRef[];
  mode: ModeId;
  options: Options;
}

const REF_ICON: Record<RefKind, LucideIcon> = {
  client: Building2,
  person: User,
  matter: Briefcase,
  file: FileText,
  email: Mail,
  template: LayoutTemplate,
  action: Slash,
};

const GROUP_LABEL: Record<RefKind, string> = {
  client: "Clients",
  person: "People",
  matter: "Matters",
  file: "Files",
  email: "Files",
  template: "Files",
  action: "Actions",
};

type Trigger = { kind: "mention" | "slash"; query: string; start: number };
type Option = { ref: ContextRef; detail: string; disabled?: string };

/** Text before the caret that opens a menu: "@acm" or "/dra", at the start or after a space. */
function findTrigger(text: string, caret: number): Trigger | null {
  const before = text.slice(0, caret);
  const m = /(^|\s)([@/])([^@/\n]{0,32})$/.exec(before);
  if (!m) return null;
  return { kind: m[2] === "@" ? "mention" : "slash", query: m[3] ?? "", start: before.length - (m[3]?.length ?? 0) - 1 };
}

function matches(label: string, query: string) {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const l = label.toLowerCase();
  return l.includes(q) || l.split(/\s+/).some((w) => w.startsWith(q));
}

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}
type SpeechCtor = new () => SpeechRecognitionLike;

/**
 * The composer: where every capability starts. It stays calm by showing only what's in play.
 *
 *  - Chips above the text are the context: clients, matters and files. Click one to see it in
 *    the preview. Backspace in an empty box removes the last one.
 *  - @ adds a client, matter or file. / picks a task, which also sets the mode it needs.
 *  - The footer holds what applies to the answer: the mode, and the options pill
 *    (jurisdiction, sources, citations, depth). Jurisdiction follows what you write
 *    ("under New York law") until you pick one yourself.
 *  - Under the box, one status line answers "is this safe to ask?" for the client in play.
 *  - Enter sends, Shift+Enter starts a new line. Drafts are kept per chat.
 */
export function Composer({
  draftKey,
  initialRefs = [],
  seed,
  placement,
  onSubmit,
  autoFocus,
}: {
  draftKey: string;
  initialRefs?: ContextRef[];
  /** Text to start with, from a "start in chat" action. Replaces any saved draft. */
  seed?: string;
  placement: "home" | "thread";
  onSubmit: (message: ComposerMessage) => void;
  autoFocus?: boolean;
}) {
  const { openRecord, notify } = useShell();
  const [text, setText] = usePersistentState(`specter:draft:${draftKey}`, "");
  const [refs, setRefs] = useState<ContextRef[]>(initialRefs);
  const [mode, setMode] = useState<ModeId>("ask");
  const [options, setOptions] = useState<Options>(DEFAULT_OPTIONS);
  const [trigger, setTrigger] = useState<Trigger | null>(null);
  const [active, setActive] = useState(0);
  const [listening, setListening] = useState(false);
  const [dragOver, setDragOver] = useState(false);

  const inputRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const speech = useRef<SpeechRecognitionLike | null>(null);

  // A seed (from "Draft a document" and the like) replaces the saved draft once, on arrival.
  useEffect(() => {
    if (seed === undefined) return;
    setText(seed);
    const el = inputRef.current;
    if (el) {
      el.focus();
      el.setSelectionRange(seed.length, seed.length);
      setTrigger(findTrigger(seed, seed.length));
    }
    // Only when a new seed arrives; the composer remounts for each one.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => () => speech.current?.stop(), []);

  // Grow with the text, up to about ten lines, then scroll.
  useLayoutEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 240)}px`;
  }, [text]);

  const detected = useMemo(() => detectJurisdiction(text), [text]);
  const effectiveOptions: Options = !options.jurisdictionPinned && detected ? { ...options, jurisdiction: detected } : options;

  const menu: Option[] = useMemo(() => {
    if (!trigger) return [];
    if (trigger.kind === "slash") {
      return ACTIONS.filter((a) => matches(a.label, trigger.query)).map((a) => ({
        ref: { kind: "action", id: a.id, label: a.label },
        detail: a.hint,
      }));
    }
    return mentionables()
      .filter((r) => matches(r.label, trigger.query) && !refs.some((x) => x.kind === r.kind && x.id === r.id))
      .slice(0, 8)
      .map((r) => ({
        ref: r,
        detail: refDetail(r),
        disabled: r.kind === "client" && clientById(r.id)?.walled ? "Screened" : undefined,
      }));
  }, [trigger, refs]);

  const menuOpen = trigger !== null && menu.length > 0;
  const activeIndex = Math.min(active, Math.max(0, menu.length - 1));

  const syncTrigger = (value: string, caret: number) => {
    const t = findTrigger(value, caret);
    setTrigger(t);
    setActive(0);
  };

  const choose = (option: Option | undefined) => {
    if (!option || option.disabled || !trigger) return;
    const el = inputRef.current;
    const caret = el?.selectionStart ?? text.length;
    // Remove the "@query" or "/query" the lawyer typed; the chip now carries it.
    const next = (text.slice(0, trigger.start) + text.slice(caret)).replace(/ {2,}/g, " ");
    setText(next === " " ? "" : next);
    if (option.ref.kind === "action") {
      const action = ACTIONS.find((a) => a.id === option.ref.id);
      setRefs((r) => [option.ref, ...r.filter((x) => x.kind !== "action")]);
      if (action) setMode(action.mode);
    } else {
      setRefs((r) => [...r, option.ref]);
    }
    setTrigger(null);
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(trigger.start, trigger.start);
    });
  };

  const removeRef = (ref: ContextRef) => {
    setRefs((r) => r.filter((x) => !(x.kind === ref.kind && x.id === ref.id)));
    inputRef.current?.focus();
  };

  const submit = () => {
    const value = text.trim();
    if (!value) return;
    speech.current?.stop();
    onSubmit({ text: value, refs, mode, options: effectiveOptions });
    setText("");
    setTrigger(null);
    // The client and matter stay in context for the follow-up; files and tasks were for this message.
    setRefs((r) => r.filter((x) => x.kind === "client" || x.kind === "matter"));
  };

  const addFiles = (files: FileList | null) => {
    if (!files?.length) return;
    const added = Array.from(files).map<ContextRef>((f) => ({ kind: "file", id: `upload:${f.name}:${f.size}`, label: f.name }));
    setRefs((r) => [...r, ...added.filter((a) => !r.some((x) => x.id === a.id))]);
    inputRef.current?.focus();
  };

  const startMention = () => {
    const el = inputRef.current;
    if (!el) return;
    const caret = el.selectionStart ?? text.length;
    const needsSpace = caret > 0 && !/\s/.test(text[caret - 1] ?? "");
    const insert = `${needsSpace ? " " : ""}@`;
    const next = text.slice(0, caret) + insert + text.slice(caret);
    setText(next);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(caret + insert.length, caret + insert.length);
      syncTrigger(next, caret + insert.length);
    });
  };

  const toggleVoice = () => {
    if (listening) {
      speech.current?.stop();
      return;
    }
    const w = window as unknown as { SpeechRecognition?: SpeechCtor; webkitSpeechRecognition?: SpeechCtor };
    const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!Ctor) {
      notify("Voice input isn't available in this browser. Try Chrome or Safari.");
      return;
    }
    const base = text.trimEnd();
    const rec = new Ctor();
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = "en-US";
    rec.onresult = (e) => {
      let said = "";
      for (let i = 0; i < e.results.length; i++) said += e.results[i]![0]!.transcript;
      setText([base, said.trim()].filter(Boolean).join(" "));
    };
    rec.onerror = (e) => {
      if (e.error === "not-allowed") notify("The microphone is blocked. Allow it in your browser's site settings.");
    };
    rec.onend = () => {
      setListening(false);
      speech.current = null;
    };
    speech.current = rec;
    rec.start();
    setListening(true);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (menuOpen) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const step = e.key === "ArrowDown" ? 1 : -1;
        setActive((activeIndex + step + menu.length) % menu.length);
        return;
      }
      if (e.key === "Enter" || e.key === "Tab") {
        e.preventDefault();
        choose(menu[activeIndex]);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        setTrigger(null);
        return;
      }
    }
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      submit();
    } else if (e.key === "Backspace" && text === "" && refs.length) {
      e.preventDefault();
      setRefs((r) => r.slice(0, -1));
    }
  };

  const client = clientOf(refs);

  return (
    <div className={clsx("relative w-full", placement === "home" ? "max-w-[680px]" : "max-w-[var(--thread-w)]")}>
      {menuOpen ? (
        <div
          id="composer-menu"
          role="listbox"
          aria-label={trigger.kind === "mention" ? "Add context" : "Tasks"}
          className="scroll-quiet absolute bottom-full left-0 z-[var(--z-overlay)] mb-2 max-h-80 w-[min(380px,100%)] overflow-y-auto rounded-lg bg-card p-1 shadow-float animate-rise"
        >
          {menu.map((o, i) => {
            const group = GROUP_LABEL[o.ref.kind];
            const header = i === 0 || GROUP_LABEL[menu[i - 1]!.ref.kind] !== group ? group : null;
            const Icon = REF_ICON[o.ref.kind];
            return (
              <div key={`${o.ref.kind}-${o.ref.id}`}>
                {header ? <div className="px-2 pt-2.5 pb-1 text-xs font-medium text-muted">{header}</div> : null}
                <div
                  id={`composer-option-${i}`}
                  role="option"
                  aria-selected={i === activeIndex}
                  aria-disabled={o.disabled ? true : undefined}
                  onPointerMove={() => i !== activeIndex && setActive(i)}
                  // Keep focus in the textarea so the caret doesn't jump.
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => choose(o)}
                  className={clsx(
                    "flex min-h-9 cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5",
                    i === activeIndex && "bg-surface",
                    o.disabled && "cursor-default opacity-60",
                  )}
                >
                  <Icon aria-hidden className="size-4 shrink-0 text-icon" />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate text-sm text-ink">{o.ref.label}</span>
                    {o.detail ? <span className="truncate text-xs text-muted">{o.detail}</span> : null}
                  </span>
                  {o.disabled ? (
                    <span className="flex items-center gap-1 text-xs text-muted">
                      <Lock aria-hidden className="size-3" />
                      {o.disabled}
                    </span>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      ) : null}

      <div
        onDragOver={(e) => {
          if (!e.dataTransfer.types.includes("Files")) return;
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          if (!e.dataTransfer.files.length) return;
          e.preventDefault();
          setDragOver(false);
          addFiles(e.dataTransfer.files);
        }}
        onClick={(e) => {
          // Clicking the empty part of the box puts the caret in it, like a real text field.
          if (e.target === e.currentTarget) inputRef.current?.focus();
        }}
        className={clsx(
          "relative flex flex-col rounded-lg border bg-card shadow-raise transition-[border-color,box-shadow] duration-[var(--dur)]",
          dragOver ? "border-cta border-dashed bg-cta-soft" : "border-line-strong hover:border-[#c9ced7] focus-within:border-cta-line focus-within:shadow-[0_0_0_3px_rgb(36_87_245/0.08),var(--shadow-raise)]",
        )}
      >
        {refs.length ? (
          <ul aria-label="Context" className="flex flex-wrap gap-1.5 px-3 pt-3">
            {refs.map((r) => (
              <Chip key={`${r.kind}-${r.id}`} item={r} onOpen={() => openRecord(r)} onRemove={() => removeRef(r)} />
            ))}
          </ul>
        ) : null}

        <label htmlFor="composer-input" className="sr-only">
          Message Specter
        </label>
        <textarea
          id="composer-input"
          ref={inputRef}
          rows={1}
          value={text}
          autoFocus={autoFocus}
          placeholder={placement === "home" ? "Ask anything, @ to add a client or file, / for tasks" : "Ask a follow-up, @ to add a file, / for tasks"}
          onChange={(e) => {
            setText(e.target.value);
            syncTrigger(e.target.value, e.target.selectionStart);
          }}
          onSelect={(e) => {
            const el = e.currentTarget;
            if (trigger) syncTrigger(el.value, el.selectionStart);
          }}
          onBlur={() => setTrigger(null)}
          onKeyDown={onKeyDown}
          role="combobox"
          aria-expanded={menuOpen}
          aria-controls={menuOpen ? "composer-menu" : undefined}
          aria-activedescendant={menuOpen ? `composer-option-${activeIndex}` : undefined}
          aria-autocomplete="list"
          className="block max-h-60 min-h-[52px] w-full resize-none bg-transparent px-4 pt-3.5 pb-2 text-base text-ink outline-none placeholder:text-muted focus-visible:outline-none"
        />

        <div className="flex items-center gap-1 px-2 pb-2">
          <AddMenu onUpload={() => fileRef.current?.click()} onMention={startMention} />
          <ModeMenu mode={mode} onChange={setMode} />
          <OptionsMenu options={effectiveOptions} onChange={setOptions} detected={Boolean(detected)} />
          <span className="flex-1" />
          <Tip label={listening ? "Stop listening" : "Dictate"}>
            <button
              type="button"
              onClick={toggleVoice}
              aria-label={listening ? "Stop listening" : "Dictate"}
              aria-pressed={listening}
              className={clsx(
                "relative inline-flex size-8 items-center justify-center rounded-md transition-colors [&>svg]:size-4",
                listening ? "bg-cta-soft text-cta-ink" : "text-icon hover:bg-surface hover:text-ink",
              )}
            >
              <Mic aria-hidden />
              {listening ? <span aria-hidden className="absolute top-1.5 right-1.5 size-1.5 animate-pulse rounded-full bg-cta" /> : null}
            </button>
          </Tip>
          <Tip label="Send" shortcut="Enter">
            <button
              type="button"
              onClick={submit}
              disabled={!text.trim()}
              aria-label="Send"
              className="inline-flex size-8 items-center justify-center rounded-md bg-cta text-cta-fg shadow-button-primary transition-colors hover:bg-cta-hover active:bg-cta-press disabled:bg-surface-strong disabled:text-faint disabled:shadow-none [&>svg]:size-4"
            >
              <ArrowUp aria-hidden strokeWidth={2.25} />
            </button>
          </Tip>
        </div>

        <input ref={fileRef} type="file" multiple hidden onChange={(e) => addFiles(e.target.files)} />
      </div>

      <StatusLine clientId={client?.id} />
    </div>
  );
}

function Chip({ item: r, onOpen, onRemove }: { item: ContextRef; onOpen: () => void; onRemove: () => void }) {
  const Icon = REF_ICON[r.kind];
  const task = r.kind === "action";
  return (
    <li
      className={clsx(
        "group/chip flex h-7 max-w-[240px] items-center rounded-sm text-sm",
        task ? "bg-cta-soft text-cta-ink" : "bg-surface text-ink-2",
      )}
    >
      {task ? (
        <span className="flex min-w-0 items-center gap-1.5 pl-2">
          <Icon aria-hidden className="size-3.5 shrink-0" />
          <span className="truncate font-medium">{r.label}</span>
        </span>
      ) : (
        <button
          type="button"
          onClick={onOpen}
          title={`Open ${r.label}`}
          className="flex h-full min-w-0 items-center gap-1.5 rounded-l-sm pl-2 hover:text-ink"
        >
          <Icon aria-hidden className="size-3.5 shrink-0 text-icon" />
          <span className="truncate">{r.label}</span>
        </button>
      )}
      <button
        type="button"
        aria-label={`Remove ${r.label}`}
        onClick={onRemove}
        className="ml-0.5 flex h-full w-6 shrink-0 items-center justify-center rounded-r-sm opacity-60 group-hover/chip:opacity-100 hover:bg-surface-strong focus-visible:opacity-100"
      >
        <X aria-hidden className="size-3" />
      </button>
    </li>
  );
}

/** One line under the box that answers "is it safe to ask about this client here?" */
function StatusLine({ clientId }: { clientId?: string }) {
  const client = clientById(clientId);
  if (!client) return null;
  const ok = client.consent.onFile && !client.walled;
  return (
    <p className={clsx("mt-2 flex items-center justify-center gap-1.5 text-xs", ok ? "text-muted" : "text-warn")}>
      {ok ? <ShieldCheck aria-hidden className="size-3.5 text-ok" /> : <TriangleAlert aria-hidden className="size-3.5 text-warn-mark" />}
      {client.walled
        ? `You're screened from ${client.short}. Specter won't use its files for you.`
        : client.consent.onFile
          ? `No ethical walls for ${client.short}. AI-use consent on file.`
          : `No AI-use consent on file for ${client.short}. Specter will only use what you paste here.`}
    </p>
  );
}
