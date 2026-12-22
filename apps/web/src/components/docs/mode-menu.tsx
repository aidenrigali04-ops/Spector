"use client";

import { keysFor } from "@spector/core/docs";
import { clsx } from "clsx";
import { ChevronDown, Eye, PenLine, Pencil } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { useState } from "react";
import { floating, FOCUS_RING, Tip } from "../ui";
import type { DocMode } from "./commands";
import { usePlatform } from "./platform";
import { MenuChoice } from "./toolbar-controls";

/*
 * The mode switch, as Google Docs has it at the end of its toolbar: Editing, Suggesting or Viewing, the current one
 * named with its icon. Here it ends the menu bar's row, where it takes nothing from the toolbar's room (the toolbar
 * moves its last controls into More when it runs out). Green while suggesting, as Google Docs shows it. Choosing
 * one gives the keyboard back to the text.
 */

const MODES: readonly { mode: DocMode; label: string; icon: React.ReactNode }[] = [
  { mode: "editing", label: "Editing", icon: <Pencil aria-hidden className="size-4" /> },
  { mode: "suggesting", label: "Suggesting", icon: <PenLine aria-hidden className="size-4" /> },
  { mode: "viewing", label: "Viewing", icon: <Eye aria-hidden className="size-4" /> },
];

export function ModeMenu({
  mode,
  onMode,
  onReturn,
  viewOnly = false,
}: {
  mode: DocMode;
  onMode: (mode: DocMode) => void;
  onReturn: () => void;
  /** Shared as a viewer or commenter: Viewing is the only mode on offer. */
  viewOnly?: boolean;
}) {
  const platform = usePlatform();
  const [picked, setPicked] = useState(false);
  const current = MODES.find((m) => m.mode === mode) ?? MODES[0]!;
  return (
    <DropdownMenu.Root modal={false}>
      <Tip label="Mode">
        <DropdownMenu.Trigger asChild>
          <button
            type="button"
            aria-label={`Mode: ${current.label}`}
            className={clsx(
              "flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2 text-sm text-ink transition-colors duration-[var(--dur-fast)]",
              "hover:bg-surface data-[state=open]:bg-surface-strong",
              mode === "suggesting" && "bg-[#e6f4ea] text-[#137333] hover:bg-[#d7eedd]",
              FOCUS_RING,
            )}
          >
            {current.icon}
            <span className="hidden sm:inline">{current.label}</span>
            <ChevronDown aria-hidden className="size-3.5 text-icon" />
          </button>
        </DropdownMenu.Trigger>
      </Tip>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={4}
          collisionPadding={8}
          className={floating}
          onCloseAutoFocus={(event) => {
            if (!picked) return;
            setPicked(false);
            event.preventDefault();
            onReturn();
          }}
        >
          <DropdownMenu.RadioGroup
            value={mode}
            onValueChange={(value) => {
              setPicked(true);
              onMode(value as DocMode);
            }}
          >
            {MODES.map((m) => (
              <MenuChoice
                key={m.mode}
                value={m.mode}
                label={m.label}
                keys={keysFor(`mode.${m.mode}`, platform)}
                disabled={viewOnly && m.mode !== "viewing"}
              >
                <span className="mr-2 inline-flex text-icon">{m.icon}</span>
              </MenuChoice>
            ))}
          </DropdownMenu.RadioGroup>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
