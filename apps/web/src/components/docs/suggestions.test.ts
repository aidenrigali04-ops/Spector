// @vitest-environment jsdom
import { describeSuggestion } from "@spector/core/docs";
import { Editor, type JSONContent } from "@tiptap/core";
import { TextSelection } from "@tiptap/pm/state";
import { afterEach, describe, expect, it } from "vitest";
import { DOC_EXTENSIONS } from "./doc-body";
import { replaceDocument } from "./extensions/document";
import {
  acceptAllSuggestions,
  acceptSuggestion,
  isSuggesting,
  rejectAllSuggestions,
  rejectSuggestion,
  setSuggesting,
  Suggesting,
  suggestionAt,
  suggestionsIn,
} from "./extensions/suggestions";

/*
 * Suggesting mode in a real editor: typed text becomes an insertion and deleted text a deletion that stays, each
 * signed by whoever made it; a card's words for it; accept and reject, one or all; undo; and the changes that
 * aren't anyone's edit (newer text put in) landing as they are.
 */

const DANA = { id: "00000000-0000-4000-8000-00000000000d", name: "Dana Okafor" };
const PRIYA = { id: "00000000-0000-4000-8000-00000000000a", name: "Priya Natarajan" };

const doc = (...paragraphs: (string | JSONContent[])[]): JSONContent => ({
  type: "doc",
  content: paragraphs.map((p) => ({
    type: "paragraph",
    content: typeof p === "string" ? (p ? [{ type: "text", text: p }] : []) : p,
  })),
});

let editor: Editor | null = null;

function open(content: JSONContent = doc("Rent is due quarterly."), author = DANA) {
  editor = new Editor({ extensions: [...DOC_EXTENSIONS, Suggesting.configure({ author: () => author })], content });
  return editor;
}

afterEach(() => {
  editor?.destroy();
  editor = null;
});

/** The position just before `text` in the document. */
function at(e: Editor, text: string): number {
  let found = -1;
  e.state.doc.descendants((node, pos) => {
    if (found >= 0 || !node.isText) return found < 0;
    const i = node.text!.indexOf(text);
    if (i >= 0) found = pos + i;
    return false;
  });
  if (found < 0) throw new Error(`"${text}" isn't in the document`);
  return found;
}

function select(e: Editor, text: string) {
  const from = at(e, text);
  e.view.dispatch(e.state.tr.setSelection(TextSelection.create(e.state.doc, from, from + text.length)));
}

function caret(e: Editor, pos: number) {
  e.view.dispatch(e.state.tr.setSelection(TextSelection.create(e.state.doc, pos)));
}

const plain = (e: Editor) => e.state.doc.textContent.replaceAll("\u200B", "");

describe("Suggesting mode", () => {
  it("is off until it's turned on, and turning it on changes nothing in the text", () => {
    const e = open();
    expect(isSuggesting(e.state)).toBe(false);
    const before = e.state.doc;
    setSuggesting(e, true);
    expect(isSuggesting(e.state)).toBe(true);
    expect(e.state.doc.eq(before)).toBe(true);
  });

  it("marks what's typed as an insertion, signed by whoever typed it", () => {
    const e = open();
    setSuggesting(e, true);
    caret(e, at(e, "quarterly"));
    e.commands.insertContent("each ");
    expect(plain(e)).toBe("Rent is due each quarterly.");
    const [s] = suggestionsIn(e.state.doc);
    expect(s).toMatchObject({ inserted: "each ", deleted: "", by: DANA.id, name: DANA.name });
    expect(s!.madeAt).toBeInstanceOf(Date);
    expect(describeSuggestion(s!)).toBe("Add: “each”");
    expect(e.view.dom.querySelector("ins[data-suggestion]")?.textContent).toBe("each ");
  });

  it("keeps what's deleted, struck through, as a deletion", () => {
    const e = open();
    setSuggesting(e, true);
    select(e, " quarterly");
    e.commands.deleteSelection();
    expect(plain(e)).toBe("Rent is due quarterly.");
    const [s] = suggestionsIn(e.state.doc);
    expect(describeSuggestion(s!)).toBe("Delete: “quarterly”");
    expect(e.view.dom.querySelector("del[data-suggestion]")?.textContent).toBe(" quarterly");
  });

  it("makes typing over a selection one suggestion: a replacement", () => {
    const e = open();
    setSuggesting(e, true);
    select(e, "quarterly");
    e.commands.insertContent("monthly");
    const list = suggestionsIn(e.state.doc);
    expect(list).toHaveLength(1);
    expect(describeSuggestion(list[0]!)).toBe("Replace: “quarterly” with “monthly”");
  });

  it("accepts one: what it adds stays and what it takes out goes; rejects one: the opposite", () => {
    const e = open();
    setSuggesting(e, true);
    select(e, "quarterly");
    e.commands.insertContent("monthly");
    const [s] = suggestionsIn(e.state.doc);
    expect(acceptSuggestion(e, s!.id)).toBe(true);
    expect(plain(e)).toBe("Rent is due monthly.");
    expect(suggestionsIn(e.state.doc)).toEqual([]);

    select(e, "monthly");
    e.commands.insertContent("weekly");
    const [t] = suggestionsIn(e.state.doc);
    expect(rejectSuggestion(e, t!.id)).toBe(true);
    expect(plain(e)).toBe("Rent is due monthly.");
    expect(suggestionsIn(e.state.doc)).toEqual([]);
  });

  it("accepts or rejects them all at once", () => {
    const e = open(doc("Rent is due quarterly.", "Late fees apply."));
    setSuggesting(e, true);
    select(e, "quarterly");
    e.commands.insertContent("monthly");
    select(e, "Late");
    e.commands.insertContent("No late");
    expect(suggestionsIn(e.state.doc)).toHaveLength(2);
    const before = e.state.doc;
    expect(rejectAllSuggestions(e)).toBe(true);
    expect(plain(e)).toBe("Rent is due quarterly.Late fees apply.");
    e.view.dispatch(e.state.tr.replaceWith(0, e.state.doc.content.size, before.content));
    expect(acceptAllSuggestions(e)).toBe(true);
    expect(plain(e)).toBe("Rent is due monthly.No late fees apply.");
  });

  it("accepting while Suggesting is accepting, not another suggestion", () => {
    const e = open();
    setSuggesting(e, true);
    select(e, "quarterly");
    e.commands.insertContent("monthly");
    acceptAllSuggestions(e);
    expect(suggestionsIn(e.state.doc)).toEqual([]);
    expect(plain(e)).toBe("Rent is due monthly.");
  });

  it("changes the text outright in Editing, and undo takes a suggestion back in one step", () => {
    const e = open();
    caret(e, at(e, "quarterly"));
    e.commands.insertContent("each ");
    expect(suggestionsIn(e.state.doc)).toEqual([]);
    expect(plain(e)).toBe("Rent is due each quarterly.");

    setSuggesting(e, true);
    caret(e, at(e, "Rent"));
    e.commands.insertContent("The ");
    expect(suggestionsIn(e.state.doc)).toHaveLength(1);
    e.commands.undo();
    expect(plain(e)).toBe("Rent is due each quarterly.");
    expect(suggestionsIn(e.state.doc)).toEqual([]);
  });

  it("keeps each author on their own text when one types against another's suggestion", () => {
    const priyas: JSONContent[] = [
      { type: "text", text: "Rent is " },
      {
        type: "text",
        text: "payable ",
        marks: [{ type: "insertion", attrs: { id: "s.mabc123.aaaaaa", by: PRIYA.id, name: PRIYA.name } }],
      },
      { type: "text", text: "quarterly." },
    ];
    const e = open(doc(priyas));
    setSuggesting(e, true);
    caret(e, at(e, "quarterly"));
    e.commands.insertContent("in full ");
    const list = suggestionsIn(e.state.doc);
    const byPriya = list.find((s) => s.by === PRIYA.id);
    const byDana = list.find((s) => s.by === DANA.id);
    expect(byPriya?.inserted).toBe("payable ");
    expect(byDana?.inserted).toBe("in full ");
  });

  it("puts newer text in as it is, never as a suggestion", () => {
    const e = open();
    setSuggesting(e, true);
    replaceDocument(e, doc("Rent is due monthly.") as never, { emitUpdate: false });
    expect(plain(e)).toBe("Rent is due monthly.");
    expect(suggestionsIn(e.state.doc)).toEqual([]);
  });

  it("names the suggestion at the cursor, and a new line as a line break", () => {
    const e = open(doc("Rent is due quarterly.", "Late fees apply."));
    setSuggesting(e, true);
    select(e, "quarterly");
    e.commands.insertContent("monthly");
    const list = suggestionsIn(e.state.doc);
    expect(suggestionAt(list, at(e, "monthly") + 2)?.key).toBe(list[0]!.key);
    expect(suggestionAt(list, at(e, "Late"))).toBeNull();

    caret(e, at(e, "Late"));
    e.commands.splitBlock();
    const lines = suggestionsIn(e.state.doc).filter((s) => s.lines?.added);
    expect(lines.length).toBeGreaterThan(0);
  });
});
