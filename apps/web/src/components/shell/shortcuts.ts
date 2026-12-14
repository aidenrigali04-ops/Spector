/*
 * Every keyboard shortcut, as the Keyboard shortcuts sheet (?) shows it. A key added to a page is added here, so
 * the sheet says what the keys do. Keys are written as on a Mac (⌘, ⇧); the sheet names them as this computer does.
 */

export interface Shortcut {
  /** Each way to press it, key by key: [["J"], ["↓"]] is J or ↓; [["⌘", "K"]] is ⌘ and K together. */
  keys: string[][];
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
    title: "Calendar",
    where: (path) => path === "/calendar",
    items: [
      { keys: [["T"]], does: "Today" },
      { keys: [["J"], ["→"]], does: "Next week" },
      { keys: [["K"], ["←"]], does: "Previous week" },
    ],
  },
];

/** The page's own group first, then Anywhere, then the rest as listed. */
export function shortcutGroupsFor(path: string): ShortcutGroup[] {
  const [anywhere, ...rest] = SHORTCUTS;
  const own = rest.filter((g) => g.where(path));
  return [...own, anywhere!, ...rest.filter((g) => !own.includes(g))];
}

const OFF_MAC: Record<string, string> = { "⌘": "Ctrl", "⇧": "Shift", "⌥": "Alt" };

/** A key as this computer names it. */
export function keyName(key: string, mac: boolean): string {
  return mac ? key : (OFF_MAC[key] ?? key);
}
