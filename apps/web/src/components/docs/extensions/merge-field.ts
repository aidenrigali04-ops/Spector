import {
  MERGE_FIELD,
  MERGE_FIELD_KEY,
  MERGE_FIELDS,
  mergeFieldLabel,
  mergeFieldText,
} from "@spector/core/docs";
import { mergeAttributes, Node } from "@tiptap/core";

/*
 * Merge fields (Slice 6): `[Client name]` and the rest, an inline atom keyed as the Agreements' variables are
 * (packages/core/src/docs/merge-fields.ts). A document made from a template has the fields the client and matter
 * fill replaced by their values on the server; the rest stay fields, shown as chips, for the writer to type over.
 */

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    mergeField: {
      /** Puts a field at the selection, as Insert > Merge field does. */
      insertMergeField: (key: string) => ReturnType;
    };
  }
}

const RECORD = new Set(MERGE_FIELDS.filter((f) => f.fromRecord).map((f) => f.key));

/** What the chip says when it's pointed at, and what a screen reader reads beside its name. */
export const mergeFieldHint = (key: string): string =>
  RECORD.has(key)
    ? `Merge field: ${mergeFieldLabel(key)}. A document made from this template fills it in from the client and matter.`
    : `Merge field: ${mergeFieldLabel(key)}. Type over it to fill it in.`;

const CHIP = "rounded-[3px] bg-cta-soft px-0.5 text-cta-ink [.ProseMirror-selectednode]:ring-2 [.ProseMirror-selectednode]:ring-ring";

export const MergeField = Node.create({
  name: MERGE_FIELD,
  group: "inline",
  inline: true,
  atom: true,
  selectable: true,
  draggable: false,

  addAttributes() {
    return {
      key: {
        default: "",
        parseHTML: (el) => el.getAttribute("data-merge-field") ?? "",
        renderHTML: (attrs) => ({ "data-merge-field": attrs.key }),
      },
    };
  },

  parseHTML() {
    return [{ tag: "span[data-merge-field]" }];
  },

  renderText: ({ node }) => mergeFieldText(String(node.attrs.key ?? "")),

  renderHTML: ({ node, HTMLAttributes }) => {
    const key = String(node.attrs.key ?? "");
    return [
      "span",
      mergeAttributes(HTMLAttributes, { class: CHIP, title: mergeFieldHint(key), contenteditable: "false" }),
      mergeFieldText(key),
    ];
  },

  addCommands() {
    return {
      insertMergeField:
        (key) =>
        ({ chain }) =>
          MERGE_FIELD_KEY.test(key) && chain().focus().insertContent({ type: MERGE_FIELD, attrs: { key } }).run(),
    };
  },
});
