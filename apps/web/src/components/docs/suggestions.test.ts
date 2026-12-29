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
/** Who's at the keyboard; a test hands it to someone else part way. */
const current = { author: DANA };

function open(content: JSONContent = doc("Rent is due quarterly."), author = DANA) {
  current.author = author;
  editor = new Editor({
    extensions: [...DOC_EXTENSIONS, Suggesting.configure({ author: () => current.author })],
    content,
  });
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
  e.view.dispatch(
    e.state.tr.setSelection(TextSelection.create(e.state.doc, from, from + text.length)),
  );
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
    expect(acceptSuggestion(e, s!)).toBe(true);
    expect(plain(e)).toBe("Rent is due monthly.");
    expect(suggestionsIn(e.state.doc)).toEqual([]);

    select(e, "monthly");
    e.commands.insertContent("weekly");
    const [t] = suggestionsIn(e.state.doc);
    expect(rejectSuggestion(e, t!)).toBe(true);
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

  it("leaves the break between two paragraphs that end and start with suggestions of their own", () => {
    const text = (e: Editor) => e.getText({ blockSeparator: "|" }).replaceAll("\u200B", "");
    // Two words taken out, one by one, then all accepted; and two put in, then all rejected.
    let e = open(doc("Rent is due quarterly", "Notices go by mail"));
    setSuggesting(e, true);
    for (const word of [" quarterly", "Notices "]) {
      select(e, word);
      e.commands.deleteSelection();
    }
    acceptAllSuggestions(e);
    expect(text(e)).toBe("Rent is due|go by mail");
    e.destroy();
    e = open(doc("Rent is due", "go by mail"));
    setSuggesting(e, true);
    for (const [word, before] of [[" quarterly", " due"], ["Notices ", ""]] as const) e.commands.insertContentAt(before ? at(e, before) + before.length : at(e, "go by"), word);
    rejectAllSuggestions(e);
    expect(text(e)).toBe("Rent is due|go by mail");
    e.destroy();
    // One deletion across the break still joins them.
    e = open(doc("Rent is due quarterly", "Notices go by mail"));
    setSuggesting(e, true);
    e.view.dispatch(e.state.tr.setSelection(TextSelection.create(e.state.doc, at(e, " quarterly"), at(e, "go by"))).deleteSelection());
    acceptAllSuggestions(e);
    expect(text(e)).toBe("Rent is duego by mail");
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
        marks: [
          { type: "insertion", attrs: { id: "s.mabc123.aaaaaa", by: PRIYA.id, name: PRIYA.name } },
        ],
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
    // Each is a suggestion of its own: rejecting Dana's leaves Priya's.
    expect(byDana!.id).not.toBe(byPriya!.id);
    expect(rejectSuggestion(e, byDana!)).toBe(true);
    expect(plain(e)).toBe("Rent is payable quarterly.");
    expect(suggestionsIn(e.state.doc).map((s) => s.by)).toEqual([PRIYA.id]);
  });

  it("accepts a suggestion that came with the document, by its id and author", () => {
    const seeded: JSONContent[] = [
      { type: "text", text: "The Landlord shall repair the roof" },
      {
        type: "text",
        text: " and gutters",
        marks: [
          { type: "insertion", attrs: { id: "s.mj0aaad.aaaaad", by: PRIYA.id, name: PRIYA.name } },
        ],
      },
      { type: "text", text: "." },
    ];
    const e = open(doc("The Tenant shall pay rent monthly.", seeded));
    const [s] = suggestionsIn(e.state.doc);
    expect(s).toMatchObject({ id: "s.mj0aaad.aaaaad", by: PRIYA.id, inserted: " and gutters" });
    expect(acceptSuggestion(e, s!)).toBe(true);
    expect(suggestionsIn(e.state.doc)).toEqual([]);
    expect(plain(e)).toBe(
      "The Tenant shall pay rent monthly.The Landlord shall repair the roof and gutters.",
    );
  });

  it("signs a paragraph's new setting once, and someone typing there later doesn't take it over", () => {
    const e = open(doc("Rent is due quarterly.", "Late fees apply."));
    setSuggesting(e, true);
    caret(e, at(e, "Rent"));
    e.commands.setTextAlign("center");
    let list = suggestionsIn(e.state.doc);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ by: DANA.id, settings: ["textAlign"] });

    current.author = PRIYA;
    setSuggesting(e, false);
    caret(e, at(e, "quarterly"));
    e.commands.insertContent("each ");
    list = suggestionsIn(e.state.doc);
    expect(list).toHaveLength(1);
    expect(list[0]!.by).toBe(DANA.id);
  });

  it("accepts or rejects a paragraph's setting on its own, and leaves the others", () => {
    const e = open(doc("Rent is due quarterly.", "Late fees apply."));
    const align = (i: number) => e.state.doc.child(i).attrs.textAlign as unknown;
    const was = align(0);
    setSuggesting(e, true);
    caret(e, at(e, "Rent"));
    e.commands.setTextAlign("center");
    caret(e, at(e, "Late"));
    e.commands.setTextAlign("right");
    caret(e, at(e, "quarterly"));
    e.commands.insertContent("each ");
    expect(suggestionsIn(e.state.doc)).toHaveLength(3);

    expect(
      rejectSuggestion(
        e,
        suggestionsIn(e.state.doc).find((s) => s.inserted)!,
      ),
    ).toBe(true);
    expect([align(0), align(1)]).toEqual(["center", "right"]);
    const [first, second] = suggestionsIn(e.state.doc);
    expect(rejectSuggestion(e, first!)).toBe(true);
    expect([align(0), align(1)]).toEqual([was, "right"]);
    expect(suggestionsIn(e.state.doc)).toHaveLength(1);
    expect(acceptSuggestion(e, second!)).toBe(true);
    expect(align(1)).toBe("right");
    expect(suggestionsIn(e.state.doc)).toEqual([]);
  });

  it("leaves no zero-width space behind when a new paragraph is accepted or rejected", () => {
    for (const accept of [true, false]) {
      const e = open(doc("Rent is due quarterly."));
      setSuggesting(e, true);
      caret(e, at(e, "quarterly") + "quarterly.".length);
      e.commands.splitBlock();
      e.commands.insertContent("Late fees apply.");
      expect(accept ? acceptAllSuggestions(e) : rejectAllSuggestions(e)).toBe(true);
      expect(e.state.doc.textContent).not.toContain("\u200B");
      expect(e.state.doc.childCount).toBe(accept ? 2 : 1);
      expect(suggestionsIn(e.state.doc)).toEqual([]);
      e.destroy();
    }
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
