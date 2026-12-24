"use client";

import {
  FOCUS_RING,
  Menu,
  MenuContent,
  MenuRadioGroup,
  MenuRadioItem,
  MenuTrigger,
} from "@/components/ui";
import { cn } from "@/lib/cn";
import type { ComposerTab, TabOptions } from "@/lib/composer-tabs";
import { RESEARCH_JURISDICTIONS, STRATEGY_SIDE_LABELS, STRATEGY_STAGE_LABELS, StrategySide, StrategyStage } from "@spector/core";
import { ChevronDown } from "lucide-react";

/** The value that stands for "not chosen" in a menu, which can't hold null. */
const NONE = "";

/**
 * Research's and Strategy's options, each a small pill that opens its list: what isn't chosen shows its name alone
 * and is left to Spector. Typing a letter in an open list jumps to it.
 */
export function TabOptionPills({
  tab,
  options,
  onChange,
}: {
  tab: ComposerTab;
  options: TabOptions;
  onChange: (o: Partial<TabOptions>) => void;
}) {
  if (tab === "research") {
    return (
      <OptionPill
        name="Jurisdiction"
        value={options.jurisdiction}
        none="From the matter or your settings"
        choices={RESEARCH_JURISDICTIONS.map((j) => ({ value: j, label: j }))}
        onChange={(jurisdiction) => onChange({ jurisdiction })}
      />
    );
  }
  if (tab === "strategy") {
    return (
      <>
        <OptionPill
          name="Side"
          value={options.side}
          none="Not chosen"
          choices={StrategySide.options.map((s) => ({ value: s, label: STRATEGY_SIDE_LABELS[s] }))}
          onChange={(v) => onChange({ side: v === null ? null : StrategySide.parse(v) })}
        />
        <OptionPill
          name="Stage"
          value={options.stage}
          none="Not chosen"
          choices={StrategyStage.options.map((s) => ({ value: s, label: STRATEGY_STAGE_LABELS[s] }))}
          onChange={(v) => onChange({ stage: v === null ? null : StrategyStage.parse(v) })}
        />
      </>
    );
  }
  return null;
}

function OptionPill({
  name,
  value,
  none,
  choices,
  onChange,
}: {
  name: string;
  value: string | null;
  none: string;
  choices: { value: string; label: string }[];
  onChange: (value: string | null) => void;
}) {
  const chosen = choices.find((c) => c.value === value)?.label;
  return (
    <Menu>
      <MenuTrigger
        aria-label={chosen ? `${name}: ${chosen}` : name}
        className={cn(
          "tap-target inline-flex h-7 max-w-full cursor-pointer items-center gap-1 rounded-full border pr-2 pl-3 text-xs transition-colors",
          chosen
            ? "border-cta-line bg-cta-soft text-cta-ink"
            : "border-line-strong bg-card text-muted hover:bg-surface hover:text-ink data-[state=open]:bg-surface data-[state=open]:text-ink",
          FOCUS_RING,
        )}
      >
        {name}
        {chosen ? <span className="truncate font-semibold">{chosen}</span> : null}
        <ChevronDown aria-hidden className="size-3 shrink-0" />
      </MenuTrigger>
      <MenuContent side="bottom" align="start" collisionPadding={16} className="max-h-72 w-64 max-w-[calc(100vw-2rem)]">
        <MenuRadioGroup aria-label={name} value={value ?? NONE} onValueChange={(v) => onChange(v === NONE ? null : v)}>
          <MenuRadioItem value={NONE}>{none}</MenuRadioItem>
          {choices.map((c) => (
            <MenuRadioItem key={c.value} value={c.value}>
              {c.label}
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
      </MenuContent>
    </Menu>
  );
}
