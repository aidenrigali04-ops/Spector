"use client";

import { clsx } from "clsx";
import {
  Briefcase,
  Building2,
  CloudAlert,
  CloudCheck,
  CloudOff,
  CloudUpload,
  Eye,
  History,
  Lock,
  MessageSquare,
  MessageSquareText,
  Sparkles,
  Star,
} from "lucide-react";
import Link from "next/link";
import { useLayoutEffect, useRef, useState } from "react";
import { ProductLogo } from "../brand/logos";
import { Button, FOCUS_RING, Tip } from "../ui";
import { keysFor } from "@spector/core/docs";
import { TITLE_BAR } from "./doc-page";
import { detectPlatform } from "./platform";
import type { DocRole } from "./roles";
import type { SaveStatus } from "./use-autosave";

/** Where a document is filed, as its chip says it: "2026-0001 · Bellhaven contract dispute", or the client's name. */
export interface DocFiling {
  kind: "matter" | "client";
  id: string;
  /** The record's own name, for the preview's tab. */
  label: string;
  /** What the chip says. */
  text: string;
}

/**
 * One editor at a time, as the title bar says it: someone else is editing (with Ask to edit), or,
 * to the one editing, someone asks to edit (with Hand over and Keep editing).
 */
export type LeaseNote =
  | {
      kind: "reader";
      /** Who is editing; null when their name isn't known. */
      holder: string | null;
      /** This person asked, and waits for an answer. */
      asking: boolean;
      /** They asked, and the holder kept editing. */
      declined: boolean;
      onAsk: () => void;
    }
  | {
      kind: "asked";
      name: string | null;
      /** Handing over: the unsaved text saves first. */
      busy: boolean;
      onHandOver: () => void;
      onKeep: () => void;
    };

/**
 * Google Docs' title bar, on one line: the Docs icon (back to the home), the title (click it, or
 * Enter on it, to rename in place), the star, where the document is filed (it opens in the preview),
 * who else is editing, whether it's saved, version history, the comments, and Share. Someone who may only view or
 * comment is told so beside the title. The menus are beneath it (doc-menubar.tsx).
 */
export function DocTitleBar({
  title,
  onRename,
  renameRequest = 0,
  onRenameEnd,
  starred,
  onStar,
  filing,
  onOpenFiling,
  status,
  tooLarge = false,
  onRetry,
  lease = null,
  comments,
  phoneEnd,
  onHistory,
  access = "editor",
  assistant,
  onShare,
}: {
  title: string;
  /** Renames it; absent when it can't be renamed (in the trash). */
  onRename?: (title: string) => void;
  /** Goes up by one for each File > Rename: the title becomes its field, selected. */
  renameRequest?: number;
  /** After Enter or Escape in the title: back to the text. */
  onRenameEnd: () => void;
  starred: boolean;
  /** Stars it or takes the star off; absent when it can't be starred (in the trash). */
  onStar?: () => void;
  filing: DocFiling;
  onOpenFiling: () => void;
  status: SaveStatus;
  /** The last save was refused as too long. */
  tooLarge?: boolean;
  onRetry: () => void;
  /** Someone else is editing, or someone asks to edit. */
  lease?: LeaseNote | null;
  /** How many comment threads are open, and Open comment history. */
  comments?: { open: number; onOpen: () => void };
  /** A phone's own controls, after the rest (the mode and the phone's menu): shown on a phone only. */
  phoneEnd?: React.ReactNode;
  /** See version history (File > Version history): the clock, as Google Docs' title bar has it. */
  onHistory?: () => void;
  /** What the signed-in person may do with it: a viewer or commenter is told so. */
  access?: DocRole;
  /** Spector beside the page (Tools > Ask Spector); absent where it's off. */
  assistant?: { open: boolean; onToggle: () => void };
  /** Opens the Share dialog; absent when it can't be shared (in the trash). */
  onShare?: () => void;
}) {
  const [platform] = useState(detectPlatform);
  const historyKeys = keysFor("version_history", platform) ?? undefined;
  return (
    <div className={TITLE_BAR}>
      <Tip label="Docs home">
        <Link
          href="/docs"
          aria-label="Docs home"
          className="flex size-10 shrink-0 items-center justify-center rounded-md transition-colors hover:bg-surface"
        >
          <ProductLogo product="docs" size={28} />
        </Link>
      </Tip>
      <div className="flex min-w-0 items-center gap-1">
        <DocTitle title={title} onRename={onRename} request={renameRequest} onEnd={onRenameEnd} />
        {onStar ? (
          <Tip label={starred ? "Starred" : "Star"}>
            <button
              type="button"
              aria-label="Star"
              aria-pressed={starred}
              onClick={onStar}
              className="inline-flex size-8 shrink-0 items-center justify-center rounded-md text-icon transition-colors hover:bg-surface hover:text-ink aria-pressed:text-cta max-sm:hidden"
            >
              <Star aria-hidden className={clsx("size-[18px]", starred && "fill-current")} />
            </button>
          </Tip>
        ) : null}
        <Tip label="Open in preview">
          <button
            type="button"
            onClick={onOpenFiling}
            className="ml-1 flex h-7 max-w-64 min-w-8 shrink items-center gap-1.5 rounded-sm border border-line bg-surface px-2 text-sm text-ink-2 transition-colors hover:border-line-strong hover:bg-surface-strong hover:text-ink max-sm:hidden"
          >
            {filing.kind === "matter" ? (
              <Briefcase aria-hidden className="size-3.5 shrink-0 text-icon" />
            ) : (
              <Building2 aria-hidden className="size-3.5 shrink-0 text-icon" />
            )}
            <span className="truncate">{filing.text}</span>
          </button>
        </Tip>
        {access !== "editor" ? <AccessNote access={access} /> : null}
      </div>
      {lease ? <Lease note={lease} /> : null}
      <SaveState status={status} tooLarge={tooLarge} onRetry={onRetry} />
      {comments || onHistory || onShare || assistant ? (
        <div className={clsx("flex shrink-0 items-center gap-0.5 pl-2", !lease && "ml-auto")}>
          {onHistory ? (
            <Tip label="See version history" shortcut={historyKeys}>
              <button
                type="button"
                aria-label="See version history"
                onClick={onHistory}
                className="inline-flex size-8 shrink-0 items-center justify-center rounded-md text-icon transition-colors hover:bg-surface hover:text-ink"
              >
                <History aria-hidden className="size-[18px]" />
              </button>
            </Tip>
          ) : null}
          {comments ? (
            <Tip label="Open comment history">
              <button
                type="button"
                aria-label={
                  comments.open
                    ? `Open comment history, ${comments.open} open ${comments.open === 1 ? "comment" : "comments"}`
                    : "Open comment history"
                }
                onClick={comments.onOpen}
                className="inline-flex h-8 shrink-0 items-center gap-1 rounded-md px-1.5 text-icon transition-colors hover:bg-surface hover:text-ink"
              >
                <MessageSquareText aria-hidden className="size-[18px]" />
                {comments.open ? (
                  <span aria-hidden className="text-xs font-medium tabular-nums text-ink-2">
                    {comments.open}
                  </span>
                ) : null}
              </button>
            </Tip>
          ) : null}
          {assistant ? (
            <Tip label={assistant.open ? "Close Spector" : "Ask Spector about this document"} shortcut={keysFor("ask_spector", platform) ?? undefined}>
              <Button
                variant="secondary"
                size="sm"
                aria-pressed={assistant.open}
                aria-label="AI: ask Spector about this document"
                onClick={assistant.onToggle}
                className="ml-1.5 aria-pressed:border-cta-line aria-pressed:bg-cta-soft aria-pressed:text-cta-ink max-sm:hidden"
              >
                <Sparkles aria-hidden className="text-cta" />
                AI
              </Button>
            </Tip>
          ) : null}
          {onShare ? (
            <Button variant="primary" size="sm" onClick={onShare} className="ml-1.5 rounded-full px-4">
              <Lock aria-hidden className="size-4" />
              Share
            </Button>
          ) : null}
        </div>
      ) : null}
      {phoneEnd ? (
        <div className={clsx("flex shrink-0 items-center gap-0.5 pl-1 sm:hidden", !comments && !lease && "ml-auto")}>
          {phoneEnd}
        </div>
      ) : null}
    </div>
  );
}

/** A viewer's or commenter's note beside the title, as Google Docs says "View only". */
function AccessNote({ access }: { access: Exclude<DocRole, "editor"> }) {
  const viewer = access === "viewer";
  return (
    <Tip
      label={
        viewer
          ? "You can view this document, but not edit it or comment on it. Ask someone who can edit it for access."
          : "You can comment on this document, but not edit it. Ask someone who can edit it for access."
      }
    >
      <span
        tabIndex={0}
        className={clsx(
          "ml-1 inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full bg-surface px-2.5 text-xs font-medium text-ink-2",
          FOCUS_RING,
        )}
      >
        {viewer ? (
          <Eye aria-hidden className="size-3.5" />
        ) : (
          <MessageSquare aria-hidden className="size-3.5" />
        )}
        {viewer ? "View only" : "Can comment"}
      </span>
    </Tip>
  );
}

/** Who else is editing, as the title bar says it, with what this person can do about it. */
function Lease({ note }: { note: LeaseNote }) {
  const who = (name: string | null) => name ?? "Someone";
  return (
    <div
      role="status"
      aria-label="Editing"
      className="ml-auto flex min-w-0 shrink items-center gap-2 text-sm text-ink-2"
    >
      {note.kind === "reader" ? (
        <>
          <span className="truncate">
            {who(note.holder)} {note.declined ? "is still editing" : "is editing"}
          </span>
          {note.asking ? (
            <span className="shrink-0 text-muted">Asked to edit</span>
          ) : (
            <Button size="sm" onClick={note.onAsk}>
              {note.declined ? "Ask again" : "Ask to edit"}
            </Button>
          )}
        </>
      ) : (
        <>
          <span className="truncate">{who(note.name)} asks to edit</span>
          <Button size="sm" variant="primary" loading={note.busy} onClick={note.onHandOver}>
            Hand over
          </Button>
          <Button size="sm" disabled={note.busy} onClick={note.onKeep}>
            Keep editing
          </Button>
        </>
      )}
    </div>
  );
}

/**
 * The title, renamed in place as in Google Docs. Click it (or Enter on it, or File > Rename) and it
 * becomes a field with the title selected; Enter or clicking away keeps what's typed, Escape leaves it
 * as it was.
 */
function DocTitle({
  title,
  onRename,
  request,
  onEnd,
}: {
  title: string;
  onRename?: (title: string) => void;
  request: number;
  onEnd: () => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const editing = draft !== null;
  const open = useRef(false);
  const input = useRef<HTMLInputElement>(null);
  // File > Rename asked again: the field opens, as a click on the title opens it.
  const [asked, setAsked] = useState(request);
  if (request !== asked) {
    setAsked(request);
    if (onRename && draft === null) setDraft(title);
  }

  useLayoutEffect(() => {
    if (!editing) return;
    open.current = true;
    input.current?.focus();
    input.current?.select();
  }, [editing]);

  // Room to read a word of it and to click it, however little there is beside the preview: what it's filed under gives way
  // first. A phone has no more to give.
  const heading = "min-w-0 text-lg font-normal text-ink sm:min-w-16";
  if (!onRename) return <h1 className={clsx(heading, "truncate px-1.5")}>{title}</h1>;

  const start = () => {
    open.current = true;
    setDraft(title);
  };
  // Once per rename, however it ends: the field can lose focus as it closes.
  const finish = (keep: boolean) => {
    if (!open.current) return;
    open.current = false;
    const next = draft ?? title;
    setDraft(null);
    if (keep && next !== title) onRename(next);
  };

  return (
    <h1 className={clsx(heading, "flex")}>
      {editing ? (
        <input
          ref={input}
          aria-label="Rename"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => finish(true)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing) {
              e.preventDefault();
              finish(true);
              onEnd();
            } else if (e.key === "Escape") {
              // Escape here is the field's; the preview mustn't close on it.
              e.preventDefault();
              finish(false);
              onEnd();
            }
          }}
          spellCheck={false}
          autoComplete="off"
          className="field-sizing-content h-8 max-w-full min-w-[12ch] rounded-sm border border-cta bg-paper px-1.5 text-lg text-ink shadow-[0_0_0_3px_var(--focus-halo)] outline-none"
        />
      ) : (
        <Tip label="Rename">
          <button
            type="button"
            onClick={start}
            className="block h-8 max-w-full min-w-0 truncate rounded-sm border border-transparent px-1.5 text-left text-lg text-ink transition-colors hover:border-line-strong"
          >
            {title}
          </button>
        </Tip>
      )}
    </h1>
  );
}

/**
 * Whether it's saved, as Google Docs says it beside the title: a save that failed offers Retry,
 * offline says so (the text is kept in this browser until it saves), and signed out offers Sign in
 * again, in a new tab, so this one keeps the text and saves once it's back.
 */
function SaveState({
  status,
  tooLarge,
  onRetry,
}: {
  status: SaveStatus;
  tooLarge: boolean;
  onRetry: () => void;
}) {
  return (
    <div
      role="status"
      aria-label="Document status"
      className="ml-2 flex shrink-0 items-center gap-1.5 text-xs whitespace-nowrap text-muted"
    >
      {status === "saved" ? (
        <>
          <CloudCheck aria-hidden className="size-4 text-icon" />
          {/* On a phone the cloud says it, and a screen reader still hears it. */}
          <span className="max-sm:sr-only">Saved</span>
        </>
      ) : status === "saving" || status === "unsaved" ? (
        <>
          <CloudUpload aria-hidden className="size-4 text-icon" />
          <span className="max-sm:sr-only">Saving…</span>
        </>
      ) : status === "error" && tooLarge ? (
        <>
          <CloudAlert aria-hidden className="size-4 text-danger-mark" />
          <span className="text-danger">This document is too long to save</span>
        </>
      ) : status === "error" ? (
        <>
          <CloudAlert aria-hidden className="size-4 text-danger-mark" />
          <span className="text-danger">Couldn&apos;t save.</span>{" "}
          <button
            type="button"
            onClick={onRetry}
            className="rounded-xs font-medium text-cta-ink hover:underline"
          >
            Retry
          </button>
        </>
      ) : status === "offline" ? (
        <>
          <CloudOff aria-hidden className="size-4 text-icon" />
          <span className="max-sm:sr-only">Offline</span>
        </>
      ) : status === "signed_out" ? (
        <>
          <CloudAlert aria-hidden className="size-4 text-danger-mark" />
          <span className="text-danger">You were signed out.</span>{" "}
          <a
            href="/sign-in"
            target="_blank"
            rel="noopener"
            className="rounded-xs font-medium text-cta-ink hover:underline"
          >
            Sign in again
          </a>
        </>
      ) : null}
    </div>
  );
}
