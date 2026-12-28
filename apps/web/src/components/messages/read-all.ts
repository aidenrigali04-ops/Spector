"use client";

import { useCallback } from "react";
import { useShell } from "@/components/shell/shell-context";
import { readEverything, unreadEverything } from "@/server/messages/sidebar-actions";
import { useLive } from "./live";
import { offline } from "./use-messages";

/** Marks everything read that this window has shown, read as of a time, and says so with a way back. */
export function useReadAll(): (asOf: string) => Promise<void> {
  const { notify } = useShell();
  const { reload, shownTo } = useLive();
  return useCallback(async (asOf) => {
    const r = await readEverything(shownTo(asOf)).catch(offline("Nothing was marked as read."));
    if (!r.ok) return notify(r.error, { tone: "danger" });
    if (!r.data.places.length && !r.data.threads.length) return notify("You’re up to date");
    reload();
    notify("Everything is marked as read", {
      undo: {
        run: async () => {
          const undone = await unreadEverything(r.data).catch(offline("Everything is still marked as read."));
          if (undone.ok) reload();
          return undone.ok;
        },
        done: "Marked as it was",
      },
    });
  }, [notify, reload, shownTo]);
}
