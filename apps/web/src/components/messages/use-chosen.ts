"use client";

import { useState } from "react";
import { useShell } from "@/components/shell/shell-context";
import type { Result } from "@/server/messages/write";
import { offline } from "./use-messages";

/**
 * A setting as it's shown: what's chosen, at once, and what's saved when that's news or the choice was refused. Gives
 * back whether it was saved.
 */
export function useChosen<T extends string | boolean | null>(saved: T) {
  const { notify } = useShell();
  const [chosen, setChosen] = useState(saved);
  const [was, setWas] = useState(saved);
  if (was !== saved) {
    setWas(saved);
    setChosen(saved);
  }
  const choose = async (next: T, write: () => Promise<Result<unknown>>): Promise<boolean> => {
    setChosen(next);
    const r = await write().catch(offline("Nothing changed."));
    if (r.ok) return true;
    setChosen((now) => (now === next ? saved : now));
    notify(r.error, { tone: "danger" });
    return false;
  };
  return [chosen, choose] as const;
}
