"use client";

import {
  briefPasteOffer,
  detectJurisdiction,
  DEFAULT_JURISDICTION,
  type JurisdictionId,
  type SpectorModelId,
} from "@spector/core";
import { clsx } from "clsx";
import { ArrowUp, FileText, FileUp, Library, ClipboardPaste, Plus, X } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { usePersistentState } from "@/lib/use-persistent-state";
import { JurisdictionChip, ModelChip } from "./pill-menus";

export type Persona = "student" | "lawyer";

export const ACTIONS = {
  check: { label: "Check citations", prompt: "Paste a brief or add a file to check every citation" },
  brief: { label: "Brief a case", prompt: "Which case? For example, Palsgraf v. Long Island R.R." },
  coldcall: { label: "Cold-call me", prompt: "Which case should I question you on?" },
  outline: { label: "Build my outline", prompt: "Which course or topic?" },
  draft: { label: "Draft a memo", prompt: "What is the memo about, and who is it for?" },
  review: { label: "Review documents", prompt: "Add the documents, then say what to look for" },
  research: { label: "Research a question", prompt: "What's the legal question?" },
} as const;
export type ActionId = keyof typeof ACTIONS;

const CHIPS: Record<Persona, ActionId[]> = {
  student: ["brief", "coldcall", "outline", "check"],
  lawyer: ["check", "draft", "review", "research"],
};

const ACCEPT = ".pdf,.docx,.doc,.txt,image/*";
const MAX_BYTES = 25 * 1024 * 1024;

interface Attachment {
  id: string;
  name: string;
  detail: string;
  /** Pasted text kept as an attachment so the pill stays readable. */
  text?: string;
  /** The file itself, for an upload. */
  file?: File;
}

/** What Send hands over: the typed text, the chosen action, and the attachments' files and pasted text. */
export interface PromptSubmission {
  text: string;
  action: ActionId | null;
  attachments: number;
  files: File[];
  pasted: string[];
  jurisdiction: JurisdictionId;
}

function isAccepted(file: File): boolean {
  return /\.(pdf|docx?|txt)$/i.test(file.name) || file.type.startsWith("image/");
}

function formatSize(bytes: number): string {
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/**
 * The prompt pill (UI-PLAN.md §5). Per-message controls live in its footer. It infers the
 * jurisdiction, turns a pasted brief into an attachment with a one-tap check offer, accepts files
 * dropped anywhere on the page, and keeps the draft across reloads.
 */
export function PromptPill({
  persona,
  docked = false,
  model,
  onModelChange,
  onSubmit,
  busy = false,
}: {
  persona: Persona;
  docked?: boolean;
  model: SpectorModelId;
  onModelChange: (id: SpectorModelId) => void;
  onSubmit: (input: PromptSubmission) => void;
  /** A check is starting: Send waits. */
  busy?: boolean;
}) {
  const [value, setValue] = usePersistentState("spector:draft:home", "");
  const [action, setAction] = useState<ActionId | null>(null);
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [offer, setOffer] = useState<{ citations: number } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [jurisdictionOverride, setJurisdictionOverride] = useState<JurisdictionId | null>(null);
  const [slashIndex, setSlashIndex] = useState(0);
  const [dragging, setDragging] = useState(false);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const inferred = detectJurisdiction(value) ?? DEFAULT_JURISDICTION;
  const jurisdiction = jurisdictionOverride ?? inferred;
  const canSend = !busy && (value.trim().length > 0 || attachments.length > 0);

  const slashQuery = /^\/(\w*)$/.exec(value)?.[1];
  const slashMatches =
    slashQuery === undefined
      ? []
      : (Object.keys(ACTIONS) as ActionId[]).filter((id) => {
          const q = slashQuery.toLowerCase();
          return id.startsWith(q) || ACTIONS[id].label.toLowerCase().split(/\s+/).some((w) => w.startsWith(q));
        });
  const slashOpen = slashMatches.length > 0;
  const activeSlash = slashMatches[Math.min(slashIndex, slashMatches.length - 1)];

  // Grow with the text up to 40% of the screen, then scroll inside.
  useLayoutEffect(() => {
    const el = textarea.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, window.innerHeight * 0.4)}px`;
  }, [value]);

  // The whole window is a drop target (UI-PLAN.md §5).
  useEffect(() => {
    let depth = 0;
    const hasFiles = (e: DragEvent) => e.dataTransfer?.types.includes("Files") ?? false;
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
      addFiles(Array.from(e.dataTransfer?.files ?? []));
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
  });

  function addFiles(files: File[]) {
    const rejected = files.filter((f) => !isAccepted(f) || f.size > MAX_BYTES);
    const accepted = files.filter((f) => !rejected.includes(f));
    if (accepted.length > 0) {
      setAttachments((a) => [
        ...a,
        ...accepted.map((f) => ({
          id: `${f.name}-${f.size}-${f.lastModified}`,
          name: f.name,
          detail: formatSize(f.size),
          file: f,
        })),
      ]);
      setAction((current) => current ?? "check");
    }
    setProblem(
      rejected.length === 0
        ? null
        : rejected.some((f) => f.size > MAX_BYTES)
          ? `${rejected[0]!.name} is over 25 MB. Split it or compress it, then add it again.`
          : `${rejected[0]!.name} can't be read here. Add a PDF, Word file, text file or photo.`,
    );
    textarea.current?.focus();
  }

  function chooseAction(id: ActionId) {
    setAction(id);
    if (value.startsWith("/")) setValue("");
    if (id === "check" && attachments.length === 0) fileInput.current?.click();
    else textarea.current?.focus();
  }

  function onPaste(e: React.ClipboardEvent<HTMLTextAreaElement>) {
    const text = e.clipboardData.getData("text");
    const found = briefPasteOffer(text);
    if (!found) return;
    e.preventDefault();
    const words = text.trim().split(/\s+/).length;
    setAttachments((a) => [...a, { id: `paste-${Date.now()}`, name: "Pasted text", detail: `${words.toLocaleString()} words`, text }]);
    setOffer(found);
  }

  function keepAsText() {
    const pasted = attachments.filter((a) => a.text !== undefined);
    setAttachments((a) => a.filter((x) => x.text === undefined));
    setValue([value, ...pasted.map((p) => p.text)].filter(Boolean).join("\n\n"));
    setOffer(null);
    textarea.current?.focus();
  }

  function submit(forcedAction?: ActionId) {
    if (!canSend) return;
    setOffer(null);
    onSubmit({
      text: value,
      action: forcedAction ?? action,
      attachments: attachments.length,
      files: attachments.flatMap((a) => (a.file ? [a.file] : [])),
      pasted: attachments.flatMap((a) => (a.text !== undefined ? [a.text] : [])),
      jurisdiction,
    });
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (slashOpen) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const n = slashMatches.length;
        setSlashIndex((i) => (Math.min(i, n - 1) + (e.key === "ArrowDown" ? 1 : n - 1)) % n);
        return;
      }
      if ((e.key === "Enter" || e.key === "Tab") && activeSlash) {
        e.preventDefault();
        chooseAction(activeSlash);
        return;
      }
    }
    if (e.key === "Escape" && (action || offer || slashOpen)) {
      e.preventDefault(); // keep Esc from also closing the panel
      if (slashOpen) setValue("");
      else if (offer) setOffer(null);
      else setAction(null);
      return;
    }
    if (e.key === "Backspace" && value === "" && action && attachments.length === 0) {
      setAction(null);
      return;
    }
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submit();
    }
  }

  const placeholder = action ? ACTIONS[action].prompt : "Ask a legal question, paste a brief, or type / for actions";

  return (
    <div className={clsx("w-full", docked ? "max-w-[720px]" : "max-w-[760px]")}>
      <div className="relative">
        {slashOpen ? (
          <ul
            id="slash-menu"
            role="listbox"
            aria-label="Actions"
            className="absolute bottom-full left-0 z-30 mb-2 w-72 rounded-xl border border-border bg-surface p-1.5 shadow-lg"
          >
            {slashMatches.map((id) => (
              <li
                key={id}
                id={`slash-${id}`}
                role="option"
                aria-selected={id === activeSlash}
                onMouseDown={(e) => {
                  e.preventDefault();
                  chooseAction(id);
                }}
                className={clsx(
                  "flex cursor-pointer items-baseline justify-between gap-3 rounded-[10px] px-3 py-2 text-sm",
                  id === activeSlash && "bg-surface-2",
                )}
              >
                {ACTIONS[id].label}
                <span className="text-xs text-muted">/{id}</span>
              </li>
            ))}
          </ul>
        ) : null}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
          className="rounded-[var(--radius-pill)] border border-border bg-surface p-2 shadow-[0_2px_12px_rgb(27_31_42/0.06)] transition-shadow focus-within:shadow-[0_0_0_4px_var(--ring)]"
        >
          {attachments.length > 0 || action ? (
            <div className="flex flex-wrap gap-2 px-2 pt-1 pb-1">
              {action ? (
                <span className="inline-flex h-8 items-center gap-1 rounded-full bg-accent/10 pr-1 pl-3 text-[13px] font-medium text-accent">
                  {ACTIONS[action].label}
                  <button
                    type="button"
                    onClick={() => setAction(null)}
                    aria-label={`Remove ${ACTIONS[action].label}`}
                    className="flex size-6 items-center justify-center rounded-full hover:bg-accent/10"
                  >
                    <X aria-hidden className="size-3.5" />
                  </button>
                </span>
              ) : null}
              {attachments.map((a) => (
                <span
                  key={a.id}
                  className="inline-flex h-8 max-w-full items-center gap-1.5 rounded-full bg-surface-2 pr-1 pl-3 text-[13px]"
                >
                  {a.text !== undefined ? (
                    <ClipboardPaste aria-hidden className="size-3.5 text-muted" />
                  ) : (
                    <FileText aria-hidden className="size-3.5 text-muted" />
                  )}
                  <span className="truncate font-medium">{a.name}</span>
                  <span className="text-muted">{a.detail}</span>
                  <button
                    type="button"
                    onClick={() => {
                      setAttachments((all) => all.filter((x) => x.id !== a.id));
                      if (a.text !== undefined) setOffer(null);
                    }}
                    aria-label={`Remove ${a.name}`}
                    className="flex size-6 items-center justify-center rounded-full hover:bg-border"
                  >
                    <X aria-hidden className="size-3.5" />
                  </button>
                </span>
              ))}
            </div>
          ) : null}

          <label htmlFor="prompt" className="sr-only">
            Ask Spector
          </label>
          <textarea
            id="prompt"
            ref={textarea}
            rows={1}
            value={value}
            onChange={(e) => {
              setValue(e.target.value);
              setSlashIndex(0);
            }}
            onPaste={onPaste}
            onKeyDown={onKeyDown}
            placeholder={placeholder}
            aria-controls={slashOpen ? "slash-menu" : undefined}
            aria-activedescendant={slashOpen && activeSlash ? `slash-${activeSlash}` : undefined}
            className="block max-h-[40vh] min-h-10 w-full resize-none bg-transparent px-3 py-2 text-base leading-6 text-text outline-none placeholder:text-muted"
          />

          <div className="flex items-center gap-1">
            <DropdownMenu.Root>
              <DropdownMenu.Trigger
                aria-label="Add files"
                className="flex size-10 items-center justify-center rounded-full text-muted hover:bg-surface-2 hover:text-text focus-visible:outline-2 focus-visible:outline-accent data-[state=open]:bg-surface-2"
              >
                <Plus className="size-5" />
              </DropdownMenu.Trigger>
              <DropdownMenu.Portal>
                <DropdownMenu.Content
                  side="top"
                  align="start"
                  sideOffset={8}
                  className="z-50 w-64 rounded-xl border border-border bg-surface p-1.5 text-text shadow-lg"
                >
                  <DropdownMenu.Item
                    onSelect={() => fileInput.current?.click()}
                    className="flex cursor-pointer items-center gap-3 rounded-[10px] px-3 py-2.5 text-sm outline-none data-[highlighted]:bg-surface-2"
                  >
                    <FileUp aria-hidden className="size-4 text-muted" />
                    <span>
                      Upload a file
                      <span className="block text-xs text-muted">PDF, Word, text or a photo, up to 25 MB</span>
                    </span>
                  </DropdownMenu.Item>
                  <DropdownMenu.Item
                    disabled
                    className="flex items-center gap-3 rounded-[10px] px-3 py-2.5 text-sm opacity-60 outline-none"
                  >
                    <Library aria-hidden className="size-4 text-muted" />
                    <span>
                      Add from Case Vault
                      <span className="block text-xs text-muted">Arrives with saved work</span>
                    </span>
                  </DropdownMenu.Item>
                </DropdownMenu.Content>
              </DropdownMenu.Portal>
            </DropdownMenu.Root>
            <input
              ref={fileInput}
              type="file"
              accept={ACCEPT}
              multiple
              hidden
              onChange={(e) => {
                addFiles(Array.from(e.target.files ?? []));
                e.target.value = "";
              }}
            />

            <ModelChip value={model} onChange={onModelChange} />
            <JurisdictionChip effective={jurisdiction} override={jurisdictionOverride} onOverride={setJurisdictionOverride} />

            <button
              type="submit"
              aria-label={busy ? "Starting the check" : "Send"}
              disabled={!canSend}
              className="ml-auto flex size-10 items-center justify-center rounded-full bg-accent text-accent-fg transition-opacity focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-30"
            >
              <ArrowUp className="size-5" />
            </button>
          </div>
        </form>
      </div>

      {offer ? (
        <div role="status" className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 px-4 text-sm">
          <span>
            {offer.citations > 0
              ? `This looks like a brief with ${offer.citations} ${offer.citations === 1 ? "citation" : "citations"}.`
              : "That's a long paste. Check its citations?"}
          </span>
          <button
            type="button"
            onClick={() => {
              setAction("check");
              submit("check");
            }}
            className="touch-target h-8 rounded-full bg-accent px-3 text-[13px] font-medium text-accent-fg"
          >
            {offer.citations > 0 ? `Check ${offer.citations} ${offer.citations === 1 ? "citation" : "citations"}` : "Check citations"}
          </button>
          <button type="button" onClick={keepAsText} className="touch-target h-8 rounded-full px-3 text-[13px] font-medium text-muted hover:bg-surface-2">
            Keep as text
          </button>
        </div>
      ) : null}

      {problem ? (
        <p role="alert" className="mt-3 px-4 text-sm text-trust-unverified">
          {problem}
        </p>
      ) : null}

      {!docked && !action && attachments.length === 0 ? (
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          {CHIPS[persona].map((id) => (
            <button
              key={id}
              type="button"
              onClick={() => chooseAction(id)}
              className="h-9 rounded-full border border-border bg-surface px-4 text-sm text-text hover:border-text/30 hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-accent"
            >
              {ACTIONS[id].label}
            </button>
          ))}
        </div>
      ) : null}

      {dragging ? (
        <div
          aria-hidden
          className="pointer-events-none fixed inset-3 z-[60] flex items-center justify-center rounded-[28px] border-2 border-dashed border-accent bg-bg/85 backdrop-blur-sm"
        >
          <div className="text-center">
            <FileUp className="mx-auto mb-3 size-8 text-accent" />
            <p className="text-lg font-medium">Drop to check citations</p>
            <p className="text-sm text-muted">PDF, Word, text or a photo, up to 25 MB</p>
          </div>
        </div>
      ) : null}
    </div>
  );
}
