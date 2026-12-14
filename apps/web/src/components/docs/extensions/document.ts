import type { DocJSON } from "@spector/core/docs";
import { Extension, type Editor } from "@tiptap/core";

/*
 * The document's own settings, kept on its top node (`doc.attrs`) and saved with its content: how its
 * headings are numbered (`headingNumbering`, a scheme or null) and its paragraph styles (`styles`,
 * extensions/styles.ts; null draws Spector's). Later settings join them here (DOC_ATTRIBUTES). Each
 * one changes by a doc-attribute step, so it's one undo step like any other
 * change. Tiptap's setContent replaces the content and keeps the old settings, so text opened or
 * shown again goes in with replaceDocument, which brings its settings with it.
 */

/** Each setting of the document, with its value when the content has none. */
export const DOC_ATTRIBUTES = { headingNumbering: null, styles: null } as const satisfies Record<
  string,
  unknown
>;

export type DocAttribute = keyof typeof DOC_ATTRIBUTES;

export const DocumentAttributes = Extension.create({
  name: "documentAttributes",

  addGlobalAttributes() {
    const attributes = Object.fromEntries(
      Object.entries(DOC_ATTRIBUTES).map(([name, value]) => [
        name,
        { default: value, rendered: false },
      ]),
    );
    return [{ types: ["doc"], attributes }];
  },
});

/** Sets one of the document's settings, as one undo step; false when it already has that value. */
export function setDocAttribute(editor: Editor, name: DocAttribute, value: unknown): boolean {
  if (editor.state.doc.attrs[name] === value) return false;
  editor.view.dispatch(editor.state.tr.setDocAttribute(name, value));
  return true;
}

/** Puts this text in place of the editor's, with its settings, in one transaction. */
export function replaceDocument(
  editor: Editor,
  content: DocJSON,
  { emitUpdate }: { emitUpdate: boolean },
): boolean {
  return editor
    .chain()
    .setContent(content, { emitUpdate })
    .command(({ tr }) => {
      for (const [name, fallback] of Object.entries(DOC_ATTRIBUTES)) {
        const value = content.attrs?.[name] ?? fallback;
        if (tr.doc.attrs[name] !== value) tr.setDocAttribute(name, value);
      }
      return true;
    })
    .run();
}
