import type { DocJSON } from "@spector/core/docs";
import { Extension, type Editor } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import { asItIs } from "./suggestions";

/*
 * The document's own settings, kept on its top node (`doc.attrs`) and saved with its content: how its
 * headings are numbered (`headingNumbering`, a scheme or null), its paragraph styles (`styles`,
 * extensions/styles.ts; null draws Spector's), and its headers and footers (`header`, `footer`,
 * `firstHeader`, `firstFooter`, each a small document or null, and `differentFirstPage`;
 * header-footer.tsx), and the language it was translated into (`language`, core docs/translate.ts; null for
 * one nobody translated). Later settings join them here (DOC_ATTRIBUTES). Each one changes by a
 * doc-attribute step, so it's one undo step like any other change. Tiptap's setContent replaces the
 * content and keeps the old settings, so text opened or shown again goes in with replaceDocument,
 * which brings its settings with it.
 *
 * ProseMirror draws the whole text again when the top node's attributes change (prosemirror-view
 * 1.44: the top node's view can't take a node whose attributes differ, so it's made again, every
 * block's DOM with it): about a second on a 300-page document, for each key typed in a header. None of
 * these settings is drawn by the top node itself (each is `rendered: false`; the editor's element takes
 * its attributes from the `attributes` prop), so the top node's view takes the new node as it is, its
 * children updated as for any other change, and the blocks keep their DOM (keepTextOnSettings).
 */

/** Each setting of the document, with its value when the content has none. */
export const DOC_ATTRIBUTES = {
  headingNumbering: null,
  styles: null,
  header: null,
  footer: null,
  firstHeader: null,
  firstFooter: null,
  differentFirstPage: false,
  language: null,
} as const satisfies Record<string, unknown>;

export type DocAttribute = keyof typeof DOC_ATTRIBUTES;

/** The settings a header or footer is: changing one redraws the pages' headers, never the text. */
export const HEADER_FOOTER_SETTINGS: ReadonlySet<string> = new Set<DocAttribute>([
  "header",
  "footer",
  "firstHeader",
  "firstFooter",
  "differentFirstPage",
]);

/** The parts of prosemirror-view's own view of the top node that keepTextOnSettings uses. */
interface TopNodeView {
  node: ProseMirrorNode;
  damage: number;
  update: (...args: [ProseMirrorNode, unknown, unknown, EditorView, number]) => boolean;
  updateInner: (...args: [ProseMirrorNode, unknown, unknown, EditorView, number]) => void;
  keepsText?: true;
}

/** Structural damage (prosemirror-view's Damage.Structure): that view is drawn again whatever. */
const STRUCTURE_DAMAGE = 4;

/**
 * The top node's view takes a node whose settings changed, its blocks' DOM kept. Only where the view
 * is as this was written for, its mark of damage included (without it a text that must be redrawn
 * would be kept): otherwise ProseMirror redraws, as it would anyway.
 */
export function keepTextOnSettings(view: EditorView): boolean {
  const top = (view as unknown as { docView?: Partial<TopNodeView> }).docView;
  if (!top || top.keepsText) return Boolean(top);
  if (
    !top.node ||
    typeof top.damage !== "number" ||
    typeof top.update !== "function" ||
    typeof top.updateInner !== "function"
  )
    return false;
  const update = top.update;
  const desc = top as TopNodeView;
  desc.update = function (this: TopNodeView, node, outer, inner, editorView, pos) {
    if (
      pos === -1 &&
      node.type === this.node.type &&
      !node.sameMarkup(this.node) &&
      !(this.damage & STRUCTURE_DAMAGE)
    ) {
      this.updateInner(node, outer, inner, editorView, pos);
      return true;
    }
    return update.call(this, node, outer, inner, editorView, pos);
  };
  desc.keepsText = true;
  return true;
}

const keepTextKey = new PluginKey("spector:docs:keep-text");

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

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: keepTextKey,
        // ProseMirror makes its view of the top node again now and then (new node views): each time.
        view: (view) => {
          keepTextOnSettings(view);
          return { update: (next) => void keepTextOnSettings(next) };
        },
      }),
    ];
  },
});

/** Sets one of the document's settings, as one undo step; false when it already has that value. */
export function setDocAttribute(editor: Editor, name: DocAttribute, value: unknown): boolean {
  if (editor.state.doc.attrs[name] === value) return false;
  editor.view.dispatch(editor.state.tr.setDocAttribute(name, value));
  return true;
}

/**
 * Whether the editor can show this text whole: false when it holds a node or mark this build doesn't have (a newer
 * build saved it), which Tiptap would otherwise answer with an empty document.
 */
export function canShow(editor: Editor, content: DocJSON): boolean {
  try {
    editor.schema.nodeFromJSON(content);
    return true;
  } catch {
    return false;
  }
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
      // Newer text, or text kept, put in as it is: never a suggestion, in Suggesting mode too.
      asItIs(tr);
      for (const [name, fallback] of Object.entries(DOC_ATTRIBUTES)) {
        const value = content.attrs?.[name] ?? fallback;
        if (tr.doc.attrs[name] !== value) tr.setDocAttribute(name, value);
      }
      return true;
    })
    .run();
}
