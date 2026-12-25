"use client";

import { cn } from "@/lib/cn";
import { useLive, type PersonState } from "./live";

/** Someone as colleagues see them: here or away (away when they said so), with the status they set. */
export function usePersonState(id: string | null | undefined): PersonState {
  const { presence } = useLive();
  const p = id ? presence[id] : undefined;
  return p ? { ...p, state: p.away ? "away" : p.state } : { state: "away" };
}

export function PresenceDot({ state, className }: { state: PersonState["state"]; className?: string }) {
  return <span aria-hidden className={cn("size-2 shrink-0 rounded-full border", state === "active" ? "border-ok bg-ok" : "border-muted bg-paper", className)} />;
}
