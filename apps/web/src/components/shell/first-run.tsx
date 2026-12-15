"use client";

import { SpectorMark } from "@/components/brand/logos";
import { useSyncExternalStore } from "react";
import { NEW_SESSION_PROMPT } from "./chat-column";

export function partOfDay(hour: number): string {
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

export const ASKING_HEADING = "What are we working on?";

const subscribe = () => () => {};

/**
 * The first-run screen's heading: the Spector mark beside a greeting by the person's local time, in the
 * display serif, and the one line under it. The server can't know the person's clock, so the greeting
 * renders after hydration (useSyncExternalStore's server snapshot is empty); its line box is reserved
 * so nothing shifts when it appears. Where questions are answered (`asking`, a signed-in member), the composer's
 * tabs say what it does, so the heading is one question and nothing more (owner, 2026-12-14).
 */
export function FirstRunIntro({ asking = false }: { asking?: boolean }) {
  const greeting = useSyncExternalStore(
    subscribe,
    () => partOfDay(new Date().getHours()),
    () => null,
  );
  if (asking) return <h2 className="text-center text-3xl font-semibold text-balance">{ASKING_HEADING}</h2>;
  return (
    <div className="flex flex-col items-center gap-2 text-center">
      <h2 className="flex min-h-(--text-3xl--line-height) items-center justify-center gap-3 font-serif text-3xl font-medium tracking-tight">
        <SpectorMark size={32} className="size-8" />
        <span>{greeting ?? " "}</span>
      </h2>
      <p className="max-w-prose text-base text-balance text-muted">{NEW_SESSION_PROMPT}</p>
    </div>
  );
}
