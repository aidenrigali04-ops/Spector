"use client";

import { cn } from "@/lib/cn";
import { DEFAULT_RUN_MODE, MODE_LABELS, RunMode } from "@spector/core";
import { ChevronDown, Hexagon, Pin } from "lucide-react";
import {
  Menu,
  MenuContent,
  MenuLabel,
  MenuRadioGroup,
  MenuRichRadioItem,
  MenuSeparator,
  MenuTrigger,
  Meter,
  FOCUS_RING,
  MenuItem,
} from "@/components/ui";

const MODES = RunMode.options;

/**
 * Speed and depth per mode, out of 4, for the meters in the Mode menu. They are relative (Quick is
 * faster, Thorough goes deeper), not measured: no benchmark stands behind the numbers.
 */
export const MODE_METERS: Readonly<Record<RunMode, { speed: number; depth: number }>> = {
  quick: { speed: 4, depth: 2 },
  thorough: { speed: 2, depth: 4 },
};

/** What each mode is for, in two or three words, like the old picker's taglines (owner, 2026-12-06: no long explanations). */
export const MODE_USES: Readonly<Record<RunMode, string>> = {
  quick: "Fast checks",
  thorough: "Deepest review",
};

/**
 * Spector's own models, named by the owner (2026-12-14) and not released: shown so they can be seen coming, never
 * picked, and no answer claims to come from one. Until then Spector picks for every question ("Auto").
 */
export const COMING_MODELS: readonly { name: string; use: string }[] = [
  { name: "Mike", use: "Everyday questions" },
  { name: "Harvery", use: "Documents and citations" },
  { name: "Sparta", use: "Research and strategy" },
];

/** The quiet chip inside the composer bar: transparent until hovered or open, then a soft tint. */
export const BAR_CHIP = cn(
  "tap-target inline-flex h-9 shrink-0 cursor-pointer items-center gap-1 rounded-full px-3 text-sm font-medium text-muted",
  "transition-colors hover:bg-surface hover:text-ink data-[state=open]:bg-surface data-[state=open]:text-ink",
  FOCUS_RING,
);

/**
 * "Mode": a quiet chip ("Quick ▾") that opens a menu downward (it flips up only when there is no room
 * below): one row per mode with a check on the selected one, its short use and Speed and Depth meters. A Radix
 * menu with a radio group: Enter, Space or ↓ opens it, arrows move, Enter picks, Escape closes and returns
 * focus to the chip. With `models` (a signed-in member's composer), the chip reads "Auto" until the person sets
 * something by hand, then says what: the depth, when it isn't the `usual` one, or (`pinned`) what the box does, which
 * the menu's first row gives back to Auto. That menu ends with Spector's own models, each coming soon (`coming`: left
 * out of the sample firm's, which is a public page).
 */
export function ModeSelect({
  value,
  onChange,
  models = false,
  coming = models,
  usual = DEFAULT_RUN_MODE,
  pinned = null,
  onAuto,
  className,
}: {
  value: RunMode;
  onChange: (mode: RunMode) => void;
  models?: boolean;
  coming?: boolean;
  usual?: RunMode;
  pinned?: string | null;
  onAuto?: () => void;
  className?: string;
}) {
  const says = !models ? null : (pinned ?? (value === usual ? "Auto" : null));
  return (
    <Menu>
      <MenuTrigger className={cn(BAR_CHIP, className)} aria-label={`Mode: ${says ? `${says}, ` : ""}${MODE_LABELS[value]}`} title={pinned ? `Set to ${pinned}, until you change it` : undefined}>
        {models ? (
          <>
            {pinned ? <Pin aria-hidden className="size-3.5 fill-logo-base stroke-logo-base" /> : <Hexagon aria-hidden className="size-3.5 fill-logo-base stroke-logo-base" />}
            {/* Where the row is narrow (a phone, or beside an open panel) the slider needs the room: the mark alone, its name still said. */}
            <span className="@max-[44rem]:hidden">{says ?? MODE_LABELS[value]}</span>
          </>
        ) : (
          MODE_LABELS[value]
        )}
        <ChevronDown aria-hidden className="size-3.5" />
      </MenuTrigger>
      <MenuContent
        side="bottom"
        align={models ? "end" : "start"}
        sideOffset={8}
        collisionPadding={16}
        className="w-[280px] max-w-[calc(100vw-2rem)]"
      >
        {pinned && onAuto ? (
          <>
            <MenuItem onSelect={onAuto} className="flex-col items-start gap-0">
              <span className="text-sm font-medium text-ink">Back to Auto</span>
              <span className="text-xs text-muted">Let your words decide what Spector does</span>
            </MenuItem>
            <MenuSeparator />
          </>
        ) : null}
        <MenuRadioGroup
          aria-label="Mode"
          value={value}
          onValueChange={(v) => onChange(RunMode.parse(v))}
        >
          {MODES.map((mode) => (
            <MenuRichRadioItem
              key={mode}
              value={mode}
              title={MODE_LABELS[mode]}
              description={MODE_USES[mode]}
              extra={
                <span className="mt-1 flex gap-3">
                  <Meter label="Speed" value={MODE_METERS[mode].speed} />
                  <Meter label="Depth" value={MODE_METERS[mode].depth} />
                </span>
              }
            />
          ))}
        </MenuRadioGroup>
        {coming ? (
          <>
            <MenuSeparator />
            <MenuLabel>Spector models, coming soon</MenuLabel>
            <ul className="pb-1">
              {COMING_MODELS.map((m) => (
                <li key={m.name} className="flex items-center gap-3 px-3 py-1.5 text-sm">
                  <Hexagon aria-hidden className="size-4 shrink-0 fill-logo-light stroke-logo-light" />
                  <span className="font-medium text-ink-2">{m.name}</span>
                  <span className="text-xs text-muted">{m.use}</span>
                </li>
              ))}
            </ul>
          </>
        ) : null}
      </MenuContent>
    </Menu>
  );
}
