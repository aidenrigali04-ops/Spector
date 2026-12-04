"use client";

import { useSyncExternalStore } from "react";

function partOfDay(hour: number): string {
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

const subscribe = () => () => {};

/** Time-of-day greeting computed on the client (the user's clock, not the server's). */
export function Greeting({ name }: { name?: string }) {
  const greeting = useSyncExternalStore(
    subscribe,
    () => partOfDay(new Date().getHours()),
    () => "Welcome",
  );
  return (
    <h1 className="text-center font-serif text-[32px] leading-10 font-medium tracking-tight">
      {greeting}
      {name ? `, ${name}` : ""}
    </h1>
  );
}
