import type { Platform, ShortcutId } from "@spector/core/docs";
import { Extension, Node, type Extensions } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { BrowsersUndo } from "./header-schema";
import { PastePlain } from "./paste-plain";
import { DocShortcuts } from "./shortcuts";
import { SuggestionMarks } from "./suggestions";

/*
 * What a footnote holds (Task 17), as its own editor's schema (footnote-editor.ts): one paragraph of text and line
 * breaks, in bold, italic, underline and links, the same as the footnote node's content in the text's schema. The
 * paragraph is only this editor's: its content is the note's. It has no history of its own: its changes are the
 * document's.
 */

const NoteDocument = Node.create({ name: "doc", topNode: true, content: "paragraph" });

/** Enter is a line break in a note: it's one paragraph. */
const NoteLines = Extension.create({
  name: "noteLines",
  addKeyboardShortcuts() {
    const lineBreak = () => this.editor.commands.setHardBreak();
    return { Enter: lineBreak, "Shift-Enter": lineBreak, "Mod-Enter": () => true };
  },
});

const NOTE_EXTENSIONS: Extensions = [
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
    undoRedo: false,
    dropcursor: false,
    gapcursor: false,
    trailingNode: false,
    hardBreak: { keepMarks: true },
    link: { openOnClick: false, autolink: true, defaultProtocol: "https" },
  }),
  NoteDocument,
  NoteLines,
  // A note's text may hold suggestions: kept as they are while it's edited.
  ...SuggestionMarks,
];

export interface NoteExtensionsOptions {
  platform: Platform;
  /** Runs a command for its key; false when the key is the browser's. */
  run: (id: ShortcutId) => boolean;
  /** ⌘⇧V, and the browser refused the clipboard to the page. */
  refused: () => void;
}

/** A note's editor, all of it: what it holds, its keys, undo and Paste without formatting. */
export function noteExtensions({ platform, run, refused }: NoteExtensionsOptions): Extensions {
  return [
    ...NOTE_EXTENSIONS,
    DocShortcuts.configure({ platform, run }),
    BrowsersUndo.configure({ run }),
    PastePlain.configure({ platform, refused }),
  ];
}
