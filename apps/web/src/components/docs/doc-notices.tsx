"use client";

import { clockTime } from "@spector/core/docs";
import { CloudOff, FileX, RotateCw, Trash2, UserPen } from "lucide-react";
import { Button } from "../ui";
import type { GoneBecause, Newer } from "./doc-saves";

/*
 * The bands under the editor's chrome that say why its text isn't saving, and what to do: someone saved a newer
 * revision (Reload), someone else is editing now (Reload), the tab is on an older version of Spector (Reload, the
 * text kept), it went to the trash (Restore), it's gone for this person, or
 * theirs only to read now (copy what you typed), and text kept in
 * this browser from a visit that didn't save (Restore or Discard).
 */

const BAND =
  "flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-warn-line bg-warn-soft px-4 py-2.5 md:px-6";

/**
 * Saving stopped because there's a newer revision: who saved it and when (in the firm's time), and Reload. Or
 * because someone else is editing now (`editing`): who, and Reload, which opens it as they edit.
 */
export function StaleNotice({
  newer,
  timeZone,
  editing = false,
  onReload,
}: {
  newer: Newer | null;
  timeZone: string;
  editing?: boolean;
  onReload: () => void;
}) {
  const at = newer?.at ? new Date(newer.at) : null;
  const when = at && !Number.isNaN(at.getTime()) ? clockTime(at, timeZone) : null;
  const who = newer?.by && when ? `${newer.by} saved it at ${when}. ` : "";
  const Icon = editing ? UserPen : RotateCw;
  return (
    <div role="alert" className={BAND}>
      <Icon aria-hidden className="size-4 shrink-0 text-warn-mark" />
      <div className="min-w-0 flex-1 text-sm">
        <p className="font-medium text-ink">
          {editing
            ? `${newer?.by ?? "Someone else"} is editing this document now`
            : "This document changed in another tab or by someone else"}
        </p>
        <p className="text-ink-2">
          {editing ? "" : who}What you typed since isn&apos;t saved. It&apos;s kept in this browser:
          reload to compare it with the newer version, then copy it or keep it as a separate draft.
        </p>
      </div>
      <Button size="sm" variant="primary" onClick={onReload}>
        Reload
      </Button>
    </div>
  );
}

/**
 * Saving stopped because the tab is on an older version of Spector, whose saves would leave out what that version
 * doesn't know. Reload gets the new one, and what was typed (`typed`) is offered back there when the browser kept
 * it (`kept`); otherwise it's to copy first.
 */
export function OutdatedNotice({
  typed,
  kept,
  onReload,
}: {
  typed: boolean;
  kept: boolean;
  onReload: () => void;
}) {
  return (
    <div role="alert" className={BAND}>
      <RotateCw aria-hidden className="size-4 shrink-0 text-warn-mark" />
      <div className="min-w-0 flex-1 text-sm">
        <p className="font-medium text-ink">Reload the page to get the new version of Spector</p>
        <p className="text-ink-2">
          This tab has an older version, which can&apos;t save this document any more.
          {!typed
            ? null
            : kept
              ? " This browser kept what you typed since: restore it after reloading."
              : " What you typed since isn't saved: copy anything you want to keep, then reload."}
        </p>
      </div>
      <Button size="sm" variant="primary" onClick={onReload}>
        Reload
      </Button>
    </div>
  );
}

/** Saving stopped because the document went to the trash while it was open: Restore saves what was typed. */
export function RemovedNotice({
  restoring,
  onRestore,
}: {
  restoring: boolean;
  onRestore: () => void;
}) {
  return (
    <div role="alert" className={BAND}>
      <Trash2 aria-hidden className="size-4 shrink-0 text-warn-mark" />
      <div className="min-w-0 flex-1 text-sm">
        <p className="font-medium text-ink">This document was moved to the trash</p>
        <p className="text-ink-2">
          What you typed since isn&apos;t saved. Restore it to keep your changes.
        </p>
      </div>
      <Button size="sm" variant="primary" loading={restoring} onClick={onRestore}>
        Restore
      </Button>
    </div>
  );
}

/**
 * Saving stopped for good: the document isn't there for this person any more. A wall reads as a missing
 * document, so "deleted" and "access removed" are said together; a refusal outright says access was removed.
 */
export function GoneNotice({ because }: { because: GoneBecause | null }) {
  return (
    <div role="alert" className={BAND}>
      <FileX aria-hidden className="size-4 shrink-0 text-warn-mark" />
      <div className="min-w-0 flex-1 text-sm">
        <p className="font-medium text-ink">
          {because === "forbidden"
            ? "Your access to this document was removed"
            : "This document was deleted, or your access to it was removed"}
        </p>
        <p className="text-ink-2">
          What you typed since isn&apos;t saved, and can&apos;t be: copy anything you want to keep.
        </p>
      </div>
    </div>
  );
}

/**
 * Saving stopped because this person was made a viewer, or a commenter, while it was open. The browser keeps what they
 * typed, and offers it back if they can edit again.
 */
export function ViewOnlyNotice({ comments }: { comments: boolean }) {
  return (
    <div role="alert" className={BAND}>
      <FileX aria-hidden className="size-4 shrink-0 text-warn-mark" />
      <div className="min-w-0 flex-1 text-sm">
        <p className="font-medium text-ink">
          {comments
            ? "You can comment on this document now, but not edit it"
            : "You can view this document now, but not edit it"}
        </p>
        <p className="text-ink-2">
          What you typed since isn&apos;t saved: copy anything you want to keep. If you can edit it again, this browser
          offers it back.
        </p>
      </div>
    </div>
  );
}

/** Text kept in this browser from a visit that didn't save (offline, signed out, the tab closed): offered back. */
export function KeptNotice({
  at,
  timeZone,
  without,
  onRestore,
  onDiscard,
}: {
  at: number;
  timeZone: string;
  /**
   * What this document has that the build which kept the text couldn't show ("footnotes", addedSince in
   * @spector/core/docs): it isn't in the kept text, so restoring that takes it out. Usually nothing.
   */
  without: readonly string[];
  onRestore: () => void;
  onDiscard: () => void;
}) {
  const when = clockTime(new Date(at), timeZone);
  const lost = without.join(" and ");
  return (
    <section aria-label="Unsaved changes" className={BAND}>
      <CloudOff aria-hidden className="size-4 shrink-0 text-warn-mark" />
      <div className="min-w-0 flex-1 text-sm">
        <p className="font-medium text-ink">You have changes that weren&apos;t saved</p>
        <p className="text-ink-2">
          {lost
            ? `This browser kept what you typed at ${when}, in an older version of Spector that can't show this document's ${lost}. Restoring it replaces the whole document, its ${lost} included. You can undo that.`
            : `This browser kept what you typed at ${when}. Restore it to keep editing from there.`}
        </p>
      </div>
      <Button size="sm" variant="primary" onClick={onRestore}>
        Restore
      </Button>
      <Button size="sm" onClick={onDiscard}>
        Discard
      </Button>
    </section>
  );
}
