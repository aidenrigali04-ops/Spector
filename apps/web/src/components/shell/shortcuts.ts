/*
 * Every keyboard shortcut, as the Keyboard shortcuts sheet (?) shows it. A key added to a page is added here, so
 * the sheet says what the keys do. Keys are written as on a Mac (⌘, ⇧); the sheet names them as this computer does.
 */

import { DOCUMENT_SHORTCUTS } from "../docs/sheet-shortcuts";

export interface Shortcut {
  /** Each way to press it, key by key: [["J"], ["↓"]] is J or ↓; [["⌘", "K"]] is ⌘ and K together. */
  keys: string[][];
  /** Off a Mac, when it isn't `keys` with each key renamed (a document's Redo is Ctrl+Y). */
  other?: string[][];
  does: string;
}

export interface ShortcutGroup {
  title: string;
  /** The pages it's for, by their path; the sheet puts the page's own group first. */
  where: (path: string) => boolean;
  items: Shortcut[];
}

const LISTS = new Set(["/clients", "/clients/people"]);

export const SHORTCUTS: ShortcutGroup[] = [
  {
    title: "Anywhere",
    where: () => true,
    items: [
      { keys: [["⌘", "K"]], does: "Search Spector" },
      { keys: [["⌘", "⇧", "O"]], does: "Start a new chat" },
      { keys: [["/"]], does: "Search the list, or write to Spector" },
      { keys: [["⌘", "."]], does: "Show or hide the preview" },
      { keys: [["Esc"]], does: "Close the preview" },
      { keys: [["Z"]], does: "Undo, while its message shows" },
      { keys: [["?"]], does: "Show these shortcuts" },
    ],
  },
  {
    title: "Lists",
    where: (path) => LISTS.has(path),
    items: [
      { keys: [["J"], ["↓"]], does: "Next row" },
      { keys: [["K"], ["↑"]], does: "Previous row" },
      { keys: [["Enter"]], does: "Open the record" },
      { keys: [["Space"]], does: "Preview the record" },
      { keys: [["X"]], does: "Select the row" },
      { keys: [["Esc"]], does: "Clear the selection" },
    ],
  },
  {
    title: "Board",
    where: (path) => path === "/matters",
    items: [
      { keys: [["↑"], ["↓"]], does: "Next or previous matter in a stage" },
      { keys: [["←"], ["→"]], does: "The nearest matter in the stage beside" },
      { keys: [["Home"], ["End"]], does: "First or last matter in a stage" },
      { keys: [["Space"]], does: "Preview the matter" },
      { keys: [["M"]], does: "Move the matter to a stage" },
      { keys: [["⇧", "←"], ["⇧", "→"]], does: "Move the matter one stage" },
    ],
  },
  {
    title: "Agreement",
    where: (path) => /^\/agreements\/(templates\/)?[^/]+$/.test(path) && !/^\/agreements\/(templates|clauses|outbox|reports)$/.test(path),
    items: [
      { keys: [["⌘", "J"]], does: "Open or close Spector beside an agreement" },
      { keys: [["⌥", "⇧", "↑"], ["⌥", "⇧", "↓"]], does: "Move the section or block up or down" },
      { keys: [["⇧", "Tab"]], does: "From the text to its grip" },
      { keys: [["⌘", "S"]], does: "Save a draft now" },
    ],
  },
  {
    title: "Calendar",
    where: (path) => path === "/calendar",
    items: [
      { keys: [["T"]], does: "Today" },
      { keys: [["J"], ["→"]], does: "The next day, week or month" },
      { keys: [["K"], ["←"]], does: "The one before" },
      { keys: [["D"]], does: "Day" },
      { keys: [["W"]], does: "Week" },
      { keys: [["M"]], does: "Month" },
      { keys: [["Y"]], does: "Year" },
      { keys: [["A"]], does: "Schedule" },
      { keys: [["X"]], does: "4 days, or 3 on a phone" },
      { keys: [["/"]], does: "Search the calendar" },
      { keys: [["C"]], does: "New event" },
      { keys: [["E"]], does: "Edit the open event" },
      { keys: [["Delete"]], does: "Delete the open event" },
      { keys: [["Esc"]], does: "Close the event, or drop a drag" },
    ],
  },
  {
    title: "Calendar search",
    where: (path) => path === "/calendar/search",
    items: [
      { keys: [["/"]], does: "Type a search" },
      { keys: [["↓"], ["↑"]], does: "Next or previous result" },
      { keys: [["Enter"]], does: "Open the result on the calendar" },
      { keys: [["Esc"]], does: "Back to the field, clear it, then the calendar" },
    ],
  },
];

const MESSAGES: ShortcutGroup = {
  title: "Messages",
  where: (path) => path === "/messages" || path.startsWith("/messages/"),
  items: [
    { keys: [["⌘", "K"]], does: "Go to a conversation or a person" },
    { keys: [["⌘", "G"]], does: "Search Messages" },
    { keys: [["⌘", "N"]], does: "New message" },
    { keys: [["⌥", "↑"], ["⌥", "↓"]], does: "The conversation above or below" },
    { keys: [["⌥", "⇧", "↑"], ["⌥", "⇧", "↓"]], does: "The unread conversation above or below" },
    { keys: [["⌘", "⇧", "A"]], does: "Unreads" },
    { keys: [["⌘", "⇧", "K"]], does: "Direct messages" },
    { keys: [["⌘", "⇧", "T"]], does: "Threads" },
    { keys: [["⌘", "⇧", "M"]], does: "Activity" },
    { keys: [["⌘", "⇧", "L"]], does: "Channels" },
    { keys: [["⌘", "⇧", "I"]], does: "Open or close the conversation’s details" },
    { keys: [["⌘", "."]], does: "Close the thread, or open it again" },
    { keys: [["Esc"]], does: "Close the thread, or mark the conversation read" },
    { keys: [["⇧", "Esc"]], does: "Mark everything as read" },
    { keys: [["⇧", "F10"]], does: "From a conversation in the sidebar, its menu" },
    { keys: [["↑"], ["↓"]], does: "From a message, the one before or after it" },
    { keys: [["⌥", "Click"]], does: "Mark unread from a message" },
    { keys: [["↑"]], does: "From an empty field, edit your last message" },
    { keys: [["Enter"]], does: "Send" },
    { keys: [["⇧", "Enter"]], does: "A new line" },
    { keys: [["@"], ["#"], [":"]], does: "Name a person or a record, a channel, or an emoji" },
    { keys: [["/"]], does: "At the start of a message, a command" },
    { keys: [["⌘", "U"]], does: "Attach files" },
    { keys: [["⌘", "B"]], does: "Bold" },
    { keys: [["⌘", "I"]], does: "Italic" },
    { keys: [["⌘", "⇧", "X"]], does: "Strikethrough" },
    { keys: [["⌘", "⇧", "C"]], does: "Code" },
    { keys: [["⌘", "⌥", "⇧", "C"]], does: "Code block" },
    { keys: [["⌘", "⇧", "U"]], does: "Link" },
    { keys: [["⌘", "⇧", "7"]], does: "Numbered list" },
    { keys: [["⌘", "⇧", "8"]], does: "Bulleted list" },
    { keys: [["⌘", "⇧", "9"]], does: "Quote" },
    { keys: [["⌘", "/"]], does: "Show these shortcuts while you write" },
  ],
};

/** Groups shown on their own pages only, never with the rest: a document's keys (Docs' shortcut table) and Messages'. */
const PAGE_ONLY: ShortcutGroup[] = [DOCUMENT_SHORTCUTS, MESSAGES];

/** The page's own group first, then Anywhere, then the rest as listed. */
export function shortcutGroupsFor(path: string): ShortcutGroup[] {
  const [anywhere, ...rest] = SHORTCUTS;
  const own = [...PAGE_ONLY, ...rest].filter((g) => g.where(path));
  return [...own, anywhere!, ...rest.filter((g) => !own.includes(g))];
}

const OFF_MAC: Record<string, string> = { "⌘": "Ctrl", "⇧": "Shift", "⌥": "Alt" };

/** A key as this computer names it. */
export function keyName(key: string, mac: boolean): string {
  return mac ? key : (OFF_MAC[key] ?? key);
}
