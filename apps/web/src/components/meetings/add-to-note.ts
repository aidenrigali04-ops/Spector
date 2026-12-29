import type { Editor, JSONContent } from "@tiptap/react";

const words = (doc: Editor["state"]["doc"]) => doc.textBetween(0, doc.content.size, "\n");

/** Puts blocks at the end of a note, in one step to undo, unless the note has those very words already. */
export function addToNote(editor: Editor, blocks: object[]): "added" | "there" {
  const { doc } = editor.state;
  if (words(doc).includes(words(editor.schema.nodeFromJSON({ type: "doc", content: blocks })))) return "there";
  if (editor.isEmpty) editor.chain().setContent({ type: "doc", content: blocks as JSONContent[] }, { emitUpdate: true }).focus("end").run();
  else editor.chain().insertContentAt(doc.content.size, blocks as JSONContent[]).focus("end").run();
  return "added";
}
