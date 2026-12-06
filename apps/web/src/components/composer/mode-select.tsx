"use client";

import { cn } from "@/lib/cn";
import { MODE_HINTS, MODE_LABELS, RunMode } from "@spector/core";
import { ChevronDown, ShieldCheck } from "lucide-react";
import { Menu, MenuContent, MenuRadioGroup, MenuRichRadioItem, MenuSeparator, MenuTrigger } from "@/components/ui/menu";
import { FOCUS_RING } from "@/components/ui/scope";

const MODES = RunMode.options;

/**
 * Speed and depth per mode, out of 4, for the meters in the Mode menu. They are relative (Quick is
 * faster, Thorough goes deeper), not measured: no benchmark stands behind the numbers.
 */
export const MODE_METERS: Readonly<Record<RunMode, { speed: number; depth: number }>> = {
  quick: { speed: 4, depth: 2 },
  thorough: { speed: 2, depth: 4 },
};

export const MODE_FOOTER = "Every mode runs the same citation checks. Modes differ in speed and depth, never in safety.";

/** The quiet chip inside the composer bar: transparent until hovered or open, then a soft tint. */
export const BAR_CHIP = cn(
  "tap-target inline-flex h-9 shrink-0 cursor-pointer items-center gap-1 rounded-full px-3 text-small font-medium text-muted-foreground",
  "transition-colors hover:bg-accent hover:text-foreground data-[state=open]:bg-accent data-[state=open]:text-foreground",
  FOCUS_RING,
);

/** "Speed" and four pips. The pips are decorative; screen readers hear "Speed 4 of 4". */
function Meter({ label, value }: { label: string; value: number }) {
  return (
    <span className="inline-flex items-center gap-1 text-caption text-muted-foreground">
      {label}
      <span aria-hidden className="flex gap-1">
        {[1, 2, 3, 4].map((n) => (
          // Pip geometry (6 × 10px), not spacing.
          <span key={n} className={cn("h-1.5 w-2.5 rounded-full", n <= value ? "bg-primary" : "bg-border")} />
        ))}
      </span>
      <span className="sr-only">{value} of 4</span>
    </span>
  );
}

/**
 * "Mode": a quiet chip ("Quick ▾") that opens a menu upward in the old model picker's form: one row per
 * mode with a check on the selected one, its hint and Speed and Depth meters, then a footer line. A Radix
 * menu with a radio group: Enter, Space or ↓ opens it, arrows move, Enter picks, Escape closes and returns
 * focus to the chip. It names depth, never a model; nothing is locked or gated.
 */
export function ModeSelect({ value, onChange }: { value: RunMode; onChange: (mode: RunMode) => void }) {
  return (
    <Menu>
      <MenuTrigger className={BAR_CHIP} aria-label={`Mode: ${MODE_LABELS[value]}`}>
        {MODE_LABELS[value]}
        <ChevronDown aria-hidden className="size-3.5" />
      </MenuTrigger>
      {/* 340px like the old picker; never wider than the screen less 16px a side. */}
      <MenuContent side="top" align="start" sideOffset={8} collisionPadding={16} className="w-[340px] max-w-[calc(100vw-2rem)]">
        <MenuRadioGroup aria-label="Mode" value={value} onValueChange={(v) => onChange(RunMode.parse(v))}>
          {MODES.map((mode) => (
            <MenuRichRadioItem
              key={mode}
              value={mode}
              title={MODE_LABELS[mode]}
              description={MODE_HINTS[mode]}
              extra={
                <span className="mt-1 flex gap-3">
                  <Meter label="Speed" value={MODE_METERS[mode].speed} />
                  <Meter label="Depth" value={MODE_METERS[mode].depth} />
                </span>
              }
            />
          ))}
        </MenuRadioGroup>
        <MenuSeparator />
        <p className="flex gap-2 px-3 py-2 text-caption text-muted-foreground">
          <ShieldCheck aria-hidden className="size-4 shrink-0 text-primary" />
          {MODE_FOOTER}
        </p>
      </MenuContent>
    </Menu>
  );
}
