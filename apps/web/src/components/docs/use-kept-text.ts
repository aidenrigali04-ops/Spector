"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { KeptText } from "./doc-keep";
import type { DocSaves } from "./doc-saves";

/*
 * Text this browser kept from a visit that never saved (offline, signed out, the tab closed), offered back once the
 * editor can edit. Only while it was typed on the revision the document is at, with nothing typed here since: newer
 * text that arrives after the offer (the lease handed over with it, the page kept for Back while someone saved)
 * withdraws it, and Restore reads it again, so kept text never lands on a revision it didn't see.
 */
export function useKeptText(saves: DocSaves, ready: boolean) {
  const [kept, setKept] = useState<KeptText | null>(null);
  // Looked once: offered, or there was nothing to offer. Not before the editor can edit (a reader isn't offered it).
  const looked = useRef(false);
  useEffect(() => {
    if (looked.current || !ready) return;
    let live = true;
    void saves.keptCopy().then((found) => {
      if (!live) return;
      looked.current = true;
      setKept(found);
    });
    return () => {
      live = false;
    };
  }, [ready, saves]);

  const offer = ready && kept && kept.revision === saves.revision && !saves.dirty() ? kept : null;

  /** Newer text arrived: what was offered was typed on an older revision, so it's let go (as an opening editor would). */
  const withdraw = useCallback(() => {
    setKept(null);
    void saves.keptCopy();
  }, [saves]);

  /** The kept text, read again for Restore: null when the document has moved on since (it's let go then). */
  const restore = useCallback(async (): Promise<KeptText | null> => {
    setKept(null);
    const found = await saves.keptCopy();
    return found && found.revision === saves.revision ? found : null;
  }, [saves]);

  /** Discard: the kept text is let go. */
  const discard = useCallback(() => {
    setKept(null);
    void saves.forgetKept();
  }, [saves]);

  return { offer, withdraw, restore, discard };
}
