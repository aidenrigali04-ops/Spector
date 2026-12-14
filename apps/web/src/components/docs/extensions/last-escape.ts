import { Extension } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";

/*
 * Escape in the text that nothing in the editor wanted (the @ menu and paint format take theirs
 * first): the page's, to leave full screen. ProseMirror cancels every Escape's default, so a window
 * listener can't tell one the editor used from one it didn't; this runs after every other key
 * handler instead.
 */

export interface LastEscapeOptions {
  /** True when the page used the Escape. */
  run: () => boolean;
}

export const LastEscape = Extension.create<LastEscapeOptions>({
  name: "lastEscape",
  // After every keymap and plugin (Tiptap's default priority is 100; it reads 0 as no priority).
  priority: 1,

  addOptions() {
    return { run: () => false };
  },

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey("lastEscape"),
        props: {
          handleKeyDown: (_view, event) => {
            if (event.key !== "Escape" || event.isComposing || !this.options.run()) return false;
            event.stopPropagation();
            return true;
          },
        },
      }),
    ];
  },
});
