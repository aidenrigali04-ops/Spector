"use client";

import { keysFor, searchMenus, type ShortcutId } from "@spector/core/docs";
import type { Editor } from "@tiptap/react";
import { useState } from "react";
import { Dialog } from "../ui";
import { isEnabled, isShown, type DocUi } from "./commands";
import { usePlatform } from "./platform";
import { SearchList } from "./search-list";

/*
 * Help > Search the menus (⌥/ on a Mac, Alt+/ elsewhere), Google Docs' way to find a command
 * without knowing its menu: every menu command, by its label, with the menus it's under and its
 * keys; Enter runs the current one, as its menu item would. One that can't run now is listed,
 * dimmed; one the menus don't offer this person isn't.
 */

export function MenuSearch({
  open,
  onOpenChange,
  editor,
  ui,
  onRun,
  onCloseAutoFocus,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editor: Editor | null;
  ui: DocUi;
  /** The command picked: the search closes, then it runs. */
  onRun: (id: ShortcutId) => void;
  onCloseAutoFocus: (event: Event) => void;
}) {
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Search the menus"
      width={440}
      onCloseAutoFocus={onCloseAutoFocus}
    >
      {/* A new search each time it opens. */}
      {open ? <Results editor={editor} ui={ui} onRun={onRun} /> : null}
    </Dialog>
  );
}

function Results({
  editor,
  ui,
  onRun,
}: {
  editor: Editor | null;
  ui: DocUi;
  onRun: (id: ShortcutId) => void;
}) {
  const platform = usePlatform();
  const [query, setQuery] = useState("");
  const options = searchMenus(query)
    .filter((r) => isShown(r.id, ui))
    .map((r) => ({
      key: r.id,
      label: r.label,
      detail: r.path.join(" › "),
      aside: keysFor(r.id, platform) ?? undefined,
      disabled: !isEnabled(r.id, editor, ui),
    }));
  return (
    <SearchList
      label="Menu commands"
      placeholder="Search the menus"
      query={query}
      onQuery={setQuery}
      options={options}
      onChoose={(key) => onRun(key as ShortcutId)}
      empty="No menu command has that name."
    />
  );
}
