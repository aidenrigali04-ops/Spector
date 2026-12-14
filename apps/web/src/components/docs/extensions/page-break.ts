import { canInsertNode, isNodeSelection, Node } from "@tiptap/core";
import { NodeSelection, TextSelection } from "@tiptap/pm/state";

/*
 * Insert > Page break (⌘Enter): a block atom, `pageBreak`, that holds no text, so the body text,
 * search and find read nothing for it (find's lines are the text blocks on either side, never
 * joined across it). On the paged view it pushes what follows to the next page: page-break-fill.ts
 * sizes it to the rest of its page. In Pageless, or a window too narrow for the whole page, it's a
 * dashed rule; printed, the page breaks there (`break-after: page`). Copied, it's an empty div that
 * a Docs document reads back as one.
 */

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    pageBreak: {
      /** A page break at the selection, the caret on the line after it. */
      setPageBreak: () => ReturnType;
    };
  }
}

/** Set on the transaction that put a page break in: the caret follows it to the next page. */
export const PAGE_BREAK_INSERTED = "docPageBreakInserted";

export const PageBreak = Node.create({
  name: "pageBreak",
  group: "block",
  atom: true,
  selectable: true,
  draggable: false,

  parseHTML() {
    return [{ tag: "div[data-page-break]" }];
  },

  renderHTML() {
    return ["div", { "data-page-break": "", style: "break-after: page" }];
  },

  renderText() {
    return "";
  },

  addNodeView() {
    return () => {
      const dom = document.createElement("div");
      dom.dataset.pageBreak = "";
      dom.contentEditable = "false";
      dom.setAttribute("role", "separator");
      dom.setAttribute("aria-label", "Page break");
      // Its height is set as the page lays out (page-break-fill.ts): not a change to the document.
      return { dom, ignoreMutation: () => true };
    };
  },

  addCommands() {
    return {
      setPageBreak:
        () =>
        ({ chain, state }) => {
          if (!canInsertNode(state, state.schema.nodes[this.name]!)) return false;
          const { selection } = state;
          const insert = chain();
          if (isNodeSelection(selection))
            insert.insertContentAt(selection.$to.pos, { type: this.name });
          else insert.insertContent({ type: this.name });
          return (
            insert
              // The caret goes to the line after the break, made when there's none, as after a
              // horizontal line.
              .command(({ tr, dispatch }) => {
                if (!dispatch) return true;
                const { $to } = tr.selection;
                if ($to.nodeAfter?.isTextblock)
                  tr.setSelection(TextSelection.create(tr.doc, $to.pos + 1));
                else if ($to.nodeAfter?.isBlock)
                  tr.setSelection(NodeSelection.create(tr.doc, $to.pos));
                else if ($to.nodeAfter) tr.setSelection(TextSelection.create(tr.doc, $to.pos));
                else {
                  const paragraph = state.schema.nodes.paragraph!.create();
                  tr.insert($to.end(), paragraph);
                  tr.setSelection(TextSelection.create(tr.doc, $to.end() + 1));
                }
                tr.setMeta(PAGE_BREAK_INSERTED, true);
                return true;
              })
              .run()
          );
        },
    };
  },
});
