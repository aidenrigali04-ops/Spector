"use client";

import { Fragment, useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { Dialog, Kbd } from "@/components/ui";
import { keyName, shortcutGroupsFor } from "./shortcuts";

/** Calls `open` when ? is pressed anywhere but a field, a dialog or a menu. */
export function useShortcutsKey(open: () => void) {
  const latest = useRef(open);
  useEffect(() => {
    latest.current = open;
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "?" || e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return;
      const target = e.target as HTMLElement | null;
      if (target?.isContentEditable || target?.closest("input, textarea, select, [contenteditable]:not([contenteditable='false']), [role='dialog'], [role='alertdialog'], [role='menu'], [role='listbox']")) return;
      e.preventDefault();
      latest.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}

const isMac = () => typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);

/** Keyboard shortcuts: what the keys do, the page's own first. Open only in the browser, so it reads this computer. */
export function ShortcutsDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const pathname = usePathname() ?? "/";
  const mac = open && isMac();
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Keyboard shortcuts" width={560}>
      <div className="grid gap-5">
        {shortcutGroupsFor(pathname).map((group) => (
          <section key={group.title} data-shortcut-group={group.title} aria-label={group.title}>
            <h3 className="text-xs font-medium text-muted">{group.title}</h3>
            <ul className="mt-1.5 divide-y divide-line">
              {group.items.map((item) => (
                <li key={item.does} data-shortcut className="flex items-center justify-between gap-4 py-1.5 text-sm text-ink">
                  <span>{item.does}</span>
                  <span data-keys className="flex shrink-0 items-center gap-1 text-xs text-muted">
                    {(!mac && item.other ? item.other : item.keys).map((combo, i) => (
                      <Fragment key={combo.join("+")}>
                        {i > 0 ? <span className="px-0.5">or</span> : null}
                        {combo.map((key) => (
                          <Kbd key={key}>{keyName(key, mac)}</Kbd>
                        ))}
                      </Fragment>
                    ))}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </Dialog>
  );
}
