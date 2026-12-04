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
    <h1 className="text-center text-3xl font-medium tracking-tight md:text-4xl">
      {greeting}
      {name ? `, ${name}` : ""}
    </h1>
  );
}
