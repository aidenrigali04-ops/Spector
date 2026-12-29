import { NEEDED } from "@spector/core/docs";
import type { Editor } from "@tiptap/core";
import { goToSpot } from "../docs/go-to-passage";

/** Selects the blank left in the text, to write over; the start of the text when it's gone. */
export function goToBlank(editor: Editor, blank: string) {
  let spot: { from: number; to: number } | null = null;
  editor.state.doc.descendants((n, pos) => {
    if (spot || !n.isTextblock) return !spot;
    const found = [...n.textBetween(0, n.content.size, null, " ").matchAll(NEEDED)].find((m) => m[1]!.trim() === blank);
    if (found) spot = { from: pos + 1 + found.index, to: pos + 1 + found.index + found[0].length };
    return false;
  });
  if (spot) goToSpot(editor, spot);
  else editor.commands.focus("start");
}
