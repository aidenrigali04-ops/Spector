"use client";

import {
  JURISDICTIONS,
  jurisdictionLabel,
  SPECTOR_MODEL_IDS,
  SPECTOR_MODELS,
  VERIFICATION_NOTICE,
  type JurisdictionId,
  type SpectorModelId,
} from "@spector/core";
import { clsx } from "clsx";
import { Check, ChevronDown, Lock, ShieldCheck } from "lucide-react";
import { DropdownMenu } from "radix-ui";

const chipClass =
  "inline-flex h-9 items-center gap-1 rounded-full px-3 text-[13px] font-medium text-muted hover:bg-surface-2 hover:text-text focus-visible:outline-2 focus-visible:outline-accent data-[state=open]:bg-surface-2 data-[state=open]:text-text";

const menuClass =
  "z-50 rounded-xl border border-border bg-surface p-1.5 text-text shadow-lg data-[state=open]:animate-[fade-in_150ms_ease-out]";

const itemClass =
  "flex cursor-pointer items-start gap-3 rounded-[10px] px-3 py-2.5 outline-none data-[disabled]:cursor-not-allowed data-[disabled]:opacity-60 data-[highlighted]:bg-surface-2";

function Meter({ value, label }: { value: number; label: string }) {
  return (
    <span className="inline-flex items-center gap-1 text-xs text-muted">
      {label}
      <span aria-hidden className="flex gap-0.5">
        {[1, 2, 3, 4].map((n) => (
          <span key={n} className={clsx("h-1.5 w-2.5 rounded-full", n <= value ? "bg-accent" : "bg-border")} />
        ))}
      </span>
      <span className="sr-only">
        {value} of 4
      </span>
    </span>
  );
}

/** Branded model picker (UI-PLAN.md §5). Provider names never appear. */
export function ModelChip({
  value,
  onChange,
  plan = "free",
}: {
  value: SpectorModelId;
  onChange: (id: SpectorModelId) => void;
  plan?: "free" | "pro";
}) {
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger className={chipClass} aria-label={`Model: ${SPECTOR_MODELS[value].name}`}>
        {SPECTOR_MODELS[value].name}
        <ChevronDown aria-hidden className="size-3.5" />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content side="top" align="start" sideOffset={8} collisionPadding={16} className={clsx(menuClass, "w-[340px]")}>
          <DropdownMenu.RadioGroup value={value} onValueChange={(v) => onChange(v as SpectorModelId)}>
            {SPECTOR_MODEL_IDS.map((id) => {
              const m = SPECTOR_MODELS[id];
              const locked = m.minTier === "pro" && plan === "free";
              return (
                <DropdownMenu.RadioItem key={id} value={id} disabled={locked} className={itemClass}>
                  <span className="mt-0.5 flex size-4 shrink-0 items-center justify-center">
                    <DropdownMenu.ItemIndicator>
                      <Check className="size-4 text-accent" />
                    </DropdownMenu.ItemIndicator>
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2 text-sm font-medium">
                      {m.name}
                      {locked ? (
                        <span className="inline-flex items-center gap-1 text-xs font-normal text-muted">
                          <Lock aria-hidden className="size-3" />
                          Pro
                        </span>
                      ) : null}
                    </span>
                    <span className="block text-[13px] text-muted">{m.tagline}</span>
                    {id !== "auto" ? (
                      <span className="mt-1 flex gap-3">
                        <Meter value={m.speed} label="Speed" />
                        <Meter value={m.rigor} label="Depth" />
                      </span>
                    ) : null}
                  </span>
                </DropdownMenu.RadioItem>
              );
            })}
          </DropdownMenu.RadioGroup>
          <DropdownMenu.Separator className="my-1.5 h-px bg-border" />
          <p className="flex gap-2 px-3 py-2 text-xs text-muted">
            <ShieldCheck aria-hidden className="size-4 shrink-0 text-accent" />
            {VERIFICATION_NOTICE}
          </p>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

/**
 * Jurisdiction, inferred unless the user picks one (UI-PLAN.md §5). The dot marks an inferred
 * value; picking "Automatic" returns to inference.
 */
export function JurisdictionChip({
  effective,
  override,
  onOverride,
}: {
  effective: JurisdictionId;
  override: JurisdictionId | null;
  onOverride: (id: JurisdictionId | null) => void;
}) {
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger
        className={chipClass}
        aria-label={`Jurisdiction: ${jurisdictionLabel(effective)}${override ? "" : ", chosen automatically"}`}
      >
        {override ? null : <span aria-hidden className="size-1.5 rounded-full bg-accent" />}
        {jurisdictionLabel(effective)}
        <ChevronDown aria-hidden className="size-3.5" />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content side="top" align="start" sideOffset={8} collisionPadding={16} className={clsx(menuClass, "w-64")}>
          <DropdownMenu.RadioGroup
            value={override ?? "auto"}
            onValueChange={(v) => onOverride(v === "auto" ? null : (v as JurisdictionId))}
          >
            <DropdownMenu.RadioItem value="auto" className={itemClass}>
              <span className="mt-0.5 flex size-4 shrink-0">
                <DropdownMenu.ItemIndicator>
                  <Check className="size-4 text-accent" />
                </DropdownMenu.ItemIndicator>
              </span>
              <span>
                <span className="block text-sm font-medium">Automatic</span>
                <span className="block text-[13px] text-muted">From your question, then this Space</span>
              </span>
            </DropdownMenu.RadioItem>
            <DropdownMenu.Separator className="my-1.5 h-px bg-border" />
            {JURISDICTIONS.map((j) => (
              <DropdownMenu.RadioItem key={j.id} value={j.id} className={clsx(itemClass, "py-2")}>
                <span className="mt-0.5 flex size-4 shrink-0">
                  <DropdownMenu.ItemIndicator>
                    <Check className="size-4 text-accent" />
                  </DropdownMenu.ItemIndicator>
                </span>
                <span className="text-sm">{j.label}</span>
              </DropdownMenu.RadioItem>
            ))}
          </DropdownMenu.RadioGroup>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
