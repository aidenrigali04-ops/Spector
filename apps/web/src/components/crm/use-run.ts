"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useShell } from "../shell/shell-context";

export type RunResult = { ok: true } | { ok: false; message: string };
export type Run = (action: () => Promise<RunResult>, done: string) => Promise<boolean>;

/** Runs an action, says what happened, and rereads the page. */
export function useRun(): { run: Run; busy: boolean } {
  const { notify } = useShell();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const run: Run = async (action, done) => {
    if (busy) return false;
    setBusy(true);
    try {
      const r = await action().catch((): RunResult => ({ ok: false, message: "Couldn't reach Spector. Check your connection and try again." }));
      if (!r.ok) {
        notify(r.message, { tone: "danger" });
        return false;
      }
      notify(done);
      router.refresh();
      return true;
    } finally {
      setBusy(false);
    }
  };
  return { run, busy };
}
