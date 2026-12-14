"use client";

import { clsx } from "clsx";
import { Briefcase, Building2, CloudAlert, CloudCheck, CloudUpload, Star } from "lucide-react";
import Link from "next/link";
import { useLayoutEffect, useRef, useState } from "react";
import { ProductLogo } from "../brand/logos";
import { Tip } from "../ui";
import { TITLE_BAR } from "./doc-page";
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
 * Google Docs' title bar, on one line: the Docs icon (back to the home), the title (click it, or
 * Enter on it, to rename in place), the star, where the document is filed (it opens in the preview),
 * and whether it's saved. The menus are beneath it (doc-menubar.tsx); History, Comments and Share come
 * with their slices.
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
}) {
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
              className="inline-flex size-8 shrink-0 items-center justify-center rounded-md text-icon transition-colors hover:bg-surface hover:text-ink aria-pressed:text-cta"
            >
              <Star aria-hidden className={clsx("size-[18px]", starred && "fill-current")} />
            </button>
          </Tip>
        ) : null}
        <Tip label="Open in preview">
          <button
            type="button"
            onClick={onOpenFiling}
            className="ml-1 flex h-7 max-w-64 min-w-0 shrink items-center gap-1.5 rounded-sm border border-line bg-surface px-2 text-sm text-ink-2 transition-colors hover:border-line-strong hover:bg-surface-strong hover:text-ink"
          >
            {filing.kind === "matter" ? (
              <Briefcase aria-hidden className="size-3.5 shrink-0 text-icon" />
            ) : (
              <Building2 aria-hidden className="size-3.5 shrink-0 text-icon" />
            )}
            <span className="truncate">{filing.text}</span>
          </button>
        </Tip>
      </div>
      <SaveState status={status} tooLarge={tooLarge} onRetry={onRetry} />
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

  const heading = "min-w-0 text-lg font-normal text-ink";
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

/** Whether it's saved, as Google Docs says it beside the title; a save that failed offers Retry. */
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
          Saved
        </>
      ) : status === "saving" || status === "unsaved" ? (
        <>
          <CloudUpload aria-hidden className="size-4 text-icon" />
          Saving…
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
      ) : null}
    </div>
  );
}
