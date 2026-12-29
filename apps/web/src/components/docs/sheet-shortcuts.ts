import { SHORTCUTS } from "@spector/core/docs";
import type { ShortcutGroup } from "../shell/shortcuts";

/*
 * A document's keys in the app's Keyboard shortcuts sheet (?), as main's rule asks: a key added to
 * a page is added there. Made from Docs' one shortcut table (every command with keys), so the
 * sheet, the menus, the shortcut list (⌘/) and the editor never disagree. Main's sheet writes keys
 * as on a Mac and names them for this computer (⌘ is Ctrl, ⌥ Alt, ⇧ Shift); where that doesn't give
 * the table's own keys off a Mac (Redo is Ctrl+Y, Strikethrough Alt+Shift+5), the item carries
 * those too. Shown on a document's page only, not the Docs home or the trash.
 */

/** Off in places, and this sheet can't tell where: the shortcut list (⌘/) has it where it's on. */
const SWITCHED = new Set<string>(["ask_spector"]);

const MAC_MODIFIERS = new Set(["⌘", "⌃", "⌥", "⇧"]);
/** What main's sheet calls each Mac modifier off a Mac (shell/shortcuts.ts keyName). */
const OFF_MAC: Record<string, string> = { "⌘": "Ctrl", "⇧": "Shift", "⌥": "Alt" };

/** "⌘⇧7" key by key: ["⌘", "⇧", "7"]; "⌘Enter" is ["⌘", "Enter"]. */
function macKeys(keys: string): string[] {
  const split: string[] = [];
  let rest = keys;
  while (rest && MAC_MODIFIERS.has(rest[0]!)) {
    split.push(rest[0]!);
    rest = rest.slice(1);
  }
  return rest ? [...split, rest] : split;
}

/** A document's page: /docs/<id>, not the home (/docs) or the trash (/docs/trash). */
const DOCUMENT_PAGE = /^\/docs\/(?!trash$)[^/]+$/;

export const DOCUMENT_SHORTCUTS: ShortcutGroup = {
  title: "Documents",
  where: (path) => DOCUMENT_PAGE.test(path),
  items: SHORTCUTS.flatMap((s) => {
    if (!s.keys || SWITCHED.has(s.id)) return [];
    const keys = macKeys(s.keys.mac);
    const other = s.keys.other.split("+");
    const renamed = keys.map((key) => OFF_MAC[key] ?? key);
    const same = renamed.join("+") === other.join("+");
    return [{ keys: [keys], does: s.label, ...(same ? {} : { other: [other] }) }];
  }),
};
