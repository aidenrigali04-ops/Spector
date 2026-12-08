"use client";

import Image from "next/image";
import { useSyncExternalStore } from "react";
import { NEW_SESSION_PROMPT } from "./chat-column";

export function partOfDay(hour: number): string {
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

const subscribe = () => () => {};

/**
 * The first-run screen's heading: the hexagon mark beside a greeting by the person's local time, in the
 * display serif, and the one line under it. The server can't know the person's clock, so the greeting
 * renders after hydration (useSyncExternalStore's server snapshot is empty); its line box is reserved
 * so nothing shifts when it appears.
 */
export function FirstRunIntro() {
  const greeting = useSyncExternalStore(
    subscribe,
    () => partOfDay(new Date().getHours()),
    () => null,
  );
  return (
    <div className="flex flex-col items-center gap-2 text-center">
      <h2 className="flex min-h-(--text-3xl--line-height) items-center justify-center gap-3 font-serif text-3xl font-medium tracking-tight">
        <Image
          src="/brand/spector-logo.png"
          alt=""
          width={32}
          height={32}
          priority
          className="size-8 shrink-0"
        />
        <span>{greeting ?? " "}</span>
      </h2>
      <p className="max-w-prose text-base text-balance text-muted">{NEW_SESSION_PROMPT}</p>
    </div>
  );
}
