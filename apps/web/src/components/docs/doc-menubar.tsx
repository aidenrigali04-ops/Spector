"use client";

import {
  ariaKeyShortcuts,
  keysFor,
  matchShortcut,
  menuForKeys,
  MENUS,
  shortcut,
  type Menu,
  type MenuEntry,
  type Platform,
  type ShortcutId,
} from "@spector/core/docs";
import type { Editor } from "@tiptap/react";
import { clsx } from "clsx";
import { Check, ChevronRight } from "lucide-react";
import { Menubar } from "radix-ui";
import { useEffect, useId, useRef, useState } from "react";
import { floating, FOCUS_RING, menuItem, menuSeparator } from "../ui";
import {
  disabledReason,
  isActive,
  isEnabled,
  isShown,
  isToggle,
  runCommand,
  type DocUi,
} from "./commands";
import { MENUBAR } from "./doc-page";
import { usePlatform } from "./platform";

/*
 * Google Docs' menus under the title: File, Edit, View, Insert, Format, Tools and Help, from the
 * menu model in @spector/core (menus.ts). Each item is a command from the one shortcut table, run
 * through runCommand, so a menu does what the toolbar and the keys do and shows the same keys.
 *
 * A WAI-ARIA menubar: one tab stop, ← and → between the menus, ↑ and ↓ along a menu's items, → and
 * Enter into a submenu, a letter to the next item that starts with it, and Escape back to the text.
 * Ctrl+⌥+a menu's letter on a Mac (Alt+ elsewhere) opens it, as in Google Docs; the letters are
 * underlined while the menus are worked from the keyboard. An item that can't run now stays in its
 * place, dimmed but still reached by the arrows (aria-disabled), as the APG asks, with why where
 * there's something to say ("Not in a table", its description); a toggle that's on has its check.
 * An item that isn't this person's to use (Save as the firm's default styles) isn't shown. ⌥/ (Search the menus), ⌘/ (Keyboard shortcuts) and ⌘O (Open) work from anywhere
 * on the page; in the text the editor's own key handler has them first.
 */

/** Keys the whole page hears, not only the text. */
const PAGE_KEYS = new Set<ShortcutId>(["menu_search", "shortcuts", "open", "ask_spector"]);

const ITEM = clsx(menuItem, "pr-3 aria-disabled:cursor-default aria-disabled:text-faint");

export interface DocMenubarProps {
  editor: Editor | null;
  ui: DocUi;
  /** False while it's hidden (full screen): its letters open nothing. */
  active: boolean;
  /** A menu closed and nothing else took the keyboard: back to the text. */
  onReturn: () => void;
  /** What ends the row, on its right (the mode switch). */
  end?: React.ReactNode;
}

export function DocMenubar({ editor, ui, active, onReturn, end }: DocMenubarProps) {
  const platform = usePlatform();
  // The open menu ("" for none), and whether the menus are being worked from the keyboard.
  const [value, setValue] = useState("");
  const [keyboard, setKeyboard] = useState(false);
  const bar = useRef<HTMLDivElement>(null);
  // The click that opened the open menu.
  const openedBy = useRef<Event | null>(null);
  // For the window's key handler and the menus' focus handling, which outlive a render.
  const latest = useRef({ value, keyboard, editor, ui, active, platform });
  useEffect(() => {
    latest.current = { value, keyboard, editor, ui, active, platform };
  });

  const change = (next: string) => {
    latest.current.value = next;
    setValue(next);
    if (!next) setKeyboard(false);
  };
  const byKeyboard = (on: boolean) => {
    latest.current.keyboard = on;
    setKeyboard(on);
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const { active, platform, editor, ui, value } = latest.current;
      if (!active || event.defaultPrevented || event.isComposing) return;
      if ((event.target as HTMLElement | null)?.closest("[role='dialog'], [role='alertdialog']"))
        return;
      const menu = menuForKeys(event, platform);
      if (menu) {
        event.preventDefault();
        latest.current.keyboard = true;
        setKeyboard(true);
        const next = value === menu ? "" : menu;
        latest.current.value = next;
        setValue(next);
        return;
      }
      const id = matchShortcut(event, platform);
      if (id && PAGE_KEYS.has(id) && runCommand(id, editor, ui)) event.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Opened from the keyboard (its letter, or ← and → from the menu beside it), a menu starts on its
  // first item, once Radix has put the keyboard in it.
  useEffect(() => {
    if (!value || !latest.current.keyboard) return;
    const frame = requestAnimationFrame(() => {
      const id = bar.current
        ?.querySelector(`[data-menu="${value}"]`)
        ?.getAttribute("aria-controls");
      const content = id ? document.getElementById(id) : null;
      const now = document.activeElement;
      if (!content || (now && now !== content && content.contains(now))) return;
      content.querySelector<HTMLElement>("[role^='menuitem']")?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [value]);

  /**
   * Closed with nothing else taking the keyboard (a dialog, the title, the link box): back to the
   * text.
   */
  const closeAutoFocus = (event: Event) => {
    event.preventDefault();
    requestAnimationFrame(() => {
      if (latest.current.value) return;
      const now = document.activeElement;
      if (!now || now === document.body || bar.current?.contains(now)) onReturn();
    });
  };

  /**
   * A menu closed as it was opening stays on the page until its animation ends, still listening. It's closed, so
   * nothing outside it counts, and neither does the click that has just opened a menu.
   */
  const interactOutside = (menu: string, event: CustomEvent<{ originalEvent: Event }>) => {
    if (latest.current.value !== menu || event.detail.originalEvent === openedBy.current)
      event.preventDefault();
  };

  const underline = keyboard && value !== "";
  return (
    <div className={MENUBAR}>
      <Menubar.Root
        ref={bar}
        value={value}
        onValueChange={change}
        aria-label="Menus"
        className="flex items-center gap-0.5"
      >
        {MENUS.map((menu) => (
          <Menubar.Menu key={menu.id} value={menu.id}>
            <Menubar.Trigger
              data-menu={menu.id}
              aria-keyshortcuts={
                platform === "mac" ? `Control+Alt+${menu.letter}` : `Alt+${menu.letter}`
              }
              onPointerDown={(e) => {
                byKeyboard(false);
                if (latest.current.value !== menu.id) openedBy.current = e.nativeEvent;
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " " || e.key === "ArrowDown") byKeyboard(true);
              }}
              className={clsx(
                "h-7 rounded-md px-2 text-sm text-ink transition-colors duration-[var(--dur-fast)] select-none",
                "hover:bg-surface data-[highlighted]:bg-surface data-[state=open]:bg-surface-strong",
                FOCUS_RING,
              )}
            >
              <Mnemonic menu={menu} shown={underline} />
            </Menubar.Trigger>
            <Menubar.Portal>
              <Menubar.Content
                align="start"
                sideOffset={2}
                collisionPadding={8}
                className={clsx(floating, "min-w-64")}
                onInteractOutside={(e) => interactOutside(menu.id, e)}
                onCloseAutoFocus={closeAutoFocus}
                onKeyDown={(e) => {
                  // ← and → go to the next menu, which starts on its first item.
                  if (e.key === "ArrowLeft" || e.key === "ArrowRight") byKeyboard(true);
                }}
              >
                <Entries items={menu.items} editor={editor} ui={ui} platform={platform} />
              </Menubar.Content>
            </Menubar.Portal>
          </Menubar.Menu>
        ))}
      </Menubar.Root>
      {end ? <div className="ml-auto flex items-center">{end}</div> : null}
    </div>
  );
}

/** A menu's name with its letter underlined while the menus are worked from the keyboard. */
function Mnemonic({ menu, shown }: { menu: Menu; shown: boolean }) {
  const at = menu.label.toUpperCase().indexOf(menu.letter);
  if (at < 0) return menu.label;
  return (
    <>
      {menu.label.slice(0, at)}
      <span data-mnemonic className={shown ? "underline underline-offset-2" : undefined}>
        {menu.label[at]}
      </span>
      {menu.label.slice(at + 1)}
    </>
  );
}

interface EntriesProps {
  items: readonly MenuEntry[];
  editor: Editor | null;
  ui: DocUi;
  platform: Platform;
}

function Entries({ items, ...rest }: EntriesProps) {
  // A submenu with nothing this person is offered isn't there either.
  const offered = (entry: MenuEntry): boolean =>
    "command" in entry ? isShown(entry.command, rest.ui) : "items" in entry ? entry.items.some((e) => !("separator" in e) && offered(e)) : true;
  // Nor a line with nothing under it.
  const shown = items.filter(offered).filter((entry, i, all) => !("separator" in entry) || i < all.length - 1);
  return shown.map((entry, i) =>
    "separator" in entry ? (
      <Menubar.Separator key={`separator-${i}`} className={menuSeparator} />
    ) : "items" in entry ? (
      <Menubar.Sub key={entry.label}>
        <Menubar.SubTrigger
          textValue={entry.label}
          className={clsx(ITEM, "data-[state=open]:bg-surface")}
        >
          <span aria-hidden className="size-4 shrink-0" />
          <span className="min-w-0 flex-1 truncate">{entry.label}</span>
          <ChevronRight aria-hidden className="ml-6" />
        </Menubar.SubTrigger>
        <Menubar.Portal>
          <Menubar.SubContent
            sideOffset={4}
            alignOffset={-4}
            collisionPadding={8}
            className={clsx(floating, "min-w-56")}
          >
            <Entries items={entry.items} {...rest} />
          </Menubar.SubContent>
        </Menubar.Portal>
      </Menubar.Sub>
    ) : (
      <Item key={entry.command} id={entry.command} {...rest} />
    ),
  );
}

function Item({ id, editor, ui, platform }: { id: ShortcutId } & Omit<EntriesProps, "items">) {
  const { label } = shortcut(id);
  const keys = keysFor(id, platform);
  const enabled = isEnabled(id, editor, ui);
  const reason = enabled ? null : disabledReason(id, editor, ui);
  const reasonId = useId();
  const props = {
    textValue: label,
    "aria-disabled": enabled ? undefined : true,
    "aria-describedby": reason ? reasonId : undefined,
    "aria-keyshortcuts": ariaKeyShortcuts(id, platform),
    "data-command": id,
    className: ITEM,
    // Run inside the click, as the clipboard asks; the menu closes after. An item that can't run
    // now does nothing, and its menu stays open.
    onSelect: (event: Event) => {
      if (!isEnabled(id, editor, ui)) event.preventDefault();
      else runCommand(id, editor, ui);
    },
  };
  const body = (
    <>
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {reason ? (
        // Its description, not its name: the item is still called by its label.
        <span id={reasonId} aria-hidden className="ml-6 shrink-0 text-xs text-faint">
          {reason}
        </span>
      ) : keys ? (
        <span aria-hidden className="ml-6 shrink-0 text-xs text-muted">
          {keys}
        </span>
      ) : null}
    </>
  );
  if (isToggle(id))
    return (
      <Menubar.CheckboxItem {...props} checked={isActive(id, editor, ui)}>
        <span aria-hidden className="inline-flex size-4 shrink-0">
          <Menubar.ItemIndicator>
            <Check className="size-4 text-cta-ink" />
          </Menubar.ItemIndicator>
        </span>
        {body}
      </Menubar.CheckboxItem>
    );
  return (
    <Menubar.Item {...props}>
      <span aria-hidden className="size-4 shrink-0" />
      {body}
    </Menubar.Item>
  );
}
