"use client";

import { FOCUS_RING, Menu, MenuContent, MenuLabel, MenuSeparator, MenuTrigger } from "@/components/ui";
import { cn } from "@/lib/cn";
import { functionsUnder, VERBS, type FunctionId } from "@/lib/smart/functions";
import { AtSign, CalendarDays, Check, FolderClosed, ImagePlus, Paperclip, Plug, Plus, type LucideIcon } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { useRef } from "react";
import { NOT_OPEN } from "./function-tiles";
import { FunctionLogo } from "./function-logo";

/*
 * The box's plus (owner, 2026-12-27): one button for everything that can be put into a message or asked of it. It
 * takes the place of the Ask, Check, Write and Do slider. First what to add (a file, a photo, a name from the firm's
 * records, a date, an app), then the legal work Spector does, under the same four headings the slider had, so
 * nothing the slider reached is lost. Each row does its thing at once; none is a picture of a feature.
 */

const ROW =
  "flex min-h-10 cursor-pointer items-center gap-3 rounded-md px-2.5 py-1.5 outline-hidden select-none data-highlighted:bg-surface data-disabled:cursor-default data-disabled:opacity-50";

export interface PlusAdds {
  /** Opens the file chooser: PDF, Word, text. */
  onFile: () => void;
  /** Opens the file chooser for pictures only. */
  onImage: () => void;
  /** Opens the list of names at the caret: any (null), a client or matter, a date, an app. Absent where the box can't take names. */
  onName?: (want: "any" | "matter" | "time" | "app") => void;
}

interface Add {
  id: string;
  label: string;
  hint: string;
  Icon: LucideIcon;
  run: (adds: PlusAdds) => void;
  needsNames?: true;
}

const ADDS: readonly Add[] = [
  { id: "file", label: "Upload a file", hint: "PDF, Word or text, up to 4 MB", Icon: Paperclip, run: (a) => a.onFile() },
  { id: "image", label: "Add a photo or scan", hint: "A picture of a page or an exhibit", Icon: ImagePlus, run: (a) => a.onImage() },
  { id: "name", label: "A client, person or file", hint: "From your firm's records", Icon: AtSign, run: (a) => a.onName?.("any"), needsNames: true },
  { id: "matter", label: "A matter", hint: "Ask about it, or work inside it", Icon: FolderClosed, run: (a) => a.onName?.("matter"), needsNames: true },
  { id: "time", label: "A date or deadline", hint: "A day, a time, or a due date", Icon: CalendarDays, run: (a) => a.onName?.("time"), needsNames: true },
  { id: "app", label: "An app", hint: "Gmail, Outlook, Sheets and others", Icon: Plug, run: (a) => a.onName?.("app"), needsNames: true },
];

export function PlusMenu({
  fn,
  offered,
  closed,
  adds,
  onPick,
  focusInput,
  side = "bottom",
}: {
  fn: FunctionId;
  offered: ReadonlySet<FunctionId>;
  /** One that isn't open yet, and says so. */
  closed: FunctionId | null;
  adds: PlusAdds;
  onPick: (fn: FunctionId) => void;
  focusInput: () => void;
  /** A chat's box sits at the foot of the page: its menu opens upward. */
  side?: "top" | "bottom";
}) {
  const picked = useRef(false);
  // A name is added once the menu has closed and given the keyboard up: opened sooner, its list would lose it.
  const after = useRef<(() => void) | null>(null);
  return (
    <Menu>
      <MenuTrigger
        data-testid="composer-plus"
        aria-label="Add to your message, or choose what Spector does"
        title="Add files and more"
        className={cn(
          "tap-target inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full border border-line text-ink-2 transition-[background-color,color,transform] duration-150 ease-out hover:bg-surface hover:text-ink data-[state=open]:rotate-45 data-[state=open]:bg-surface data-[state=open]:text-ink",
          FOCUS_RING,
        )}
      >
        <Plus aria-hidden className="size-4" />
      </MenuTrigger>
      <MenuContent
        side={side}
        align="start"
        sideOffset={10}
        collisionPadding={12}
        className="max-h-[min(34rem,var(--radix-dropdown-menu-content-available-height))] w-[320px] max-w-[calc(100vw-1.5rem)] overflow-y-auto"
        onCloseAutoFocus={(e) => {
          const then = after.current;
          after.current = null;
          if (then) {
            e.preventDefault();
            return then();
          }
          if (!picked.current) return;
          // What was chosen is about the words: the keyboard goes back to them.
          picked.current = false;
          e.preventDefault();
          focusInput();
        }}
      >
        <MenuLabel>Add</MenuLabel>
        {ADDS.filter((a) => !a.needsNames || adds.onName).map((a) => (
          <DropdownMenu.Item key={a.id} data-add={a.id} onSelect={() => (a.needsNames ? (after.current = () => a.run(adds)) : a.run(adds))} className={ROW}>
            <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-surface text-ink-2">
              <a.Icon aria-hidden className="size-4" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-medium text-ink">{a.label}</span>
              <span className="block truncate text-xs text-muted">{a.hint}</span>
            </span>
          </DropdownMenu.Item>
        ))}
        {VERBS.map((v) => {
          const under = functionsUnder(v.id).filter((f) => offered.has(f.id));
          if (under.length === 0) return null;
          return (
            <div key={v.id} role="group" aria-label={v.label}>
              <MenuSeparator />
              <MenuLabel>{v.label}</MenuLabel>
              {under.map((f) => (
                <DropdownMenu.Item
                  key={f.id}
                  data-fn={f.id}
                  onSelect={() => {
                    picked.current = true;
                    onPick(f.id);
                  }}
                  className={ROW}
                >
                  <FunctionLogo fn={f.id} size={24} />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium text-ink">{f.name}</span>
                    <span className="block truncate text-xs text-muted">{f.id === closed ? NOT_OPEN : f.about}</span>
                  </span>
                  {f.id === fn ? <Check aria-label="Chosen" className="size-4 shrink-0 text-cta-ink" /> : null}
                </DropdownMenu.Item>
              ))}
            </div>
          );
        })}
      </MenuContent>
    </Menu>
  );
}
