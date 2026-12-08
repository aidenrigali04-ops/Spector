"use client";

import { clsx } from "clsx";
import Link from "next/link";
import { opensElsewhere } from "./record-index";

export interface TabLink {
  key: string;
  label: string;
  href: string;
  /** A count worth a glance, like how many clients need attention. */
  count?: number;
}

/**
 * A row of fixed tabs, each an address: it opens in a new tab and Back returns to the last one.
 * The current one is underlined in blue. An index's own tabs are ViewTabs, which people arrange.
 */
export function TabLinks({
  label,
  tabs,
  current,
  onSelect,
}: {
  label: string;
  tabs: TabLink[];
  current: string;
  onSelect?: (key: string) => void;
}) {
  return (
    <nav aria-label={label} className="shrink-0 border-b border-line px-4 md:px-6">
      <ul className="scroll-quiet -mb-px flex items-center gap-5 overflow-x-auto">
        {tabs.map((t) => {
          const selected = t.key === current;
          return (
            <li key={t.key} className="shrink-0">
              <Link
                href={t.href}
                prefetch={false}
                scroll={false}
                aria-current={selected ? "page" : undefined}
                onClick={(e) => {
                  if (!onSelect || opensElsewhere(e)) return;
                  e.preventDefault();
                  onSelect(t.key);
                }}
                className={clsx(
                  "inline-flex h-10 items-center gap-1.5 rounded-t-xs border-b-2 text-sm font-medium transition-colors duration-[var(--dur-fast)]",
                  selected ? "border-cta text-ink" : "border-transparent text-muted hover:text-ink",
                )}
              >
                {t.label}{" "}
                {t.count ? (
                  <span className={clsx("rounded-sm px-1 text-xs tabular-nums", selected ? "bg-cta-soft text-cta-ink" : "bg-surface text-muted")}>
                    {t.count}
                  </span>
                ) : null}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
