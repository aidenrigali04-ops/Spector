"use client";

import { JURISDICTIONS, type JurisdictionId } from "@spector/core";
import { clsx } from "clsx";
import {
  AtSign,
  BookOpen,
  Check,
  ChevronDown,
  FileSearch,
  MessageSquare,
  Paperclip,
  PenLine,
  Plus,
  Workflow,
  type LucideIcon,
} from "lucide-react";
import { DropdownMenu, Popover } from "radix-ui";
import type { ModeId } from "@/lib/sample-data";
import { Tip, floating, menuItem, menuSeparator } from "../ui";

export const MODES: Record<ModeId, { label: string; hint: string; Icon: LucideIcon }> = {
  ask: { label: "Ask", hint: "Quick answers from what you've shared, cited", Icon: MessageSquare },
  research: { label: "Research", hint: "Reads case law and statutes, and checks every cite", Icon: BookOpen },
  draft: { label: "Draft", hint: "Writes the document into the preview", Icon: PenLine },
  review: { label: "Review", hint: "Goes through a document clause by clause", Icon: FileSearch },
  agent: { label: "Agent", hint: "Does multi-step work across Specter, with your approval", Icon: Workflow },
};

export const SOURCE_OPTIONS = [
  { id: "firm", label: "Firm documents" },
  { id: "client", label: "This client's files" },
  { id: "caselaw", label: "Case law" },
  { id: "statutes", label: "Statutes and regulations" },
  { id: "web", label: "The web" },
] as const;

export type SourceId = (typeof SOURCE_OPTIONS)[number]["id"];

export interface Options {
  jurisdiction: JurisdictionId;
  /** True once the lawyer picks a jurisdiction, so detection from the message stops overriding it. */
  jurisdictionPinned: boolean;
  sources: Record<SourceId, boolean>;
  cite: boolean;
  depth: "quick" | "thorough";
}

export const DEFAULT_OPTIONS: Options = {
  jurisdiction: "ny",
  jurisdictionPinned: false,
  sources: { firm: true, client: true, caselaw: true, statutes: true, web: false },
  cite: true,
  depth: "quick",
};

const SHORT: Record<JurisdictionId, string> = { federal: "Federal", "us-ca2": "2d Cir.", "us-ca9": "9th Cir.", ny: "New York", ca: "California" };

/** The options pill's label, read as a phrase: "New York, with citations". */
export function optionsLabel(o: Options) {
  const parts = [SHORT[o.jurisdiction], o.cite ? "with citations" : "no citations", o.depth === "thorough" ? "thorough" : null];
  return parts.filter(Boolean).join(", ");
}

const pill =
  "inline-flex h-8 items-center gap-1.5 rounded-md px-2 text-sm text-ink-2 transition-colors hover:bg-surface hover:text-ink data-[state=open]:bg-surface data-[state=open]:text-ink [&>svg]:size-4 [&>svg]:shrink-0";

export function AddMenu({ onUpload, onMention }: { onUpload: () => void; onMention: () => void }) {
  return (
    <DropdownMenu.Root>
      <Tip label="Add files and context">
        <DropdownMenu.Trigger aria-label="Add files and context" className={clsx(pill, "w-8 justify-center px-0 text-icon")}>
          <Plus />
        </DropdownMenu.Trigger>
      </Tip>
      <DropdownMenu.Portal>
        <DropdownMenu.Content side="top" align="start" sideOffset={8} collisionPadding={12} className={clsx(floating, "w-64")}>
          <DropdownMenu.Item className={menuItem} onSelect={onUpload}>
            <Paperclip aria-hidden />
            <span className="flex-1">Upload files</span>
          </DropdownMenu.Item>
          <DropdownMenu.Item className={menuItem} onSelect={onMention}>
            <AtSign aria-hidden />
            <span className="flex-1">Add a client, matter or file</span>
            <span className="text-xs text-muted">@</span>
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

export function ModeMenu({ mode, onChange }: { mode: ModeId; onChange: (m: ModeId) => void }) {
  const { label, Icon } = MODES[mode];
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger aria-label={`Mode: ${label}`} className={pill}>
        <Icon aria-hidden className="text-icon" />
        {label}
        <ChevronDown aria-hidden className="size-3.5! text-icon" />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content side="top" align="start" sideOffset={8} collisionPadding={12} className={clsx(floating, "w-80")}>
          <DropdownMenu.RadioGroup value={mode} onValueChange={(v) => onChange(v as ModeId)}>
            {(Object.keys(MODES) as ModeId[]).map((id) => {
              const m = MODES[id];
              return (
                <DropdownMenu.RadioItem key={id} value={id} className={clsx(menuItem, "items-start py-2")}>
                  <m.Icon aria-hidden className="mt-0.5" />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="font-medium">{m.label}</span>
                    <span className="text-xs text-muted">{m.hint}</span>
                  </span>
                  <DropdownMenu.ItemIndicator className="mt-0.5">
                    <Check aria-hidden className="size-4 text-cta" />
                  </DropdownMenu.ItemIndicator>
                </DropdownMenu.RadioItem>
              );
            })}
          </DropdownMenu.RadioGroup>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

export function OptionsMenu({ options, onChange, detected }: { options: Options; onChange: (o: Options) => void; detected: boolean }) {
  const set = (patch: Partial<Options>) => onChange({ ...options, ...patch });
  return (
    <Popover.Root>
      <Popover.Trigger aria-label={`Answer options: ${optionsLabel(options)}`} className={pill}>
        {optionsLabel(options)}
        <ChevronDown aria-hidden className="size-3.5! text-icon" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          side="top"
          align="start"
          sideOffset={8}
          collisionPadding={12}
          // Focus the panel, not its first field: Tab still moves into it, without a ring appearing on open.
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            (e.currentTarget as HTMLElement | null)?.focus();
          }}
          className={clsx(floating, "w-80 p-3")}
        >
          <div className="flex flex-col gap-4">
            <label className="flex flex-col gap-1.5">
              <span className="flex items-baseline justify-between">
                <span className="text-sm font-medium">Jurisdiction</span>
                {detected && !options.jurisdictionPinned ? <span className="text-xs text-muted">Set from your message</span> : null}
              </span>
              <select
                value={options.jurisdiction}
                onChange={(e) => set({ jurisdiction: e.target.value as JurisdictionId, jurisdictionPinned: true })}
                className="h-8 rounded-md border border-line-strong bg-card px-2 text-sm text-ink"
              >
                {JURISDICTIONS.map((j) => (
                  <option key={j.id} value={j.id}>
                    {j.label}
                  </option>
                ))}
              </select>
            </label>

            <fieldset className="flex flex-col gap-1">
              <legend className="mb-1 text-sm font-medium">Sources</legend>
              {SOURCE_OPTIONS.map((s) => (
                <label key={s.id} className="flex h-7 cursor-pointer items-center gap-2 text-sm text-ink-2">
                  <input
                    type="checkbox"
                    checked={options.sources[s.id]}
                    onChange={(e) => set({ sources: { ...options.sources, [s.id]: e.target.checked } })}
                    className="size-3.5 accent-cta"
                  />
                  {s.label}
                </label>
              ))}
            </fieldset>

            <label className="flex cursor-pointer items-start gap-2 text-sm">
              <input type="checkbox" checked={options.cite} onChange={(e) => set({ cite: e.target.checked })} className="mt-[3px] size-3.5 accent-cta" />
              <span className="flex flex-col">
                <span className="font-medium">Cite every claim</span>
                <span className="text-xs text-muted">Each cite is checked against its source before you see it.</span>
              </span>
            </label>

            <div className="flex flex-col gap-1.5">
              <span id="depth-label" className="text-sm font-medium">
                Depth
              </span>
              <div role="radiogroup" aria-labelledby="depth-label" className="grid grid-cols-2 gap-1 rounded-md bg-surface p-0.5">
                {(["quick", "thorough"] as const).map((d) => (
                  <button
                    key={d}
                    type="button"
                    role="radio"
                    aria-checked={options.depth === d}
                    onClick={() => set({ depth: d })}
                    className={clsx(
                      "h-7 rounded-sm text-sm capitalize transition-colors",
                      options.depth === d ? "bg-card font-medium text-ink shadow-raise" : "text-muted hover:text-ink",
                    )}
                  >
                    {d}
                  </button>
                ))}
              </div>
              <span className="text-xs text-muted">
                {options.depth === "quick" ? "Answers in seconds from the best few sources." : "Reads more widely and takes a minute or two."}
              </span>
            </div>
          </div>
          <div className={menuSeparator} />
          <p className="px-1 pt-1 text-xs text-muted">These stay set for this chat.</p>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
