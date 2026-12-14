import { matchShortcut, type Platform, type ShortcutId } from "@spector/core/docs";
import { Extension, type Editor } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";

/*
 * The editor's keys, from the one table in @spector/core: a key press the table names runs that
 * command, before Tiptap's own keymaps, so the toolbar's tooltips, the menus and the keys never
 * disagree. The browser's own keys (⌘C, ⌘X, ⌘V, ⌘⇧V, ⌘A) pass on to the browser and ProseMirror's
 * clipboard handling (commands.ts `runFromKeys`). One the editor ran stops there: inside the document
 * the editor's meaning wins, so the app's own ⌘K (search) and ⌘. (preview) don't also see it, nor the
 * browser's ⌘F or ⌘O. A document that can't be edited still hears the keys of the commands that don't
 * change it (Find, Word count, Print): ProseMirror gives a read-only view's keys to no keymap, so
 * they're read here.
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
    const handle = (event: KeyboardEvent): boolean => {
      if (event.isComposing) return false;
      const id = matchShortcut(event, this.options.platform);
      if (!id || !this.options.run(id, this.editor)) return false;
      event.stopPropagation();
      return true;
    };
    return [
      new Plugin({
        key: new PluginKey("docShortcuts"),
        props: {
          handleKeyDown: (_view, event) => handle(event),
          handleDOMEvents: {
            keydown: (view, event) => {
              if (view.editable || !handle(event)) return false;
              event.preventDefault();
              return true;
            },
          },
        },
      }),
    ];
  },
});
