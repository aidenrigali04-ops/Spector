import type { Editor } from "@tiptap/core";

/*
 * Edit > Cut, Copy, Paste and Paste without formatting, from the menu (their keys are the browser's own,
 * and ProseMirror's clipboard handling takes them). Cut and Copy write the selection as HTML and plain
 * text with the async clipboard, called inside the click as browsers ask; Paste reads it back and hands
 * it to the editor's own paste, so a menu paste is a ⌘V paste. A browser can refuse: each answers
 * "refused", and the page says which keys to use instead, as Google Docs does.
 */

export type ClipboardOutcome = "done" | "refused";

/** Copies the selection, and for Cut takes it out once the clipboard has it. */
export function copySelection(editor: Editor, cut: boolean): Promise<ClipboardOutcome> {
  const { state, view } = editor;
  const { from, to, empty } = state.selection;
  if (empty) return Promise.resolve("done");
  const { dom, text } = view.serializeForClipboard(state.selection.content());
  let written: Promise<void>;
  try {
    written = navigator.clipboard.write([
      new ClipboardItem({
        "text/html": new Blob([dom.innerHTML], { type: "text/html" }),
        "text/plain": new Blob([text], { type: "text/plain" }),
      }),
    ]);
  } catch {
    return Promise.resolve("refused");
  }
  return written.then(
    () => {
      // Taken out only if the text is still as it was copied.
      if (cut && !editor.isDestroyed && editor.isEditable && editor.state.doc === state.doc)
        editor.view.dispatch(editor.state.tr.deleteRange(from, to).setMeta("uiEvent", "cut"));
      return "done" as const;
    },
    () => "refused" as const,
  );
}

/** Pastes the clipboard as ⌘V would: its HTML when it has some, else its text. */
export async function pasteClipboard(editor: Editor): Promise<ClipboardOutcome> {
  let html = "";
  let text = "";
  try {
    for (const item of await navigator.clipboard.read()) {
      if (!html && item.types.includes("text/html"))
        html = await (await item.getType("text/html")).text();
      if (!text && item.types.includes("text/plain"))
        text = await (await item.getType("text/plain")).text();
    }
  } catch {
    return "refused";
  }
  if (editor.isDestroyed || !editor.isEditable || (!html && !text)) return "done";
  // The editor's paste, as the browser's paste event gives it: rules, chips and links included. A
  // browser that can't make one carrying the data (no DataTransfer, or one it drops) gets ProseMirror's
  // paste of the same HTML or text instead.
  let event: ClipboardEvent | null = null;
  try {
    const data = new DataTransfer();
    if (html) data.setData("text/html", html);
    if (text) data.setData("text/plain", text);
    event = new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true });
  } catch {
    event = null;
  }
  if (event?.clipboardData) editor.view.dom.dispatchEvent(event);
  else if (html) editor.view.pasteHTML(html);
  else editor.view.pasteText(text);
  return "done";
}

/** Paste without formatting: the clipboard's text, with no marks (extensions/paste-plain.ts). */
export async function pastePlainClipboard(editor: Editor): Promise<ClipboardOutcome> {
  let text: string;
  try {
    text = await navigator.clipboard.readText();
  } catch {
    return "refused";
  }
  if (text && !editor.isDestroyed && editor.isEditable) editor.view.pasteText(text);
  return "done";
}
