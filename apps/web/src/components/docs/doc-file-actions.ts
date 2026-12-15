"use client";

import { useRouter } from "next/navigation";
import { useCallback } from "react";
import { useShell } from "../shell/shell-context";
import type { SaveStatus } from "./doc-saves";
import {
  copyWithNotice,
  createWithNotice,
  moveWithNotice,
  removeWithNotice,
  restoreUndo,
} from "./file-calls";
import type { DocFiling } from "./filing";

/*
 * File's items that work on the document as a whole, from inside it, with the Docs home's calls,
 * messages and Undo (file-calls.ts). What was typed is saved first. A copy is made from what the
 * server has, so while the save is failing (the connection, too long, changed elsewhere) Make a
 * copy says so and makes none, rather than leave the latest changes out. Going to a new document or
 * the trash keeps any unsaved text in this tab, with its notice (doc-saves.ts). A new document or a
 * copy opens in this tab (router.push after the await: a new window opened then would be stopped as
 * a popup).
 */

/** This document's saves, as the File menu needs them. */
export interface FileSaves {
  flush: () => Promise<void>;
  dirty: () => boolean;
  status: SaveStatus;
  tooLarge: boolean;
}

/**
 * Why a copy made now would leave the latest changes out, in the save status's words; null if none.
 */
export function unsavedForCopy(saves: FileSaves): string | null {
  if (!saves.dirty()) return null;
  if (saves.status === "error")
    return saves.tooLarge
      ? "This document is too long to save, so a copy would leave out your latest changes."
      : "Couldn't save, so a copy would leave out your latest changes. Retry, then make the copy.";
  if (saves.status === "stale")
    return "What you typed since it changed elsewhere isn't saved, so a copy would leave it out.";
  if (saves.status === "outdated")
    return "Your latest changes aren't saved, so a copy would leave them out. Reload for the new version of Spector, then make the copy.";
  return null;
}

export function useDocFileActions({
  docId,
  saves,
  filing,
  onMoved,
}: {
  docId: string;
  /** This document's saves: flushed before it's copied, left or trashed. */
  saves: FileSaves;
  /** Where it's filed now. */
  filing: DocFiling;
  /** Moved: shown at once, before the page is read again. */
  onMoved: (filing: DocFiling) => void;
}) {
  const { notify } = useShell();
  const router = useRouter();

  /** File > New document, filed where the person picked; true once it's opening. */
  const create = useCallback(
    async (to: DocFiling) => {
      await saves.flush();
      const id = await createWithNotice(to, null, notify);
      if (!id) return false;
      router.push(`/docs/${id}`);
      return true;
    },
    [notify, router, saves],
  );

  /** File > Make a copy: the copy opens, with a toast. */
  const makeCopy = useCallback(async () => {
    await saves.flush();
    const unsaved = unsavedForCopy(saves);
    if (unsaved) return notify(unsaved, { tone: "danger" });
    const id = await copyWithNotice(docId, notify);
    if (id) router.push(`/docs/${id}`);
  }, [docId, notify, router, saves]);

  /** File > Move; true once it's moved (or was already there). */
  const move = useCallback(
    async (to: DocFiling) => {
      const moved = await moveWithNotice(docId, filing, to, notify);
      if (moved === "moved") {
        onMoved(to);
        router.refresh();
      }
      return moved !== "failed";
    },
    [docId, filing, notify, onMoved, router],
  );

  /** File > Move to trash: to the Docs home, with Undo. */
  const trash = useCallback(async () => {
    await saves.flush();
    if (!(await removeWithNotice(docId, notify))) return;
    router.push("/docs");
    notify("Document moved to trash", { undo: restoreUndo(docId, () => router.refresh()) });
  }, [docId, notify, router, saves]);

  return { create, makeCopy, move, trash };
}
