"use client";

import { useRouter } from "next/navigation";
import { useCallback } from "react";
import {
  copyDocument,
  createDocument,
  moveDocument,
  removeDocument,
  restoreDocument,
} from "@/app/(paper)/(app)/docs/actions";
import { useShell } from "../shell/shell-context";
import { filingLabel, type DocFiling } from "./filing";

/*
 * File's items that work on the document as a whole, from inside it, with the same server actions,
 * messages and Undo as the Docs home's row menu. What was typed is saved first, so a copy, a new
 * document or the trash never leaves the last words behind. A new document or a copy opens in this
 * tab (router.push after the await: a new window opened then would be stopped as a popup).
 */

export function useDocFileActions({
  docId,
  saves,
  filing,
  onMoved,
}: {
  docId: string;
  /** This document's saves: flushed before it's copied, left or trashed. */
  saves: { flush: () => Promise<void> };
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
      let result: Awaited<ReturnType<typeof createDocument>>;
      try {
        result = await createDocument({
          clientId: to.client.id,
          matterId: to.matter?.id ?? null,
          templateId: null,
        });
      } catch {
        result = { error: "failed" };
      }
      if ("error" in result) {
        notify(
          result.error === "invalid"
            ? "A document can't be filed there. Pick another client or matter."
            : "Couldn't create the document. Try again.",
          { tone: "danger" },
        );
        return false;
      }
      router.push(`/docs/${result.id}`);
      return true;
    },
    [notify, router, saves],
  );

  /** File > Make a copy: the copy opens, with a toast. */
  const makeCopy = useCallback(async () => {
    await saves.flush();
    let result: Awaited<ReturnType<typeof copyDocument>>;
    try {
      result = await copyDocument(docId);
    } catch {
      result = { error: "failed" };
    }
    if ("error" in result) {
      notify(
        result.error === "missing"
          ? "This document isn't there any more."
          : result.error === "invalid"
            ? "A copy can't be filed where this document is: its client or matter was deleted. Move it first."
            : "Couldn't copy the document. Try again.",
        { tone: "danger" },
      );
      return;
    }
    notify("Copy made");
    router.push(`/docs/${result.id}`);
  }, [docId, notify, router, saves]);

  /** File > Move; true once it's moved (or was already there). */
  const move = useCallback(
    async (to: DocFiling) => {
      if (
        to.client.id === filing.client.id &&
        (to.matter?.id ?? null) === (filing.matter?.id ?? null)
      )
        return true;
      let result: Awaited<ReturnType<typeof moveDocument>>;
      try {
        result = await moveDocument(docId, {
          clientId: to.client.id,
          matterId: to.matter?.id ?? null,
        });
      } catch {
        result = { error: "failed" };
      }
      if ("error" in result) {
        notify(
          result.error === "missing"
            ? "This document isn't there any more."
            : result.error === "invalid"
              ? "That matter isn't one of the client's. Pick another."
              : "Couldn't move the document. Try again.",
          { tone: "danger" },
        );
        return false;
      }
      onMoved(to);
      notify(`Moved to ${filingLabel(to)}`);
      router.refresh();
      return true;
    },
    [docId, filing, notify, onMoved, router],
  );

  /** File > Move to trash: to the Docs home, with Undo. */
  const trash = useCallback(async () => {
    await saves.flush();
    let result: Awaited<ReturnType<typeof removeDocument>>;
    try {
      result = await removeDocument(docId);
    } catch {
      result = { error: "failed" };
    }
    if ("error" in result) {
      notify(
        result.error === "missing"
          ? "This document isn't there any more."
          : "Couldn't move the document to the trash. Try again.",
        { tone: "danger" },
      );
      return;
    }
    router.push("/docs");
    notify("Document moved to trash", {
      undo: {
        done: "Document restored",
        run: async () => {
          const back = await restoreDocument(docId).catch(() => ({ error: "failed" as const }));
          if (!("ok" in back)) return false;
          router.refresh();
          return true;
        },
      },
    });
  }, [docId, notify, router, saves]);

  return { create, makeCopy, move, trash };
}
