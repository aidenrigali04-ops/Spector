import { matchShortcut, type Platform, type ShortcutId } from "@spector/core/docs";
import { Extension, type Editor } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";

/*
 * The editor's keys, from the one table in @spector/core: a key press the table names runs that
 * command, before Tiptap's own keymaps, so the toolbar's tooltips, the menus and the keys never
 * disagree. A command the editor doesn't have yet (Find, before Task 11) passes the key on to the
 * browser. One the editor ran stops there: inside the document the editor's meaning wins, so the
 * app's own ⌘K (search) and ⌘. (preview) don't also see it.
 */

export interface DocShortcutsOptions {
  platform: Platform;
  /** Runs the command; false when there's nothing to run, so the key goes on. */
  run: (id: ShortcutId, editor: Editor) => boolean;
}

export const DocShortcuts = Extension.create<DocShortcutsOptions>({
  name: "docShortcuts",
  // Before every keymap (Tiptap's default priority is 100; Link's is 1000).
  priority: 1100,

  addOptions() {
    return { platform: "other", run: () => false };
  },

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey("docShortcuts"),
        props: {
          handleKeyDown: (_view, event) => {
            if (event.isComposing) return false;
            const id = matchShortcut(event, this.options.platform);
            if (!id || !this.options.run(id, this.editor)) return false;
            event.stopPropagation();
            return true;
          },
        },
      }),
    ];
  },
});
