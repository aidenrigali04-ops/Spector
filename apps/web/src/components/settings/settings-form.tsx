"use client";

import { LEGEND } from "@/components/firm/form-bits";
import { FOCUS_RING } from "@/components/ui-classic/scope";
import { Card, CardBody, CardDescription, CardHeader, CardTitle } from "@/components/ui-classic/card";
import { MODE_KEY } from "@/components/composer/composer";
import { MODE_USES } from "@/components/composer/mode-select";
import { PageBody, PageIntro } from "@/components/shell/page-body";
import { cn } from "@/lib/cn";
import { readTheme, setTheme, subscribeTheme, type ThemeChoice } from "@/lib/theme";
import { usePersistentState } from "@/lib/use-persistent-state";
import { DEFAULT_RUN_MODE, MODE_LABELS, RunMode } from "@spector/core";
import { Check } from "lucide-react";
import { useId, useRef, useSyncExternalStore, type KeyboardEvent, type ReactNode } from "react";

export interface Option<T extends string> {
  value: T;
  label: string;
  /** A few words under the name. */
  use?: string;
}

/**
 * One choice out of a few, as a radio group: a fieldset with a legend, one tab stop (the chosen option),
 * arrows that move and choose, wrapping at the ends. Each option is at least 44px tall; the chosen one is
 * told by a check and a blue border as well as its tint.
 */
export function RadioOptions<T extends string>({
  legend,
  options,
  value,
  onChange,
  showLegend = false,
}: {
  legend: string;
  options: readonly Option<T>[];
  value: T;
  onChange: (next: T) => void;
  /** Show the legend, for a group that shares its section with other fields. Default: read to screen readers only. */
  showLegend?: boolean;
}) {
  const id = useId();
  const refs = useRef<(HTMLButtonElement | null)[]>([]);

  function onKeyDown(event: KeyboardEvent, index: number) {
    const step = event.key === "ArrowDown" || event.key === "ArrowRight" ? 1 : event.key === "ArrowUp" || event.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const next = (index + step + options.length) % options.length;
    onChange(options[next]!.value);
    refs.current[next]?.focus();
  }

  return (
    <fieldset role="radiogroup" className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0">
      <legend className={showLegend ? LEGEND : "sr-only"}>{legend}</legend>
      {options.map((option, index) => {
        const selected = option.value === value;
        return (
          <button
            key={option.value}
            ref={(el) => {
              refs.current[index] = el;
            }}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-describedby={option.use ? `${id}-${option.value}` : undefined}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(option.value)}
            onKeyDown={(event) => onKeyDown(event, index)}
            className={cn(
              "flex min-h-11 w-full cursor-pointer items-center gap-3 rounded-control border px-3 py-2 text-left transition-colors",
              selected ? "border-primary bg-accent" : "border-border bg-card hover:bg-accent",
              FOCUS_RING,
            )}
          >
            <Check aria-hidden className={cn("size-4 shrink-0", selected ? "text-primary" : "invisible")} />
            <span className="flex min-w-0 flex-col">
              <span className={cn("text-body", selected && "font-medium")}>{option.label}</span>
              {option.use ? (
                <span id={`${id}-${option.value}`} className="text-small text-muted-foreground">
                  {option.use}
                </span>
              ) : null}
            </span>
          </button>
        );
      })}
    </fieldset>
  );
}

/** A settings section: a panel with its title (an h2 under the frame's h1) and what it is for. */
export function Section({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle as="h2">{title}</CardTitle>
        {description ? <CardDescription className="text-small">{description}</CardDescription> : null}
      </CardHeader>
      <CardBody>{children}</CardBody>
    </Card>
  );
}

const THEMES: readonly Option<ThemeChoice>[] = [
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
  { value: "system", label: "System", use: "Follows your device" },
];

function ThemeSection() {
  const choice = useSyncExternalStore(subscribeTheme, readTheme, () => "system" as const);
  return (
    <Section title="Theme">
      <RadioOptions
        legend="Theme"
        options={THEMES}
        value={choice}
        onChange={setTheme}
      />
    </Section>
  );
}

const MODES: readonly Option<RunMode>[] = RunMode.options.map((mode) => ({ value: mode, label: MODE_LABELS[mode], use: MODE_USES[mode] }));

function ModeSection() {
  const [stored, setStored] = usePersistentState(MODE_KEY, DEFAULT_RUN_MODE);
  const parsed = RunMode.safeParse(stored);
  return (
    <Section title="Mode for new checks" description="You can change it for any check in the bar.">
      <RadioOptions legend="Mode for new checks" options={MODES} value={parsed.success ? parsed.data : DEFAULT_RUN_MODE} onChange={setStored} />
    </Section>
  );
}

/**
 * The settings page's sections, top to bottom. A section is a component that keeps its own setting
 * (these save on change, in this browser); add one here and it joins the page.
 */
const SECTIONS: readonly { id: string; Section: () => ReactNode }[] = [
  { id: "theme", Section: ThemeSection },
  { id: "mode", Section: ModeSection },
];

/**
 * Settings: this browser's choices first (no account, no save button, they take effect as you make them),
 * then `children`: the account's sections, which save with their own button (C6).
 */
export function SettingsForm({ children }: { children?: ReactNode }) {
  return (
    <PageBody>
      <PageIntro description="Theme and mode are kept in this browser and take effect as you choose them." />
      {SECTIONS.map(({ id, Section }) => (
        <Section key={id} />
      ))}
      {children}
    </PageBody>
  );
}
