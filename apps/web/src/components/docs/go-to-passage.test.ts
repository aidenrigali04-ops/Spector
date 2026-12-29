// @vitest-environment jsdom
import { passagesOf, type DocJSON } from "@spector/core/docs";
import { Editor, type JSONContent } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { afterEach, describe, expect, it } from "vitest";
import { goToPassage } from "./go-to-passage";

/* Where an answer's link goes: its passage's own words, wherever they are now, and nowhere once they're gone. */

let editor: Editor | null = null;
afterEach(() => {
  editor?.destroy();
  editor = null;
  document.body.innerHTML = "";
});

const p = (...texts: string[]): JSONContent => ({ type: "paragraph", content: texts.map((text) => ({ type: "text", text })) });
function open(...content: JSONContent[]): Editor {
  editor = new Editor({ element: document.body.appendChild(document.createElement("div")), extensions: [StarterKit], content: { type: "doc", content } });
  return editor;
}
const passage = (e: Editor, words: string) => passagesOf(e.getJSON() as DocJSON).find((x) => x.text.includes(words))!;
const selected = (e: Editor) => e.state.doc.textBetween(e.state.selection.from, e.state.selection.to);

describe("going to a passage", () => {
  it("selects its words, in a list too, and puts the keyboard in the text", () => {
    const e = open(p("The parties agree."), { type: "bulletList", content: [{ type: "listItem", content: [p("Rent is $14,800.")] }] });
    expect(goToPassage(e, passage(e, "Rent"))).toBe(true);
    expect(selected(e)).toBe("Rent is $14,800.");
    expect(document.activeElement).toBe(e.view.dom);
    // At once, not when the editor next catches up: what's typed now goes there.
    expect(document.getSelection()!.toString()).toBe("Rent is $14,800.");
  });

  it("finds it after an edit above it, and says when its words were changed", () => {
    const e = open(p("The parties agree."), p("Rent is $14,800."));
    const link = passage(e, "Rent");
    e.commands.insertContentAt(0, { type: "paragraph", content: [{ type: "text", text: "New first line." }] });
    expect(goToPassage(e, link)).toBe(true);
    expect(selected(e)).toBe("Rent is $14,800.");
    e.commands.insertContent("Rent is $15,000.");
    expect(goToPassage(e, link)).toBe(false);
  });
});
