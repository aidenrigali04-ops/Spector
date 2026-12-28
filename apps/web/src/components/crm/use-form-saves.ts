"use client";

import type { FormContent } from "@spector/core/intake";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { save } from "@/app/(paper)/(app)/clients/form-actions";
import type { FormResult } from "@/server/intake-forms";

/*
 * Keeps a form as it's changed: a moment after the last change, one save at a time, each over the one before it. A save
 * that fails says so and is tried again with the next change; one that finds someone else's changes stops, since saving
 * again would write over them.
 */

export interface FormDraft {
  name: string;
  draft: FormContent;
}

export type SaveState = { at: "kept" | "saving" } | { at: "failed"; message: string; field?: "name"; changed?: true };

const PAUSE_MS = 700;
const OFFLINE: FormResult<{ seen: string }> = { ok: false, message: "Couldn't reach Spector. Check your connection and try again." };

export function useFormSaves(id: string, first: FormDraft & { seen: string }) {
  const [state, setState] = useState<SaveState>({ at: "kept" });
  const [touched, setTouched] = useState(false);
  const refs = useRef({ kept: first as FormDraft, latest: first as FormDraft, seen: first.seen, stopped: false, timer: 0, running: null as Promise<boolean> | null });

  /** Saves what's waiting now. True once everything is kept. */
  const flush = useCallback((): Promise<boolean> => {
    const r = refs.current;
    window.clearTimeout(r.timer);
    if (r.running) return r.running;
    const work = async () => {
      while (r.latest !== r.kept) {
        if (r.stopped) return false;
        const sending = r.latest;
        setState({ at: "saving" });
        const done = await save(id, r.seen, sending).catch(() => OFFLINE);
        if (!done.ok) {
          r.stopped = Boolean(done.changed);
          setState({ at: "failed", message: done.message, field: done.field, changed: done.changed });
          return false;
        }
        r.seen = done.seen;
        r.kept = sending;
      }
      setState({ at: "kept" });
      return true;
    };
    r.running = work().finally(() => (r.running = null));
    return r.running;
  }, [id]);

  const change = useCallback(
    (next: Partial<FormDraft>) => {
      const r = refs.current;
      r.latest = { ...r.latest, ...next };
      setTouched(true);
      window.clearTimeout(r.timer);
      if (r.stopped) return;
      setState({ at: "saving" });
      r.timer = window.setTimeout(() => void flush(), PAUSE_MS);
    },
    [flush],
  );

  useEffect(() => {
    const r = refs.current;
    const leaving = (e: BeforeUnloadEvent) => {
      if (r.latest !== r.kept) e.preventDefault();
    };
    window.addEventListener("beforeunload", leaving);
    return () => {
      window.removeEventListener("beforeunload", leaving);
      // Gone to another page of Spector: what's waiting is saved on the way.
      if (r.latest !== r.kept) void flush();
    };
  }, [flush]);

  return useMemo(
    () => ({
      state,
      /** Something has changed since the page opened. */
      touched,
      change,
      flush,
      seen: () => refs.current.seen,
      /** The form as it's now, for something that runs later. */
      latest: () => refs.current.latest,
      /** Published: what's kept now is as of `seen`, and there is nothing new. */
      published: (seen: string) => {
        refs.current.seen = seen;
        setTouched(false);
      },
    }),
    [state, touched, change, flush],
  );
}
