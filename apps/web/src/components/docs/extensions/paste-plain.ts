import { matchShortcut, type Platform } from "@spector/core/docs";
import { Extension } from "@tiptap/core";
import { Fragment, Slice, type Node as ProseMirrorNode } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";

/*
 * Paste without formatting (⌘⇧V, and Edit's item): the clipboard's text as plain paragraphs with no
 * marks at all, neither the copied text's nor the caret's, as one undo step. ProseMirror reads a
 * paste with Shift held (and `view.pasteText`) as plain text; this takes the marks off what it
 * made, and leaves the paste itself to ProseMirror, which keeps the caret in view. ⌘⇧V is the
 * browser's own key, so the browser pastes; where it doesn't (Safari, which has ⌥⇧⌘V), the text is
 * read from the clipboard instead, and a browser that won't allow that says which keys do
 * (`refused`, as Edit's item does).
 *
 * On a phone, where editing is text only (`textOnly`), every paste is this: the clipboard's text, never its
 * formatting, tables or pictures.
 */

/** The same content with no marks on any of it. */
export function withoutMarks(slice: Slice): Slice {
  const strip = (fragment: Fragment): Fragment => {
    const nodes: ProseMirrorNode[] = [];
    fragment.forEach((node) =>
      nodes.push(node.isText ? node.mark([]) : node.copy(strip(node.content))),
    );
    return Fragment.fromArray(nodes);
  };
  return new Slice(strip(slice.content), slice.openStart, slice.openEnd);
}

export interface PastePlainOptions {
  platform: Platform;
  /** ⌘⇧V, and the browser refused the clipboard to the page. */
  refused: () => void;
  /** Whether every paste is only the text, now (on a phone). */
  textOnly: () => boolean;
}

export const PastePlain = Extension.create<PastePlainOptions>({
  name: "pastePlain",

  addOptions() {
    return { platform: "other", refused: () => {}, textOnly: () => false };
  },

  addProseMirrorPlugins() {
    // ⌘⇧V was pressed and the browser hasn't pasted yet.
    let waiting = false;
    return [
      new Plugin({
        key: new PluginKey("pastePlain"),
        props: {
          transformPasted: (slice, _view, plain) => (plain ? withoutMarks(slice) : slice),
          handleDOMEvents: {
            paste: (view, event) => {
              waiting = false;
              if (!this.options.textOnly()) return false;
              // Before any other paste handling (pictures, HTML): only the text goes in, as ⌘⇧V puts it.
              event.preventDefault();
              const text = event.clipboardData?.getData("text/plain");
              if (text && view.editable) view.pasteText(text);
              return true;
            },
          },
          handleKeyDown: (view, event) => {
            if (event.isComposing || matchShortcut(event, this.options.platform) !== "paste_plain")
              return false;
            // A browser that pastes on these keys does so as this key press ends.
            waiting = true;
            setTimeout(() => {
              if (!waiting) return;
              waiting = false;
              const clipboard = navigator.clipboard as Clipboard | undefined;
              if (!clipboard?.readText) return this.options.refused();
              clipboard.readText().then(
                (text) => {
                  if (text && !view.isDestroyed && view.editable) view.pasteText(text);
                },
                () => this.options.refused(),
              );
            }, 0);
            return false;
          },
        },
      }),
    ];
  },
});
