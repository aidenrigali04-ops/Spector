import { Extension } from "@tiptap/core";
import type { Node } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";

export interface PageMark {
  id: string;
  text: string;
  kind: "comment" | "suggestion";
}

export const marksKey = new PluginKey<{ marks: PageMark[]; set: DecorationSet }>("demo-marks");

const LOOK: Record<PageMark["kind"], string> = {
  comment: "bg-warn-soft shadow-[inset_0_-2px_0_var(--warn-mark)]",
  suggestion: "bg-cta-soft shadow-[inset_0_-2px_0_var(--cta)]",
};

function draw(doc: Node, marks: PageMark[]): DecorationSet {
  const out: Decoration[] = [];
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    const text = node.textContent;
    for (const m of marks) {
      const at = text.indexOf(m.text);
      if (at >= 0) out.push(Decoration.inline(pos + 1 + at, pos + 1 + at + m.text.length, { class: LOOK[m.kind], "data-mark": m.id }));
    }
    return false;
  });
  return DecorationSet.create(doc, out);
}

/** Highlights the words comments and suggested edits are about, wherever they now stand in the text. */
export const PageMarks = Extension.create({
  name: "demoMarks",
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: marksKey,
        state: {
          init: () => ({ marks: [] as PageMark[], set: DecorationSet.empty }),
          apply(tr, old, _, next) {
            const marks = (tr.getMeta(marksKey) as PageMark[] | undefined) ?? old.marks;
            return marks !== old.marks || tr.docChanged ? { marks, set: draw(next.doc, marks) } : old;
          },
        },
        props: { decorations: (state) => marksKey.getState(state)?.set },
      }),
    ];
  },
});
