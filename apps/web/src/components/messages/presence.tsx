"use client";

import { cn } from "@/lib/cn";
import { useLive, type PersonState } from "./live";

/** Someone as colleagues see them: here or away (away when they said so), with the status they set. */
export function usePersonState(id: string | null | undefined): PersonState {
  const { presence } = useLive();
  const p = id ? presence[id] : undefined;
  return p ? { ...p, state: p.away ? "away" : p.state } : { state: "away" };
}

/** You, as colleagues see you. This tab knows whether you're here, so it doesn't wait to be told. */
export function useMyState(id: string): PersonState {
  const mine = usePersonState(id);
  const { here } = useLive();
  return { ...mine, state: mine.away ? "away" : here };
}

export function PresenceDot({ state, className }: { state: PersonState["state"]; className?: string }) {
  return <span aria-hidden className={cn("size-2 shrink-0 rounded-full border", state === "active" ? "border-ok bg-ok" : "border-muted bg-paper", className)} />;
}
