"use client";

import { clsx } from "clsx";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useRef } from "react";
import { ProductLogo } from "../brand/logos";
import { useCurrentInView, useOverflowEdges } from "./use-strip";

/*
 * The switcher at the top of every Clients page: Clients, People, My tasks, Waiting on and Forms. It sits in the top
 * bar, where a record shows the way back to its list. On a phone it scrolls sideways, open at the page you're on.
 */

export type CrmSection = "clients" | "people" | "tasks" | "waiting" | "forms";

const SECTIONS: { key: CrmSection; label: string; href: string }[] = [
  { key: "clients", label: "Clients", href: "/clients" },
  { key: "people", label: "People", href: "/clients/people" },
  { key: "tasks", label: "My tasks", href: "/clients/tasks" },
  { key: "waiting", label: "Waiting on", href: "/clients/waiting" },
  { key: "forms", label: "Forms", href: "/clients/forms" },
];

/** Which Clients page an address is, or null for any other (a record has its own trail). */
export function crmSection(pathname: string | null): CrmSection | null {
  if (pathname === "/clients/forms/new") return "forms";
  return SECTIONS.find((s) => s.href === pathname)?.key ?? null;
}

export function CrmNav({ current }: { current: CrmSection }) {
  const strip = useRef<HTMLElement>(null);
  useOverflowEdges(strip);
  useCurrentInView(strip, current);
  return (
    <nav ref={strip} aria-label="Clients" className="edge-fade flex min-w-0 items-center gap-0.5 overflow-x-auto [scrollbar-width:none]">
      <ProductLogo product="clients" size={16} className="mr-1 ml-1.5 shrink-0" />
      {SECTIONS.map((s) => {
        const here = s.key === current;
        return (
          <Link
            key={s.key}
            href={s.href}
            aria-current={here ? "page" : undefined}
            className={clsx(
              "flex h-7 shrink-0 items-center rounded-sm px-2 text-sm whitespace-nowrap -outline-offset-2 transition-colors duration-[var(--dur-fast)]",
              here ? "bg-surface font-medium text-ink" : "text-ink-2 hover:bg-surface hover:text-ink",
            )}
          >
            {s.label}
          </Link>
        );
      })}
    </nav>
  );
}

/** The switcher, on the Clients pages only. It reads the address, so it sits in its own boundary. */
export function CrmNavHere() {
  const section = crmSection(usePathname());
  return section ? <CrmNav current={section} /> : null;
}
