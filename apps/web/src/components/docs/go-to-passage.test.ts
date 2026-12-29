// @vitest-environment jsdom
import { passagesOf, type DocJSON } from "@spector/core/docs";
import { Editor, type JSONContent } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { afterEach, describe, expect, it } from "vitest";
import { goToPassage, goToSpot, spotsAround, spotsOfPassages, spotsOfTargets } from "./go-to-passage";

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

describe("where something is to be done", () => {
  const at = (e: Editor, spots: { from: number; to: number }[] | null) => spots?.map(({ from, to }) => e.state.doc.textBetween(from, to));

  it("is every passage as it is now, after an edit above them, or nowhere when one was changed", () => {
    const e = open(p("The parties agree."), p("Rent is $14,800."), p("Notice is thirty days."));
    const links = [passage(e, "Rent"), passage(e, "Notice")];
    e.commands.insertContentAt(0, { type: "paragraph", content: [{ type: "text", text: "New first line." }] });
    const spots = spotsOfPassages(e.state.doc, links);
    expect(at(e, spots)).toEqual(["Rent is $14,800.", "Notice is thirty days."]);
    goToSpot(e, { from: spots![0]!.to, to: spots![0]!.to });
    e.commands.insertContent(" Late rent bears interest.");
    expect(e.getText()).toContain("Rent is $14,800. Late rent bears interest.");
    expect(spotsOfPassages(e.state.doc, links)).toBeNull();
    expect(spotsOfPassages(e.state.doc, [])).toEqual([]);
  });

  it("is the whole paragraphs a comment's words are in, and no others", () => {
    const e = open(p("The parties agree."), { type: "bulletList", content: [{ type: "listItem", content: [p("Rent is ", "$14,800.")] }] }, p("Notice is thirty days."));
    const pos = (words: string) => {
      let found = -1;
      e.state.doc.descendants((node, at) => void (node.isText && node.text!.includes(words) && (found = at + node.text!.indexOf(words))));
      return found;
    };
    const rent = pos("14,800");
    expect(at(e, spotsAround(e.state.doc, { from: rent, to: rent + 6 }))).toEqual(["Rent is $14,800."]);
    expect(at(e, spotsAround(e.state.doc, { from: rent, to: pos("thirty") }))).toEqual(["Rent is $14,800.", "Notice is thirty days."]);
  });

  it("is the words that were selected, only while they're there", () => {
    const e = open(p("The parties agree."), p("Rent is $14,800."));
    const on = [{ index: 1, start: 8, end: 15, text: "$14,800" }];
    expect(at(e, spotsOfTargets(e.state.doc, on))).toEqual(["$14,800"]);
    e.commands.insertContentAt(0, { type: "paragraph", content: [{ type: "text", text: "New first line." }] });
    expect(at(e, spotsOfTargets(e.state.doc, on))).toEqual(["$14,800"]);
    // There twice, nobody can tell which.
    e.commands.insertContentAt(0, { type: "paragraph", content: [{ type: "text", text: "It was $14,800 before." }] });
    expect(spotsOfTargets(e.state.doc, on)).toBeNull();
  });
});
