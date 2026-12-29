"use client";

import { keysFor, shortcutList } from "@spector/core/docs";
import { clsx } from "clsx";
import { Search } from "lucide-react";
import { useState } from "react";
import { Dialog, FOCUS_RING, Kbd } from "../ui";
import { isShown, type DocUi } from "./commands";
import { usePlatform } from "./platform";

/*
 * Help > Keyboard shortcuts (⌘/ on a Mac, Ctrl+/ elsewhere): every command with keys, from the one
 * table, grouped as Google Docs groups them, with a search field that keeps those whose name holds
 * what's typed ("indent" finds both indents).
 */

export function ShortcutList({
  open,
  onOpenChange,
  onCloseAutoFocus,
  ui,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCloseAutoFocus: (event: Event) => void;
  /** What isn't this person's to use, or is off here, isn't listed. */
  ui: DocUi;
}) {
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Keyboard shortcuts"
      width={560}
      onCloseAutoFocus={onCloseAutoFocus}
    >
      {/* A new search each time it opens. */}
      {open ? <List ui={ui} /> : null}
    </Dialog>
  );
}

function List({ ui }: { ui: DocUi }) {
  const platform = usePlatform();
  const [query, setQuery] = useState("");
  const groups = shortcutList(query)
    .map((g) => ({ ...g, items: g.items.filter((item) => isShown(item.id, ui)) }))
    .filter((g) => g.items.length > 0);
  return (
    <div className="flex flex-col gap-3">
      <div className="relative">
        <Search
          aria-hidden
          className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-icon"
        />
        <input
          type="search"
          aria-label="Search shortcuts"
          placeholder="Search shortcuts"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          spellCheck={false}
          autoComplete="off"
          className="h-9 w-full rounded-md border border-line-strong bg-paper pr-3 pl-8 text-sm text-ink outline-none placeholder:text-faint focus:border-cta focus:shadow-[0_0_0_3px_var(--focus-halo)]"
        />
      </div>
      {/* It scrolls, so the keyboard can reach it to scroll it. */}
      <div
        tabIndex={0}
        className={clsx(
          "scroll-quiet -mx-1 max-h-[60vh] overflow-y-auto rounded-sm px-1",
          FOCUS_RING,
        )}
      >
        {groups.length === 0 ? (
          <p role="status" className="py-2 text-sm text-muted">
            No shortcut has that name.
          </p>
        ) : (
          <div className="grid gap-5">
            {groups.map(({ group, items }) => (
              <section key={group} aria-label={group}>
                <h3 className="text-xs font-medium text-muted">{group}</h3>
                <ul className="mt-1.5 divide-y divide-line">
                  {items.map((item) => (
                    <li
                      key={item.id}
                      data-shortcut={item.id}
                      className="flex items-center justify-between gap-4 py-1.5 text-sm text-ink"
                    >
                      <span>{item.label}</span>
                      <Kbd className="shrink-0">{keysFor(item.id, platform)}</Kbd>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
