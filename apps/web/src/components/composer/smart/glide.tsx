"use client";

import { FOCUS_RING, Menu, MenuContent, MenuTrigger } from "@/components/ui";
import { cn } from "@/lib/cn";
import { functionsUnder, verbOf, VERBS, type FunctionId, type VerbId } from "@/lib/smart/functions";
import { Check } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { useRef, type KeyboardEvent } from "react";
import { FunctionLogo } from "./function-logo";
import { NOT_OPEN } from "./function-tiles";

/*
 * The slider in the box: Ask, Check, Write, Do. It follows the words as they're typed, and a press holds it where the
 * person put it. On Home it turns the page of tiles under the box; in a chat, where there are none, each verb opens
 * the three things it can mean.
 */

const VERB = "relative z-1 h-8 cursor-pointer rounded-lg text-sm font-medium transition-colors duration-[var(--dur)] select-none";
const at = (verb: VerbId) => VERBS.findIndex((v) => v.id === verb);

function Track({ verb, children, className }: { verb: VerbId; children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("relative grid shrink-0 grid-cols-4 rounded-xl bg-surface-strong/70 p-0.5", className)}>
      <span aria-hidden className="pointer-events-none absolute inset-0.5 grid grid-cols-4">
        <span style={{ transform: `translateX(${at(verb) * 100}%)` }} className="smart-glide rounded-[10px] bg-card shadow-xs forced-colors:outline-2 forced-colors:outline-[Highlight]" />
      </span>
      {children}
    </div>
  );
}

export interface GlideProps {
  /** What Send does now. */
  fn: FunctionId;
  /** The person put it here; otherwise the words did. */
  pinned: boolean;
  /** `byPointer`: pressed, not reached with the keys. */
  onVerb: (verb: VerbId, byPointer: boolean) => void;
  className?: string;
}

/** Home's slider: one tab stop, and the arrows move and choose. */
export function Glide({ fn, pinned, onVerb, className }: GlideProps) {
  const verb = verbOf(fn);
  const list = useRef<HTMLDivElement>(null);
  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const next = VERBS[(at(verb) + step + VERBS.length) % VERBS.length]!.id;
    onVerb(next, false);
    list.current?.querySelector<HTMLElement>(`[data-verb="${next}"]`)?.focus();
  }
  return (
    <Track verb={verb} className={className}>
      <div ref={list} role="radiogroup" aria-label="What Spector does" onKeyDown={onKeyDown} className="col-span-4 grid grid-cols-subgrid">
        {VERBS.map((v) => {
          const on = v.id === verb;
          return (
            <button
              key={v.id}
              type="button"
              role="radio"
              aria-checked={on}
              data-verb={v.id}
              data-pinned={(on && pinned) || undefined}
              tabIndex={on ? 0 : -1}
              onClick={(e) => onVerb(v.id, e.detail > 0)}
              className={cn(VERB, FOCUS_RING, on ? "text-ink" : "text-muted hover:text-ink")}
            >
              {v.label}
            </button>
          );
        })}
      </div>
    </Track>
  );
}

/** A chat's slider: each verb opens its functions, upward. `closed`: one that isn't open yet, and says so. */
export function GlideMenus({ fn, offered, closed, onPick, focusInput, className }: { fn: FunctionId; offered: ReadonlySet<FunctionId>; closed: FunctionId | null; onPick: (fn: FunctionId) => void; focusInput: () => void; className?: string }) {
  const verb = verbOf(fn);
  const picked = useRef(false);
  return (
    <Track verb={verb} className={className}>
      <div role="group" aria-label="What Spector does" className="col-span-4 grid grid-cols-subgrid">
        {VERBS.map((v) => {
          const on = v.id === verb;
          return (
            <Menu key={v.id}>
              <MenuTrigger data-verb={v.id} aria-current={on || undefined} className={cn(VERB, FOCUS_RING, on ? "text-ink" : "text-muted hover:text-ink data-[state=open]:text-ink")}>
                {v.label}
              </MenuTrigger>
              <MenuContent
                side="top"
                align="start"
                alignOffset={-4}
                sideOffset={12}
                collisionPadding={12}
                className="w-[320px] max-w-[calc(100vw-1.5rem)]"
                onCloseAutoFocus={(e) => {
                  if (!picked.current) return;
                  // What was chosen is about the words: the keyboard goes back to them.
                  picked.current = false;
                  e.preventDefault();
                  focusInput();
                }}
              >
                {functionsUnder(v.id)
                  .filter((f) => offered.has(f.id))
                  .map((f) => (
                    <DropdownMenu.Item
                      key={f.id}
                      onSelect={() => {
                        picked.current = true;
                        onPick(f.id);
                      }}
                      className="flex min-h-12 cursor-pointer items-center gap-3 rounded-md px-3 py-2 outline-hidden select-none data-highlighted:bg-surface data-highlighted:outline-2 data-highlighted:-outline-offset-2 data-highlighted:outline-transparent data-highlighted:outline-solid"
                    >
                      <FunctionLogo fn={f.id} size={24} />
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-semibold text-ink">{f.name}</span>
                        <span className="block text-xs text-muted">{f.id === closed ? NOT_OPEN : f.about}</span>
                      </span>
                      {f.id === fn ? <Check aria-label="Chosen" className="size-4 shrink-0 text-cta-ink" /> : null}
                    </DropdownMenu.Item>
                  ))}
              </MenuContent>
            </Menu>
          );
        })}
      </div>
    </Track>
  );
}
