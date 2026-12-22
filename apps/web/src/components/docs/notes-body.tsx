"use client";

import Highlight from "@tiptap/extension-highlight";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import { EditorContent, useEditor, useEditorState, type Editor, type JSONContent } from "@tiptap/react";
import { useEffect, useRef } from "react";
import { cn } from "@/lib/cn";
import { bodyKit } from "./extensions/footnote";
import { SuggestionMarks } from "./extensions/suggestions";

/*
 * Notes in the Docs editor, without a document around them (agreed with M4, 2026-12-22): Meetings' notepad (M7
 * redesign R2) writes in the same editor as Docs, so moving notes to a document loses nothing. It's the editor's
 * text alone: paragraphs, headings 1 to 3, lists, checklists, bold, italic, underline, strike, links and highlight.
 * No pages, footnotes, images, tables, suggestions or table of contents, and no document save: the page that uses
 * it keeps what it writes. It imports only from ./extensions, never doc-body.tsx, so Docs' editor stays on its own
 * route.
 */

export const NOTES_EXTENSIONS = [
  // Links act as they do in Docs: a click while writing places the caret, and a typed address becomes a link.
  bodyKit({ heading: { levels: [1, 2, 3] }, codeBlock: false, horizontalRule: false, link: { openOnClick: false, autolink: true, defaultProtocol: "https" } }),
  // bodyKit's lists name Docs' suggestion marks; without the Suggesting extension they stay inert, but the schema needs them.
  ...SuggestionMarks,
  TaskList,
  TaskItem.configure({ nested: true }),
  Highlight,
];

/** Notes' type: Spector's sans at the page's size, headings as quiet section labels, lists and checklists indented. */
const NOTES_TYPE = cn(
  "min-h-[inherit] text-base leading-7 text-ink outline-none",
  "[&_p]:my-0.5 [&_h1]:mt-5 [&_h1]:mb-1 [&_h1]:text-xl [&_h1]:font-semibold",
  "[&_h2]:mt-5 [&_h2]:mb-1 [&_h2]:text-[15px] [&_h2]:font-semibold [&_h2]:text-ink-2 [&_h3]:mt-4 [&_h3]:mb-1 [&_h3]:text-sm [&_h3]:font-semibold",
  "[&_ul]:list-disc [&_ul]:pl-6 [&_ol]:list-decimal [&_ol]:pl-6 [&_li]:my-0.5 [&_a]:text-cta-ink [&_a]:underline [&_mark]:bg-warn-soft [&_mark]:text-ink",
  "[&_ul[data-type=taskList]]:list-none [&_ul[data-type=taskList]]:pl-1 [&_li[data-checked]]:flex [&_li[data-checked]]:items-start [&_li[data-checked]]:gap-2",
  "[&_li[data-checked]>label]:mt-1.5 [&_li[data-checked]>div]:min-w-0 [&_li[data-checked]>div]:flex-1 [&_li[data-checked=true]>div]:text-muted [&_li[data-checked=true]>div]:line-through",
);

export interface NotesBodyProps {
  /** What it opens with: the editor's document, or blocks. Read once; later changes come from typing. */
  content: JSONContent | null;
  /** Each change: the document, and its plain text (lines kept). */
  onChange?: (doc: JSONContent, text: string) => void;
  /** The words selected, trimmed; "" when nothing is. */
  onSelect?: (text: string) => void;
  onBlur?: () => void;
  /** The editor, once it's made: for inserting a template's headings. */
  onReady?: (editor: Editor) => void;
  editable?: boolean;
  /** Its accessible name. */
  label: string;
  /** What an empty editor says, drawn over it. */
  placeholder?: string;
  describedBy?: string;
  className?: string;
}

export function NotesBody({ content, onChange, onSelect, onBlur, onReady, editable = true, label, placeholder, describedBy, className }: NotesBodyProps) {
  // The latest handlers, so the editor (made once) always calls the current ones.
  const handlers = useRef({ onChange, onSelect, onBlur });
  useEffect(() => {
    handlers.current = { onChange, onSelect, onBlur };
  });
  const attributes = (canEdit: boolean) => ({
    role: "textbox",
    "aria-multiline": "true",
    "aria-label": label,
    ...(describedBy ? { "aria-describedby": describedBy } : {}),
    ...(canEdit ? {} : { "aria-readonly": "true" }),
    class: NOTES_TYPE,
  });
  const editor = useEditor({
    extensions: NOTES_EXTENSIONS,
    content: content ?? "",
    editable,
    immediatelyRender: false,
    editorProps: { attributes: attributes(editable) },
    onUpdate: ({ editor: e }) => handlers.current.onChange?.(e.getJSON(), e.getText({ blockSeparator: "\n" })),
    onSelectionUpdate: ({ editor: e }) => {
      const { from, to } = e.state.selection;
      handlers.current.onSelect?.(e.state.doc.textBetween(from, to, " ").trim());
    },
    onBlur: () => handlers.current.onBlur?.(),
  });
  const empty = useEditorState({ editor, selector: (s) => s.editor?.isEmpty ?? true });
  // useEditor reads `editable` once: a page that locks the notes later says so here.
  useEffect(() => {
    if (!editor || editor.isEditable === editable) return;
    editor.setEditable(editable);
    editor.setOptions({ editorProps: { ...editor.options.editorProps, attributes: attributes(editable) } });
    // attributes() reads only props that don't change while the editor lives.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor, editable]);
  useEffect(() => {
    if (editor) onReady?.(editor);
    // onReady is for the editor's first moment only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor]);
  return (
    <div className={cn("relative", className)}>
      {empty && placeholder ? (
        <p aria-hidden className="pointer-events-none absolute inset-x-0 top-0.5 text-base leading-7 text-muted">
          {placeholder}
        </p>
      ) : null}
      <EditorContent editor={editor} className="min-h-[inherit]" />
    </div>
  );
}
