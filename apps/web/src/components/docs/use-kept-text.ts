"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { DocSaves, KeptFind } from "./doc-saves";

/*
 * Text this browser kept from a visit that never saved (offline, signed out, the tab closed, someone saved first),
 * offered once the editor has loaded (keptCopy):
 *
 * - to restore, while it was typed on the revision the document is at and nothing is typed here since, and only
 *   once the editor can edit. Newer text that arrives after the offer (the lease handed over with it, the page kept
 *   for Back while someone saved) turns it into a conflict, and Restore reads it again, so kept text never lands on
 *   a revision it didn't see;
 * - as a conflict, once someone has saved over the revision it was typed on: to compare, copy, save as a separate
 *   draft or discard. That needs no lease, so it's offered while someone else edits too.
 *
 * Nothing is let go but by Discard, a separate draft saved, or (restored) this tab's next save.
 */
export function useKeptText(saves: DocSaves, loaded: boolean, editable: boolean) {
  const [found, setFound] = useState<KeptFind | null>(null);
  // Looked once the editor loaded, and again once it can edit (a restore isn't offered before).
  const looked = useRef<"no" | "loaded" | "editable">("no");
  const look = useCallback(async () => {
    const next = await saves.keptCopy();
    setFound(next);
    return next;
  }, [saves]);
  useEffect(() => {
    const now = !loaded ? "no" : editable ? "editable" : "loaded";
    if (now === "no" || looked.current === now || looked.current === "editable") return;
    let live = true;
    void saves.keptCopy().then((next) => {
      if (!live) return;
      looked.current = now;
      setFound(next);
    });
    return () => {
      live = false;
    };
  }, [loaded, editable, saves]);

  const offer =
    editable &&
    found?.kind === "restore" &&
    found.text.revision === saves.revision &&
    !saves.dirty()
      ? found
      : null;
  const conflict = loaded && found?.kind === "conflict" ? found : null;

  /** Newer text arrived: what was offered is looked at again, against the revision now shown. */
  const withdraw = useCallback(() => {
    setFound(null);
    void look();
  }, [look]);

  /** The kept text, read again for Restore: null when the document has moved on since (a conflict then). */
  const restore = useCallback(async (): Promise<KeptFind | null> => {
    const next = await look();
    if (next?.kind !== "restore" || next.text.revision !== saves.revision) return null;
    setFound(null);
    return next;
  }, [look, saves]);

  /** Discard, or saved apart as its own draft: that text is let go, and the next kept one (if any) is offered. */
  const settle = useCallback(
    async (key: string) => {
      setFound(null);
      await saves.forgetKeptAt(key);
      await look();
    },
    [look, saves],
  );

  return { offer, conflict, withdraw, restore, settle };
}
