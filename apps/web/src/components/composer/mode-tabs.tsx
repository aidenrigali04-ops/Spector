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
import { COMPOSER_TABS, type ComposerTab, type TabOptions } from "@/lib/composer-tabs";
import { RESEARCH_JURISDICTIONS, STRATEGY_SIDE_LABELS, STRATEGY_STAGE_LABELS, StrategySide, StrategyStage } from "@spector/core";
import { ChevronDown } from "lucide-react";
import { useRef, type KeyboardEvent } from "react";

export const tabId = (base: string, tab: ComposerTab) => `${base}-tab-${tab}`;

/**
 * The composer's tabs, sitting on top of the box like a folder's: the one in front is joined to it. One tab stop;
 * the arrows, Home and End move and choose, as tabs do. Picking with the pointer puts the caret back in the input.
 */
export function ModeTabs({
  base,
  value,
  onChange,
  onPointerPick,
}: {
  /** The ids' start; the box is `<base>-panel`. */
  base: string;
  value: ComposerTab;
  onChange: (tab: ComposerTab) => void;
  onPointerPick: () => void;
}) {
  const list = useRef<HTMLDivElement>(null);
  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    const at = COMPOSER_TABS.findIndex((t) => t.id === value);
    const last = COMPOSER_TABS.length - 1;
    const to =
      e.key === "ArrowRight" ? (at === last ? 0 : at + 1)
      : e.key === "ArrowLeft" ? (at === 0 ? last : at - 1)
      : e.key === "Home" ? 0
      : e.key === "End" ? last
      : null;
    if (to === null) return;
    e.preventDefault();
    const tab = COMPOSER_TABS[to]!.id;
    onChange(tab);
    list.current?.querySelector<HTMLElement>(`#${CSS.escape(tabId(base, tab))}`)?.focus();
  }
  return (
    <div ref={list} role="tablist" aria-label="What Spector does" onKeyDown={onKeyDown} className="flex min-w-0 items-end">
      {COMPOSER_TABS.map((t) => {
        const on = t.id === value;
        return (
          <button
            key={t.id}
            type="button"
            role="tab"
            id={tabId(base, t.id)}
            aria-selected={on}
            aria-controls={`${base}-panel`}
            tabIndex={on ? 0 : -1}
            onClick={(e) => {
              onChange(t.id);
              // A click, not Enter or Space on the tab (whose click has no pointer behind it).
              if (e.detail > 0) onPointerPick();
            }}
            className={cn(
              // One pixel over the box, so the tab in front covers the box's edge and the two read as one shape.
              "relative z-1 -mb-px h-10 cursor-pointer rounded-t-xl border border-b-0 px-3 text-sm whitespace-nowrap transition-colors duration-[var(--dur-fast)] max-[379px]:px-1.5 sm:px-4 sm:text-base",
              FOCUS_RING,
              on
                ? cn(
                    "border-line-strong bg-card font-semibold text-ink group-has-[form:focus-within]/composer:border-ring",
                    // The box's halo goes on around the tab, and stops where the box's own begins.
                    "before:pointer-events-none before:absolute before:-inset-px before:rounded-t-xl before:[clip-path:inset(-4px_-4px_5px_-4px)] group-has-[form:focus-within]/composer:before:shadow-[0_0_0_4px_var(--focus-halo)]",
                  )
                : "border-transparent font-medium text-muted hover:text-ink",
            )}
          >
            {t.label}
          </button>
        );
      })}
    </div>
  );
}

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
