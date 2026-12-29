import { blanksInLine, variableNames } from "@spector/core/agreements";
import type { Editor } from "@tiptap/core";
import { goToSpot } from "../docs/go-to-passage";
import { docOf } from "./rearrange";

/** Selects the blank left in the text, to write over; the start of the text when it's gone. */
export function goToBlank(editor: Editor, blank: string) {
  const names = variableNames(docOf(editor));
  let spot: { from: number; to: number } | null = null;
  editor.state.doc.descendants((n, pos) => {
    if (spot || !n.isTextblock) return !spot;
    const found = blanksInLine(n.textBetween(0, n.content.size, null, " "), names).find((b) => b.asks === blank);
    if (found) spot = { from: pos + 1 + found.from, to: pos + 1 + found.to };
    return false;
  });
  if (spot) goToSpot(editor, spot);
  else editor.commands.focus("start");
}
