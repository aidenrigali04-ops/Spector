import { Extension, Node, type Extensions } from "@tiptap/core";
import TextAlign from "@tiptap/extension-text-align";
import StarterKit from "@tiptap/starter-kit";
import { PAGE_FIELD } from "../doc-page";

/*
 * What a header or footer may hold (Task 16), as its own editor's schema: paragraphs, aligned left,
 * centre or right, of text in bold, italic, underline and links, and the page number and page count
 * fields, which the body's schema doesn't have. No lists, tables or images. The same list as
 * @spector/core's parseHeaderFooter. It has no history of its own: its changes are the document's
 * (extensions/header-footer.ts).
 */

/** A page field: an empty element the page draws its number in (PAGE_FIELD), never text. */
const pageField = (name: keyof typeof PAGE_FIELD) =>
  Node.create({
    name,
    group: "inline",
    inline: true,
    atom: true,
    selectable: false,
    parseHTML: () => [{ tag: `span[data-page-field="${name}"]` }],
    renderHTML: () => ["span", { "data-page-field": name, class: PAGE_FIELD[name] }],
  });

const HeaderDocument = Node.create({ name: "doc", topNode: true, content: "paragraph+" });

/** A header's lines are paragraphs: ⇧Enter makes one too, there being no line break. */
const HeaderLines = Extension.create({
  name: "headerLines",
  addKeyboardShortcuts() {
    return { "Shift-Enter": () => this.editor.commands.splitBlock() };
  },
});

export const HEADER_EXTENSIONS: Extensions = [
  StarterKit.configure({
    document: false,
    heading: false,
    blockquote: false,
    bulletList: false,
    orderedList: false,
    listItem: false,
    listKeymap: false,
    codeBlock: false,
    code: false,
    horizontalRule: false,
    strike: false,
    hardBreak: false,
    undoRedo: false,
    dropcursor: false,
    gapcursor: false,
    trailingNode: false,
    link: { openOnClick: false, autolink: true, defaultProtocol: "https" },
  }),
  HeaderDocument,
  TextAlign.configure({ types: ["paragraph"], alignments: ["left", "center", "right"] }),
  pageField("pageNumber"),
  pageField("pageCount"),
  HeaderLines,
];
