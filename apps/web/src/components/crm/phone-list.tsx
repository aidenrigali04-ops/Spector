"use client";

import { INDIVIDUAL_STATUS_NAMES, type ClientStatus } from "@spector/core";
import { useLayoutEffect, useRef, type RefObject } from "react";
import { STATUS_LABELS } from "./cells";

/*
 * The phone list (M1 Slice 7, Task 46), as HubSpot's mobile list: under 640 pixels the index shows each row's name
 * and, under it, two facts that say who it is. The rest of the row's columns wait for a wider screen. The view tabs
 * and the quick filters scroll sideways in one row each, fading at an edge with more past it.
 */

const facts = (...parts: (string | null | undefined)[]) => parts.filter((p): p is string => Boolean(p)).join(" · ");

/** A client: where they stand, and their attorney. */
export const clientFacts = (row: { status: ClientStatus; responsibleName: string | null }) => facts(STATUS_LABELS[row.status], row.responsibleName ?? "Unassigned");

/** A person: their title and client, or how to reach them. An individual client: where they stand, and how to reach them. */
export function personFacts(row: { record: "person" | "client"; status: ClientStatus | null; title: string | null; clientName: string | null; email: string | null; phone: string | null }) {
  const reach = row.email ?? row.phone;
  if (row.record === "client") return facts(row.status ? INDIVIDUAL_STATUS_NAMES[row.status] : null, reach);
  return facts(row.title, row.clientName) || (reach ?? "");
}

/** A matter: its number, and its client. */
export const matterFacts = (row: { number: string; clientName: string | null }) => facts(row.number, row.clientName);

/** The facts under a name, shown only on a phone, where the columns that hold them are hidden. */
export function PhoneFacts({ children }: { children: string }) {
  if (!children) return null;
  return (
    <span data-phone-facts className="hidden truncate text-xs font-normal text-muted max-sm:block">
      {children}
    </span>
  );
}

/**
 * Marks a sideways scroller's edges with more past them (`data-more-start`, `data-more-end`), so `edge-fade` fades
 * just those. Rechecked as it scrolls and as it or its contents change size.
 */
export function useOverflowEdges(ref: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const box = ref.current;
    if (!box) return;
    const mark = () => {
      const more = box.scrollWidth - box.clientWidth;
      box.toggleAttribute("data-more-start", more > 1 && box.scrollLeft > 1);
      box.toggleAttribute("data-more-end", more > 1 && box.scrollLeft < more - 1);
    };
    mark();
    box.addEventListener("scroll", mark, { passive: true });
    const resized = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(mark);
    resized?.observe(box);
    for (const child of box.children) resized?.observe(child);
    return () => {
      box.removeEventListener("scroll", mark);
      resized?.disconnect();
    };
  });
}

/**
 * The quick filters beside the search. On a wider screen they flow on after it; on a phone they're one row under
 * it that scrolls sideways, edge to edge.
 */
export function FilterChips({ children }: { children: React.ReactNode }) {
  const row = useRef<HTMLDivElement>(null);
  useOverflowEdges(row);
  return (
    <div
      ref={row}
      className="contents max-sm:-mx-4 max-sm:flex max-sm:w-[calc(100%+2rem)] max-sm:items-center max-sm:gap-2 max-sm:overflow-x-auto max-sm:px-4 max-sm:edge-fade max-sm:[scrollbar-width:none] max-sm:[&>*]:shrink-0"
    >
      {children}
    </div>
  );
}
