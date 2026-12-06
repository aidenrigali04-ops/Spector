"use client";

import { cn } from "@/lib/cn";
import { MODE_HINTS, MODE_LABELS, RunMode } from "@spector/core";
import { ChevronDown } from "lucide-react";
import { Menu, MenuContent, MenuRadioGroup, MenuRichRadioItem, MenuTrigger } from "@/components/ui/menu";
import { FOCUS_RING } from "@/components/ui/scope";

const MODES = RunMode.options;

/** The quiet chip inside the composer bar: transparent until hovered or open, then a soft tint. */
export const BAR_CHIP = cn(
  "tap-target inline-flex h-9 shrink-0 cursor-pointer items-center gap-1 rounded-full px-3 text-small font-medium text-muted-foreground",
  "transition-colors hover:bg-accent hover:text-foreground data-[state=open]:bg-accent data-[state=open]:text-foreground",
  FOCUS_RING,
);

/**
 * "Mode": a quiet chip ("Quick ▾") that opens a menu upward with one row per mode, its one-line hint
 * and a check on the selected one. A Radix menu with a radio group: Enter, Space or ↓ opens it, arrows
 * move, Enter picks, Escape closes and returns focus to the chip. It names depth, never a model.
 */
export function ModeSelect({ value, onChange }: { value: RunMode; onChange: (mode: RunMode) => void }) {
  return (
    <Menu>
      <MenuTrigger className={BAR_CHIP} aria-label={`Mode: ${MODE_LABELS[value]}`}>
        {MODE_LABELS[value]}
        <ChevronDown aria-hidden className="size-3.5" />
      </MenuTrigger>
      <MenuContent side="top" align="start" sideOffset={8} collisionPadding={16} className="w-[300px] max-w-[calc(100vw-2rem)]">
        <MenuRadioGroup aria-label="Mode" value={value} onValueChange={(v) => onChange(RunMode.parse(v))}>
          {MODES.map((mode) => (
            <MenuRichRadioItem key={mode} value={mode} title={MODE_LABELS[mode]} description={MODE_HINTS[mode]} />
          ))}
        </MenuRadioGroup>
      </MenuContent>
    </Menu>
  );
}
