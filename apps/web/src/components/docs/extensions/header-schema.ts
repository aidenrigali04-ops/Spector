import type { Platform, ShortcutId } from "@spector/core/docs";
import { Extension, Node, type Extensions } from "@tiptap/core";
import TextAlign from "@tiptap/extension-text-align";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import StarterKit from "@tiptap/starter-kit";
import { PAGE_FIELD } from "../doc-page";
import { NotesLeftOut } from "./footnote";
import { PastePlain } from "./paste-plain";
import { DocShortcuts } from "./shortcuts";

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

const HEADER_EXTENSIONS: Extensions = [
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
  NotesLeftOut,
];

/**
 * The browser's own undo and redo, asked for from its Edit menu: the document's instead. Left to the
 * browser, it would take back its own record of the typing here, past the document's history, and
 * what it did to the header's text would be saved.
 */
export const BrowsersUndo = Extension.create<{ run: (id: ShortcutId) => boolean }>({
  name: "browsersUndo",
  addOptions() {
    return { run: () => false };
  },
  addProseMirrorPlugins() {
    const ids: Record<string, ShortcutId> = { historyUndo: "undo", historyRedo: "redo" };
    return [
      new Plugin({
        key: new PluginKey("browsersUndo"),
        props: {
          handleDOMEvents: {
            beforeinput: (_view, event) => {
              const id = ids[event.inputType];
              if (!id) return false;
              event.preventDefault();
              this.options.run(id);
              return true;
            },
          },
        },
      }),
    ];
  },
});

export interface HeaderExtensionsOptions {
  platform: Platform;
  /** Runs a command for its key; false when the key is the browser's. */
  run: (id: ShortcutId) => boolean;
  /** ⌘⇧V, and the browser refused the clipboard to the page. */
  refused: () => void;
}

/** A header's editor, all of it: what it holds, its keys, undo and Paste without formatting. */
export function headerExtensions({ platform, run, refused }: HeaderExtensionsOptions): Extensions {
  return [
    ...HEADER_EXTENSIONS,
    DocShortcuts.configure({ platform, run }),
    BrowsersUndo.configure({ run }),
    PastePlain.configure({ platform, refused }),
  ];
}
