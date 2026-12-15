"use client";

import { clsx } from "clsx";
import { Tabs as RadixTabs } from "radix-ui";

/**
 * Tabs switch between views of one record (Overview, Matters, Activity). The current tab is
 * underlined in blue; counts sit beside the label in muted figures.
 */
export function Tabs<T extends string>({
  value,
  onValueChange,
  tabs,
  children,
  className,
  onPress,
  "aria-label": ariaLabel,
}: {
  value: T;
  onValueChange: (value: T) => void;
  /** A disabled tab stays in place, dimmed, until what it needs is there. */
  tabs: Array<{ value: T; label: React.ReactNode; count?: number; disabled?: boolean }>;
  children?: React.ReactNode;
  className?: string;
  /** Any tab pressed, the current one too: for a panel that can be put away. */
  onPress?: () => void;
  "aria-label"?: string;
}) {
  return (
    <RadixTabs.Root value={value} onValueChange={(v) => onValueChange(v as T)} className={className}>
      <RadixTabs.List aria-label={ariaLabel} className="flex items-center gap-5 border-b border-line">
        {tabs.map((t) => (
          <RadixTabs.Trigger
            key={t.value}
            value={t.value}
            disabled={t.disabled}
            onClick={onPress}
            className={clsx(
              "relative -mb-px inline-flex h-9 items-center gap-1.5 border-b-2 border-transparent text-sm font-medium text-muted transition-colors duration-[var(--dur-fast)] outline-offset-0 hover:text-ink disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:text-muted",
              "data-[state=active]:border-cta data-[state=active]:text-ink",
            )}
          >
            {t.label}
            {t.count !== undefined ? <span className="text-xs text-muted tabular-nums">{t.count}</span> : null}
          </RadixTabs.Trigger>
        ))}
      </RadixTabs.List>
      {children}
    </RadixTabs.Root>
  );
}

export const TabPanel = ({ value, className, children }: { value: string; className?: string; children: React.ReactNode }) => (
  <RadixTabs.Content value={value} className={clsx("outline-none", className)}>
    {children}
  </RadixTabs.Content>
);
