"use client";

import { Kbd } from "@/components/ui";
import { cn } from "@/lib/cn";
import type { SlashCommand } from "@/lib/composer-state";
import { fold } from "@spector/core";
import type { FunctionId } from "@/lib/smart/functions";
import type { ListOption } from "@/lib/smart/options";
import type { SmartChip } from "@/lib/smart/chips";
import { scrollWithin } from "@/lib/scroll-within";
import { Bookmark, Paperclip } from "lucide-react";
import { Popover } from "radix-ui";
import { useEffect, useRef, type ReactNode } from "react";
import { useAnchor, type AnchorProps } from "./anchor";
import { FunctionLogo } from "./function-logo";

export const FLOAT = "smart-float surface-menu z-[var(--z-float)] rounded-xl p-1.5 text-sm outline-none";
const HIGHLIGHT = "bg-cta-soft text-ink outline-2 -outline-offset-2 outline-transparent outline-solid forced-colors:outline-[Highlight]";

export const atOptionId = (listId: string, i: number) => `${listId}-${i}`;

interface FloatRow {
  key: string;
  face: ReactNode;
  label: ReactNode;
  /** Beside the name: what tells it from the next one. */
  note?: string | null;
  /** Under the name: what it does. */
  about?: string;
}

interface ListProps extends AnchorProps {
  id: string;
  /** The row in front. */
  active: number;
  onHover: (i: number) => void;
  /** Esc, or a press somewhere else. */
  onClose: (by: "escape" | "outside") => void;
}

/**
 * A list opened at a word in the box. The field keeps the focus and points at the row in front
 * (aria-activedescendant); a press picks one without taking it.
 */
function FloatList({ id, place, rectAt, box, title, rows, active, empty, onPick, onHover, onClose }: ListProps & { title: string; rows: readonly FloatRow[]; empty: string | null; onPick: (i: number) => void }) {
  const list = useRef<HTMLUListElement>(null);
  const anchor = useAnchor({ place, rectAt, box });
  useEffect(() => {
    scrollWithin(list.current?.children[active] as HTMLElement | undefined, { block: "nearest" });
  }, [active]);
  return (
    <Popover.Root open>
      <Popover.Anchor virtualRef={anchor} />
      <Popover.Portal>
        <Popover.Content
          // The list inside is what it is; the box around it says nothing.
          role={undefined}
          side="bottom"
          align="start"
          alignOffset={-10}
          sideOffset={8}
          collisionPadding={12}
          onOpenAutoFocus={(e) => e.preventDefault()}
          onCloseAutoFocus={(e) => e.preventDefault()}
          onEscapeKeyDown={() => onClose("escape")}
          onInteractOutside={() => onClose("outside")}
          onMouseDown={(e) => e.preventDefault()}
          className={cn(FLOAT, "w-[420px] max-w-[calc(100vw-1.5rem)]")}
        >
          <div className="flex h-8 items-center justify-between gap-3 px-3">
            <p className="text-xs font-medium text-muted">{title}</p>
            {rows.length > 0 ? (
              <p aria-hidden className="flex items-center gap-1 text-muted max-sm:hidden">
                <Kbd>↑</Kbd>
                <Kbd>↓</Kbd>
                <Kbd>↵</Kbd>
              </p>
            ) : null}
          </div>
          <ul ref={list} id={id} role="listbox" aria-label={title} className="scroll-quiet max-h-[min(20rem,var(--radix-popover-content-available-height))] overflow-y-auto">
            {rows.map((row, i) => (
              <li
                key={row.key}
                id={atOptionId(id, i)}
                role="option"
                aria-selected={i === active}
                onMouseMove={() => (i === active ? undefined : onHover(i))}
                onClick={() => onPick(i)}
                className={cn("flex cursor-pointer items-center gap-3 rounded-lg px-3", row.about ? "min-h-12 py-1.5" : "h-11", i === active && HIGHLIGHT)}
              >
                {row.face}
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-base text-ink">{row.label}</span>
                  {row.about ? <span className="block text-sm text-muted">{row.about}</span> : null}
                </span>
                {row.note ? <span className="max-w-[38%] shrink-0 truncate text-sm text-muted max-sm:max-w-[30%]">{row.note}</span> : null}
              </li>
            ))}
          </ul>
          {rows.length === 0 && empty ? (
            <p role="status" className="px-3 pt-1 pb-3 text-base text-muted">
              {empty}
            </p>
          ) : null}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

/** The name with what was typed in bold, wherever it starts a word of it. */
function Matched({ label, query }: { label: string; query: string }) {
  const asked = fold(query).split(/\s+/).filter(Boolean);
  if (asked.length === 0) return label;
  return label.split(/(?<=[\s:,-])(?=\S)/).map((word, i) => {
    const hit = asked.find((q) => fold(word).startsWith(q));
    return hit ? (
      <span key={i}>
        <b className="font-semibold">{word.slice(0, hit.length)}</b>
        {word.slice(hit.length)}
      </span>
    ) : (
      word
    );
  });
}

/** What an @ offers. */
export function AtList({
  title,
  query,
  options,
  empty,
  face,
  onPick,
  ...list
}: ListProps & {
  title: string;
  query: string;
  options: readonly ListOption[];
  /** Said when there is nothing to offer. */
  empty: string;
  face: (chip: SmartChip) => ReactNode;
  onPick: (option: ListOption) => void;
}) {
  const rows = options.map((o): FloatRow => ({
    key: o.key,
    face: o.chip ? face(o.chip) : <Paperclip aria-hidden className="size-6 shrink-0 p-0.5 text-icon" />,
    label: <Matched label={o.label} query={query} />,
    note: o.note,
  }));
  return <FloatList {...list} title={title} rows={rows} empty={empty} onPick={(i) => onPick(options[i]!)} />;
}

const COMMAND_LOGO: Readonly<Partial<Record<SlashCommand["id"], FunctionId>>> = { "cite-check": "citations", "send-for-signature": "agreement" };

/** What a / at the start of the box offers. */
export function CommandList({ commands, onPick, ...list }: ListProps & { commands: readonly SlashCommand[]; onPick: (command: SlashCommand) => void }) {
  const rows = commands.map((c): FloatRow => {
    const logo = COMMAND_LOGO[c.id];
    return {
      key: c.id,
      face: logo ? <FunctionLogo fn={logo} size={24} /> : <Bookmark aria-hidden className="size-6 shrink-0 fill-cta p-0.5 text-cta" />,
      label: c.name,
      about: c.description,
    };
  });
  return <FloatList {...list} title="Actions" rows={rows} empty={null} onPick={(i) => onPick(commands[i]!)} />;
}
