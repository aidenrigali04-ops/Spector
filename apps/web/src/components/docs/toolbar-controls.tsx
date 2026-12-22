"use client";

import {
  FONT_SIZES,
  PALETTE,
  ariaKeyShortcuts,
  keysFor,
  parseFontSize,
  shortcut,
  type Platform,
  type ShortcutId,
  type Swatch,
} from "@spector/core/docs";
import type { Editor } from "@tiptap/react";
import { clsx } from "clsx";
import { Check, ChevronDown } from "lucide-react";
import { DropdownMenu, Popover, Toolbar } from "radix-ui";
import { useCallback, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Button, Field, floating, Input, menuItem, Tip } from "../ui";
import { applyLink, currentLink, removeLink } from "./commands";
import { textOf } from "./extensions/footnote";

/*
 * The toolbar's parts, each Google Docs' own: a button (Bold), a menu that shows its value (Styles:
 * Normal text), the size box between − and +, a color palette, and the link box. Every one is a
 * toolbar item, named, with its keys in its tooltip and for screen readers. A pointer press doesn't
 * take the keyboard from the text, so the selection stays where it was; a choice in a menu or a
 * palette gives the keyboard back to the text, and Escape leaves it on the control.
 */

/** A toolbar control: 28px square or wider, quiet until hovered, blue while on. */
export const TOOL = clsx(
  "inline-flex h-7 min-w-7 shrink-0 items-center justify-center gap-0.5 rounded-md px-1 text-ink-2 transition-colors duration-[var(--dur-fast)] select-none",
  "hover:bg-surface-strong hover:text-ink aria-pressed:bg-cta-soft aria-pressed:text-cta-ink data-[state=open]:bg-surface-strong data-[state=open]:text-ink",
  "aria-disabled:cursor-default aria-disabled:opacity-40 aria-disabled:hover:bg-transparent [&_svg]:size-[18px] [&_svg]:shrink-0",
);

/** Keeps the keyboard (and so the selection) in the text when a control is pressed with the pointer. */
const keepTextFocus = (event: React.MouseEvent) => event.preventDefault();

interface ToolProps {
  id: ShortcutId;
  platform: Platform;
  disabled?: boolean;
}

/** A plain button: Bold, Undo, Clear formatting. `pressed` makes it a toggle. */
export function ToolButton({
  id,
  platform,
  disabled,
  pressed,
  onPress,
  onDoublePress,
  children,
}: ToolProps & {
  pressed?: boolean;
  onPress: () => void;
  onDoublePress?: () => void;
  children: React.ReactNode;
}) {
  const { label } = shortcut(id);
  return (
    <Tip label={label} shortcut={keysFor(id, platform) ?? undefined}>
      <Toolbar.Button
        type="button"
        aria-label={label}
        aria-pressed={pressed}
        aria-disabled={disabled || undefined}
        aria-keyshortcuts={ariaKeyShortcuts(id, platform)}
        className={TOOL}
        onMouseDown={keepTextFocus}
        onClick={() => {
          if (!disabled) onPress();
        }}
        onDoubleClick={() => {
          if (!disabled) onDoublePress?.();
        }}
      >
        {children}
      </Toolbar.Button>
    </Tip>
  );
}

/** A menu's value as its button shows it, then the chevron; the button's name says both ("Styles: Title"). */
export function MenuTool({
  id,
  platform,
  disabled,
  value,
  className,
  icon,
  children,
  onReturn,
}: ToolProps & {
  /** What's set now, shown on the button. */
  value: string;
  className?: string;
  /** An icon in place of the value (Align). */
  icon?: React.ReactNode;
  /** The menu's items; call `chosen` before acting, so the keyboard goes back to the text after. */
  children: (chosen: () => void) => React.ReactNode;
  onReturn: () => void;
}) {
  const { label } = shortcut(id);
  const [open, setOpen] = useState(false);
  // Something was chosen: when the menu closes, the keyboard goes back to the text.
  const [picked, setPicked] = useState(false);
  const chosen = useCallback(() => setPicked(true), []);
  return (
    <DropdownMenu.Root
      modal={false}
      open={open}
      onOpenChange={(next) => setOpen(next && !disabled)}
    >
      <Tip label={label} shortcut={keysFor(id, platform) ?? undefined}>
        <DropdownMenu.Trigger asChild>
          <Toolbar.Button
            type="button"
            aria-label={`${label}: ${value}`}
            aria-disabled={disabled || undefined}
            className={clsx(TOOL, icon ? "px-1" : "px-1.5 text-sm text-ink", className)}
          >
            {icon ?? <span className="min-w-0 flex-1 truncate text-left">{value}</span>}
            <ChevronDown aria-hidden className="size-3.5! text-icon" />
          </Toolbar.Button>
        </DropdownMenu.Trigger>
      </Tip>
      <MenuPanel picked={picked} onReturned={() => setPicked(false)} onReturn={onReturn}>
        {children(chosen)}
      </MenuPanel>
    </DropdownMenu.Root>
  );
}

/** A toolbar menu's panel: once something was chosen, closing it gives the keyboard back to the text. */
function MenuPanel({
  picked,
  onReturned,
  onReturn,
  children,
}: {
  picked: boolean;
  onReturned: () => void;
  onReturn: () => void;
  children: React.ReactNode;
}) {
  return (
    <DropdownMenu.Portal>
      <DropdownMenu.Content
        align="start"
        sideOffset={4}
        collisionPadding={8}
        className={clsx(
          floating,
          "max-h-[min(28rem,var(--radix-dropdown-menu-content-available-height))] overflow-y-auto",
        )}
        onCloseAutoFocus={(event) => {
          if (!picked) return;
          onReturned();
          event.preventDefault();
          onReturn();
        }}
      >
        {children}
      </DropdownMenu.Content>
    </DropdownMenu.Portal>
  );
}

/**
 * The arrow beside a button that opens its menu, as Google Docs has beside Numbered list: its own
 * toolbar item, named "<button> menu".
 */
export function ArrowMenuTool({
  label,
  disabled,
  children,
  onReturn,
}: {
  label: string;
  disabled?: boolean;
  /** The menu's items; call `chosen` before acting, so the keyboard goes back to the text after. */
  children: (chosen: () => void) => React.ReactNode;
  onReturn: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState(false);
  const chosen = useCallback(() => setPicked(true), []);
  return (
    <DropdownMenu.Root
      modal={false}
      open={open}
      onOpenChange={(next) => setOpen(next && !disabled)}
    >
      <Tip label={label}>
        <DropdownMenu.Trigger asChild>
          <Toolbar.Button
            type="button"
            aria-label={label}
            aria-disabled={disabled || undefined}
            className={clsx(TOOL, "-ml-0.5 min-w-4 px-0")}
          >
            <ChevronDown aria-hidden className="size-3.5! text-icon" />
          </Toolbar.Button>
        </DropdownMenu.Trigger>
      </Tip>
      <MenuPanel picked={picked} onReturned={() => setPicked(false)} onReturn={onReturn}>
        {children(chosen)}
      </MenuPanel>
    </DropdownMenu.Root>
  );
}

/** A choice in a menu, with a check when it's the current one and its keys on the right. */
export function MenuChoice({
  value,
  label,
  keys,
  aria,
  style,
  className,
  children,
  disabled,
}: {
  value: string;
  label: string;
  keys?: string | null;
  aria?: string;
  style?: React.CSSProperties;
  className?: string;
  children?: React.ReactNode;
  disabled?: boolean;
}) {
  return (
    <DropdownMenu.RadioItem
      value={value}
      disabled={disabled}
      aria-keyshortcuts={aria}
      className={clsx(menuItem, "relative pr-3 pl-8", className)}
    >
      <DropdownMenu.ItemIndicator className="absolute left-2 inline-flex">
        <Check aria-hidden className="size-4 text-cta-ink" />
      </DropdownMenu.ItemIndicator>
      {children}
      <span className="min-w-0 flex-1 truncate" style={style}>
        {label}
      </span>
      {keys ? (
        <span aria-hidden className="ml-6 shrink-0 text-xs text-muted">
          {keys}
        </span>
      ) : null}
    </DropdownMenu.RadioItem>
  );
}

/* ───────────────────────────── a popover from the toolbar ───────────────────────────── */

/** A toolbar button that opens a small panel (a palette, the size box). Escape leaves the keyboard on the button. */
function PopoverTool({
  id,
  platform,
  disabled,
  name,
  trigger,
  label,
  open,
  onOpenChange,
  onOpen,
  picked,
  onReturned,
  onReturn,
  className,
  children,
}: ToolProps & {
  /** The button's name, when it shows a value ("Font size: 12"). */
  name?: string;
  trigger: React.ReactNode;
  /** The panel's name. */
  label: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Where the keyboard starts in the panel. */
  onOpen: () => void;
  /** Something was chosen: when the panel closes, the keyboard goes back to the text. */
  picked: boolean;
  onReturned: () => void;
  onReturn: () => void;
  className?: string;
  children: React.ReactNode;
}) {
  const { label: toolLabel } = shortcut(id);
  return (
    <Popover.Root open={open} onOpenChange={(next) => onOpenChange(next && !disabled)}>
      <Tip label={toolLabel} shortcut={keysFor(id, platform) ?? undefined}>
        <Popover.Trigger asChild>
          <Toolbar.Button
            type="button"
            aria-label={name ?? toolLabel}
            aria-disabled={disabled || undefined}
            className={className ?? TOOL}
          >
            {trigger}
          </Toolbar.Button>
        </Popover.Trigger>
      </Tip>
      <Popover.Portal>
        <Popover.Content
          aria-label={label}
          side="bottom"
          align="start"
          sideOffset={4}
          collisionPadding={8}
          className={clsx(floating, "p-2")}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            onOpen();
          }}
          onCloseAutoFocus={(event) => {
            if (!picked) return;
            onReturned();
            event.preventDefault();
            onReturn();
          }}
        >
          {children}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

/* ───────────────────────────── the size box ───────────────────────────── */

/**
 * The size between − and +: it shows the size where the selection starts; pressing it opens a box to
 * type a size (Enter sets it) over Google Docs' list of sizes.
 */
export function FontSizeTool({
  platform,
  disabled,
  size,
  onSize,
  onReturn,
}: {
  platform: Platform;
  disabled: boolean;
  size: number;
  onSize: (pt: number) => void;
  onReturn: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [picked, setPicked] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);

  const pick = (pt: number | null) => {
    setPicked(true);
    if (pt !== null) onSize(pt);
    setOpen(false);
  };
  const moveIn = (event: React.KeyboardEvent, by: number) => {
    const items = [...(list.current?.querySelectorAll<HTMLButtonElement>("button") ?? [])];
    const at = items.indexOf(document.activeElement as HTMLButtonElement);
    const next = at < 0 ? (by > 0 ? 0 : items.length - 1) : at + by;
    event.preventDefault();
    if (next < 0) input.current?.focus();
    else items[Math.min(next, items.length - 1)]?.focus();
  };

  return (
    <PopoverTool
      id="font_size"
      platform={platform}
      disabled={disabled}
      name={`Font size: ${size}`}
      label="Font size"
      open={open}
      onOpenChange={(next) => {
        if (next) setDraft(String(size));
        setOpen(next);
      }}
      onOpen={() => {
        input.current?.focus();
        input.current?.select();
      }}
      picked={picked}
      onReturned={() => setPicked(false)}
      onReturn={onReturn}
      className={clsx(
        TOOL,
        "w-9 border border-line-strong bg-paper px-0 text-sm text-ink tabular-nums hover:border-[#c6ccd5] hover:bg-paper",
      )}
      trigger={<span>{size}</span>}
    >
      <div
        onKeyDown={(e) =>
          e.key === "ArrowDown" ? moveIn(e, 1) : e.key === "ArrowUp" ? moveIn(e, -1) : undefined
        }
      >
        <input
          ref={input}
          aria-label="Font size"
          inputMode="decimal"
          autoComplete="off"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            e.preventDefault();
            pick(parseFontSize(draft));
          }}
          className="mb-1 h-7 w-16 rounded-md border border-line-strong bg-paper px-2 text-sm text-ink tabular-nums outline-none focus-visible:border-cta focus-visible:shadow-focus"
        />
        <div
          ref={list}
          role="group"
          aria-label="Sizes"
          className="scroll-quiet flex max-h-64 flex-col overflow-y-auto"
        >
          {FONT_SIZES.map((pt) => (
            <button
              key={pt}
              type="button"
              tabIndex={-1}
              aria-pressed={pt === size}
              onClick={() => pick(pt)}
              className="flex h-7 shrink-0 items-center rounded-md px-2 text-left text-sm text-ink tabular-nums outline-none hover:bg-surface focus-visible:bg-surface aria-pressed:font-medium aria-pressed:text-cta-ink"
            >
              {pt}
            </button>
          ))}
        </div>
      </div>
    </PopoverTool>
  );
}

/* ───────────────────────────── the color palettes ───────────────────────────── */

/**
 * Text color and Highlight color: Google Docs' palette as a grid, the arrows moving through it. The
 * button shows the color in use under its letter. Highlight starts with None; text color with Reset.
 */
export function ColorTool({
  id,
  platform,
  disabled,
  icon,
  color,
  fallback,
  clearLabel,
  onColor,
  onReturn,
}: ToolProps & {
  id: "text_color" | "highlight_color";
  icon: React.ReactNode;
  /** The color in use, lowercase hex; null when none is set. */
  color: string | null;
  /** What the bar under the icon shows when none is set. */
  fallback: string;
  clearLabel: string;
  onColor: (color: string | null) => void;
  onReturn: () => void;
}) {
  const { label } = shortcut(id);
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState(false);
  const grid = useRef<HTMLDivElement>(null);
  const flat = PALETTE.flat();
  const current = color ? flat.findIndex((s) => s.hex === color) : -1;
  const [focus, setFocus] = useState(0);

  const pick = (next: string | null) => {
    setPicked(true);
    onColor(next);
    setOpen(false);
  };
  const focusSwatch = (index: number) => {
    setFocus(index);
    grid.current?.querySelectorAll<HTMLButtonElement>("button")[index]?.focus();
  };
  const onGridKey = (event: React.KeyboardEvent) => {
    const columns = PALETTE[0]!.length;
    const rows = PALETTE.length;
    const row = Math.floor(focus / columns);
    const col = focus % columns;
    const moves: Record<string, number> = {
      ArrowRight: row * columns + Math.min(columns - 1, col + 1),
      ArrowLeft: row * columns + Math.max(0, col - 1),
      ArrowDown: Math.min(rows - 1, row + 1) * columns + col,
      ArrowUp: Math.max(0, row - 1) * columns + col,
      Home: row * columns,
      End: row * columns + columns - 1,
    };
    const next = moves[event.key];
    if (next === undefined) return;
    event.preventDefault();
    focusSwatch(next);
  };

  return (
    <PopoverTool
      id={id}
      platform={platform}
      disabled={disabled}
      label={label}
      open={open}
      onOpenChange={setOpen}
      onOpen={() => focusSwatch(current >= 0 ? current : 0)}
      picked={picked}
      onReturned={() => setPicked(false)}
      onReturn={onReturn}
      trigger={
        <span className="flex flex-col items-center">
          {icon}
          <span
            aria-hidden
            className="-mt-0.5 h-[3px] w-4 rounded-xs ring-1 ring-line"
            style={{ background: color ?? fallback }}
          />
        </span>
      }
    >
      <button
        type="button"
        onClick={() => pick(null)}
        className="mb-1.5 flex h-7 w-full items-center rounded-md px-2 text-left text-sm text-ink outline-none hover:bg-surface focus-visible:bg-surface"
      >
        {clearLabel}
      </button>
      <div
        ref={grid}
        role="group"
        aria-label={`${label} palette`}
        className="grid grid-cols-10 gap-1"
        onKeyDown={onGridKey}
      >
        {flat.map((swatch: Swatch, i) => (
          <button
            key={swatch.hex}
            type="button"
            tabIndex={i === focus ? 0 : -1}
            aria-label={swatch.name}
            title={swatch.name}
            aria-pressed={i === current}
            onFocus={() => setFocus(i)}
            onClick={() => pick(swatch.hex)}
            className={clsx(
              "size-[18px] rounded-xs ring-1 ring-line ring-inset outline-offset-1 hover:scale-110 aria-pressed:outline-2 aria-pressed:outline-cta",
              i === 0 && "ring-0",
            )}
            style={{ background: swatch.hex }}
          />
        ))}
      </div>
    </PopoverTool>
  );
}

/* ───────────────────────────── the link box ───────────────────────────── */

/**
 * Insert link (⌘K), at the selection as in Google Docs: the text (what's selected, or the link's own
 * words) and the address. Apply makes it a link; in a link already, Remove link takes it off. Each
 * opening is a new box (the toolbar keys it), read from the selection as it is then.
 */
export function LinkBox({
  editor,
  onClose,
  onReturn,
}: {
  editor: Editor;
  onClose: () => void;
  onReturn: () => void;
}) {
  const [start] = useState(() => {
    const link = currentLink(editor);
    const { from, to } = link ?? editor.state.selection;
    const view = editor.view;
    const a = view.coordsAtPos(from);
    const b = view.coordsAtPos(to);
    return {
      text: link?.text ?? textOf(editor.state.doc, from, to, " "),
      href: link?.href ?? "",
      existing: Boolean(link),
      box: {
        left: Math.min(a.left, b.left),
        top: a.top,
        width: Math.max(1, Math.abs(b.right - a.left)),
        height: Math.max(1, b.bottom - a.top),
      },
    };
  });
  const [text, setText] = useState(start.text);
  const [href, setHref] = useState(start.href);
  const [error, setError] = useState<string | null>(null);
  const hrefInput = useRef<HTMLInputElement>(null);

  return (
    <Popover.Root open onOpenChange={(open) => (open ? undefined : onClose())}>
      {createPortal(
        <Popover.Anchor asChild>
          <span aria-hidden className="pointer-events-none fixed" style={start.box} />
        </Popover.Anchor>,
        document.body,
      )}
      <Popover.Portal>
        <Popover.Content
          aria-label="Insert link"
          side="bottom"
          align="start"
          sideOffset={6}
          collisionPadding={8}
          className={clsx(floating, "w-80 p-3")}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            hrefInput.current?.focus();
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            onReturn();
          }}
        >
          <form
            className="flex flex-col gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              if (!applyLink(editor, { text, href })) {
                setError("Enter a web address, like example.com.");
                hrefInput.current?.focus();
                return;
              }
              onClose();
            }}
          >
            <Field label="Text">
              {(ids) => (
                <Input
                  id={ids.id}
                  inputSize="sm"
                  value={text}
                  autoComplete="off"
                  onChange={(e) => setText(e.target.value)}
                />
              )}
            </Field>
            <Field label="Link" error={error}>
              {(ids) => (
                <Input
                  ref={hrefInput}
                  id={ids.id}
                  inputSize="sm"
                  aria-describedby={ids.describedBy}
                  aria-invalid={ids.invalid || undefined}
                  value={href}
                  placeholder="Paste or type a link"
                  autoComplete="off"
                  spellCheck={false}
                  onChange={(e) => {
                    setHref(e.target.value);
                    setError(null);
                  }}
                />
              )}
            </Field>
            <div className="flex items-center justify-end gap-2">
              {start.existing ? (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    removeLink(editor);
                    onClose();
                  }}
                >
                  Remove link
                </Button>
              ) : null}
              <Button type="submit" size="sm" variant="primary">
                Apply
              </Button>
            </div>
          </form>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
