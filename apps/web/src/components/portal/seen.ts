"use client";

import { useEffect, useRef } from "react";
import { seen } from "@/app/(paper)/(portal)/portal/[address]/actions";
import { useFreshOnReturn } from "./portal-account";

/** How long an update is on screen before the firm is told it reached them, and how much of it (a long one never fits). */
const READ_MS = 800;
const READ_PART = 0.2;

/**
 * Tells the firm what reached them: each update once it has been on screen a moment, and that they looked, once. An
 * earlier update counts when it's opened.
 */
export function useSeen(address: string, updates: readonly { id: string; seen: boolean }[]) {
  const page = useRef<HTMLDivElement>(null);
  /** Told already: they stay "New" here until the page is read again. */
  const told = useRef(new Set<string>());
  const looked = useRef(false);
  useEffect(() => {
    const root = page.current;
    if (!root) return;
    const unseen = new Set(updates.filter((u) => !u.seen).map((u) => u.id));
    const onScreen = new Set<string>();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tell = () => {
      const ids = [...onScreen].filter((id) => unseen.has(id) && !told.current.has(id));
      if (looked.current && !ids.length) return;
      looked.current = true;
      for (const id of ids) told.current.add(id);
      // Couldn't be told: it's tried again when they come back to it.
      seen(address, ids).catch(() => ids.forEach((id) => told.current.delete(id)));
    };
    const observer = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          const id = (e.target as HTMLElement).dataset.update;
          if (id && e.isIntersecting) onScreen.add(id);
          else if (id) onScreen.delete(id);
        }
        clearTimeout(timer);
        timer = setTimeout(tell, READ_MS);
      },
      { threshold: READ_PART },
    );
    observer.observe(root.querySelector("h1")!);
    root.querySelectorAll("[data-update]").forEach((el) => observer.observe(el));
    return () => {
      observer.disconnect();
      clearTimeout(timer);
    };
  }, [address, updates]);
  useFreshOnReturn();
  return page;
}
