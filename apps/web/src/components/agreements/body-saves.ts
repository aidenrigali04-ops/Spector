"use client";

import type { PMDoc } from "@spector/core/agreements";
import { useCallback, useEffect, useRef, useState } from "react";
import { saveAgreementBody } from "@/app/(paper)/(app)/agreements/actions";

/*
 * A draft's text, saved as it's typed: one save at a time, after a pause (at most 4 seconds into a burst), each
 * naming the version of the text the last one left, so two tabs can't quietly overwrite each other. Values and
 * recipients change the agreement but not its text, so they never make a save stale. A failed save keeps the text
 * and tries again; a stale one stops and says so, keeping the text on screen.
 */

export type BodySaveStatus = "saved" | "unsaved" | "saving" | "error" | "stale" | "locked";

const DELAY_MS = 700;
const MAX_WAIT_MS = 4000;
const RETRY_MS = [1000, 3000, 8000, 15_000];

/** How a document's text is saved: the agreement's by default, a template's on the template page. */
export type SaveBody = typeof saveAgreementBody;

export function useBodySaves(agreementId: string, initialVersion: string, save: SaveBody = saveAgreementBody) {
  const [status, setStatus] = useState<BodySaveStatus>("saved");
  const version = useRef(initialVersion);
  const pending = useRef<PMDoc | null>(null);
  const inflight = useRef(false);
  const stopped = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const firstUnsaved = useRef<number | null>(null);
  const failures = useRef(0);

  // The retry timer calls the latest flush through this, so flush needn't name itself.
  const again = useRef<() => void>(() => {});

  const flush = useCallback(async (): Promise<void> => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    // One save at a time; text typed while one is out goes in the next, until nothing waits.
    while (!inflight.current && !stopped.current && pending.current) {
      const doc = pending.current;
      pending.current = null;
      inflight.current = true;
      setStatus("saving");
      let r: Awaited<ReturnType<SaveBody>>;
      try {
        r = await save(agreementId, JSON.stringify(doc), version.current);
      } catch {
        r = { ok: false, error: "failed", message: "Couldn't reach Spector." };
      }
      inflight.current = false;
      if (r.ok) {
        version.current = r.data.version;
        failures.current = 0;
        continue;
      }
      pending.current = pending.current ?? doc;
      if (r.error === "stale" || r.error === "not_draft" || r.error === "not_found" || r.error === "forbidden") {
        stopped.current = true;
        setStatus(r.error === "stale" ? "stale" : "locked");
        return;
      }
      setStatus("error");
      // The same text would be refused again: only the next change tries.
      if (r.error === "invalid") return;
      const wait = RETRY_MS[Math.min(failures.current, RETRY_MS.length - 1)]!;
      failures.current += 1;
      timer.current = setTimeout(() => again.current(), wait);
      return;
    }
    if (!inflight.current && !stopped.current && !pending.current) {
      firstUnsaved.current = null;
      setStatus("saved");
    }
  }, [agreementId, save]);

  useEffect(() => {
    again.current = () => void flush();
  }, [flush]);

  const change = useCallback(
    (doc: PMDoc) => {
      if (stopped.current) return;
      pending.current = doc;
      setStatus((s) => (s === "saving" ? s : "unsaved"));
      const now = Date.now();
      firstUnsaved.current ??= now;
      if (timer.current) clearTimeout(timer.current);
      const wait = Math.max(0, Math.min(DELAY_MS, firstUnsaved.current + MAX_WAIT_MS - now));
      timer.current = setTimeout(() => void flush(), wait);
    },
    [flush],
  );

  // Leaving the page saves what's waiting; closing the tab with text unsaved asks first.
  useEffect(() => {
    const guard = (e: BeforeUnloadEvent) => {
      if (pending.current || inflight.current) e.preventDefault();
    };
    window.addEventListener("beforeunload", guard);
    return () => {
      window.removeEventListener("beforeunload", guard);
      void flush();
    };
  }, [flush]);

  /** Saves what waits and resolves once nothing is unsaved: true, or false when the text can't be saved now. */
  const settle = useCallback(async (): Promise<boolean> => {
    for (let tries = 0; tries < 40; tries += 1) {
      await flush();
      if (stopped.current) return false;
      if (!inflight.current && !pending.current) return true;
      // A save is still out, or one just failed and waits to retry.
      await new Promise((done) => setTimeout(done, 150));
    }
    return false;
  }, [flush]);

  return { status, change, flush, settle };
}

export const SAVE_LABEL: Record<BodySaveStatus, string> = {
  saved: "Saved",
  unsaved: "Saving…",
  saving: "Saving…",
  error: "Couldn't save. Trying again…",
  stale: "Changed elsewhere. Reload to see it; your text is still here to copy.",
  locked: "This agreement is no longer a draft.",
};
