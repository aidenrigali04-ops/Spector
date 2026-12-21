// @vitest-environment jsdom
import { anchorAt } from "@spector/core/docs";
import { Editor, type JSONContent } from "@tiptap/core";
import { TextSelection } from "@tiptap/pm/state";
import StarterKit from "@tiptap/starter-kit";
import { afterEach, describe, expect, it } from "vitest";
import {
  commentRanges,
  commentTarget,
  Comments,
  movedAnchors,
  setActiveComment,
  setCommentDraft,
  setCommentThreads,
  threadAt,
} from "./extensions/comments";
import { replaceDocument } from "./extensions/document";
import { textIndex } from "./text-index";

/*
 * The text comments are on, in a real editor: each thread found from its anchor, followed as the text changes
 * (typing at either end stays outside it), on nothing once its text is deleted; the thread at the cursor; what a
 * new comment is on (the selection, or the word at the cursor); and the anchors the person editing writes back.
 */

const doc = (...paragraphs: string[]): JSONContent => ({
  type: "doc",
  content: paragraphs.map((t) => ({ type: "paragraph", content: t ? [{ type: "text", text: t }] : [] })),
});

const PARAS = ["The Tenant shall pay rent monthly.", "The Landlord shall repair the roof."];
let editor: Editor | null = null;

function open(content = doc(...PARAS)) {
  editor = new Editor({ extensions: [StarterKit, Comments], content });
  return editor;
}

afterEach(() => {
  editor?.destroy();
  editor = null;
});

/** The anchor for `quote` in the editor's text as it is. */
function anchorOf(e: Editor, quote: string) {
  const { text } = textIndex(e.state.doc);
  const from = text.indexOf(quote);
  return anchorAt(text, from, from + quote.length)!;
}

const quoted = (e: Editor, id: string) => {
  const range = commentRanges(e.state).get(id);
  return range ? e.state.doc.textBetween(range.from, range.to, "\n") : null;
};

describe("comment highlights", () => {
  it("highlight each open thread's text, the active one apart, and leave resolved threads out", () => {
    const e = open();
    setCommentThreads(e.view, [
      { id: "a", anchor: anchorOf(e, "pay rent"), resolved: false },
      { id: "b", anchor: anchorOf(e, "the roof"), resolved: false },
      { id: "c", anchor: anchorOf(e, "Landlord"), resolved: true },
    ]);
    expect(quoted(e, "a")).toBe("pay rent");
    expect(quoted(e, "b")).toBe("the roof");
    expect(commentRanges(e.state).has("c")).toBe(false);
    setActiveComment(e.view, "b");
    const marks = [...e.view.dom.querySelectorAll("[data-comment]")].map((el) => [
      el.textContent,
      el.getAttribute("data-comment"),
    ]);
    expect(marks).toEqual([
      ["pay rent", "open"],
      ["the roof", "active"],
    ]);
  });

  it("follow their text as it changes, typing at either end staying outside", () => {
    const e = open();
    setCommentThreads(e.view, [{ id: "a", anchor: anchorOf(e, "pay rent"), resolved: false }]);
    e.commands.insertContentAt(1, "Henceforth ");
    expect(quoted(e, "a")).toBe("pay rent");
    const range = commentRanges(e.state).get("a")!;
    e.commands.insertContentAt(range.from, "X");
    e.commands.insertContentAt(range.to + 1, "Y");
    expect(quoted(e, "a")).toBe("pay rent");
    // Inside it, it grows.
    e.commands.insertContentAt(commentRanges(e.state).get("a")!.from + 3, " the");
    expect(quoted(e, "a")).toBe("pay the rent");
  });

  it("is on nothing once its text is deleted entirely", () => {
    const e = open();
    setCommentThreads(e.view, [{ id: "a", anchor: anchorOf(e, "pay rent"), resolved: false }]);
    const range = commentRanges(e.state).get("a")!;
    e.commands.deleteRange(range);
    expect(commentRanges(e.state).get("a")).toBeNull();
    expect(e.view.dom.querySelector("[data-comment]")).toBeNull();
  });

  it("keeps a thread where the text took it when the same anchor arrives again", () => {
    const e = open();
    const anchor = anchorOf(e, "pay rent");
    setCommentThreads(e.view, [{ id: "a", anchor, resolved: false }]);
    e.commands.insertContentAt(commentRanges(e.state).get("a")!.from + 3, " the");
    setCommentThreads(e.view, [{ id: "a", anchor, resolved: false }]);
    expect(quoted(e, "a")).toBe("pay the rent");
  });

  it("keeps a thread where the text took it when a newer anchor arrives for it", () => {
    const e = open();
    setCommentThreads(e.view, [{ id: "a", anchor: anchorOf(e, "pay rent"), resolved: false }]);
    e.commands.insertContentAt(commentRanges(e.state).get("a")!.from + 3, " the");
    // An anchor made before the last edit (a save's write-back answering late) doesn't pull the thread back.
    const late = { ...anchorOf(e, "pay the rent"), quote: "pay rent" };
    setCommentThreads(e.view, [{ id: "a", anchor: late, resolved: false }]);
    expect(quoted(e, "a")).toBe("pay the rent");
  });

  it("finds every thread again when the whole document is swapped for newer text", () => {
    const e = open();
    setCommentThreads(e.view, [
      { id: "a", anchor: anchorOf(e, "pay rent"), resolved: false },
      { id: "b", anchor: anchorOf(e, "the roof"), resolved: false },
    ]);
    replaceDocument(e, doc("Recitals.", ...PARAS) as never, { emitUpdate: false });
    expect(quoted(e, "a")).toBe("pay rent");
    expect(quoted(e, "b")).toBe("the roof");
    expect(e.view.dom.querySelectorAll("[data-comment]")).toHaveLength(2);
    // Text that isn't in the new document is on nothing.
    replaceDocument(e, doc("The Tenant shall pay rent monthly.") as never, { emitUpdate: false });
    expect(quoted(e, "a")).toBe("pay rent");
    expect(commentRanges(e.state).get("b")).toBeNull();
  });

  it("names the thread at the cursor, the shortest where threads overlap", () => {
    const e = open();
    setCommentThreads(e.view, [
      { id: "long", anchor: anchorOf(e, "shall pay rent monthly"), resolved: false },
      { id: "short", anchor: anchorOf(e, "rent"), resolved: false },
    ]);
    const at = (quote: string) => textIndex(e.state.doc).text.indexOf(quote) + 1;
    expect(threadAt(e.state, at("rent") + 1)).toBe("short");
    expect(threadAt(e.state, at("shall") + 1)).toBe("long");
    expect(threadAt(e.state, at("Landlord"))).toBeNull();
  });

  it("comments on the selection, or the word at the cursor, never on an empty line", () => {
    const e = open(doc("The Tenant shall pay rent.", "", "Signed."));
    const pos = (quote: string) => textIndex(e.state.doc).text.indexOf(quote) + 1;
    e.view.dispatch(e.state.tr.setSelection(TextSelection.create(e.state.doc, pos("shall"), pos("shall") + 9)));
    expect(commentTarget(e.state)?.anchor.quote).toBe("shall pay");
    e.view.dispatch(e.state.tr.setSelection(TextSelection.create(e.state.doc, pos("Tenant") + 2)));
    expect(commentTarget(e.state)?.anchor.quote).toBe("Tenant");
    // The empty paragraph is block 2: its content starts after the first paragraph's end.
    const empty = e.state.doc.child(0).nodeSize + 1;
    e.view.dispatch(e.state.tr.setSelection(TextSelection.create(e.state.doc, empty)));
    expect(commentTarget(e.state)).toBeNull();
    // Whole paragraphs quote their words, without the breaks at either end.
    e.view.dispatch(e.state.tr.setSelection(TextSelection.create(e.state.doc, 0, e.state.doc.content.size)));
    expect(commentTarget(e.state)?.anchor.quote).toBe("The Tenant shall pay rent.\n\nSigned.");
  });

  it("draws a new comment's text in amber until it's posted or cancelled", () => {
    const e = open();
    setCommentDraft(e.view, { from: 5, to: 11 });
    expect(e.view.dom.querySelector("[data-comment=active]")?.textContent).toBe("Tenant");
    setCommentDraft(e.view, null);
    expect(e.view.dom.querySelector("[data-comment]")).toBeNull();
  });

  it("writes back only the anchors whose text moved or changed", () => {
    const e = open();
    setCommentThreads(e.view, [
      { id: "a", anchor: anchorOf(e, "pay rent"), resolved: false },
      { id: "b", anchor: anchorOf(e, "the roof"), resolved: false },
    ]);
    expect(movedAnchors(e.state)).toEqual([]);
    e.commands.insertContentAt(e.state.doc.child(0).nodeSize + 1, "Also, ");
    // "a"'s suffix runs into the next paragraph, so it changed too; "b" moved.
    const moved = movedAnchors(e.state);
    expect(moved.map((m) => m.id)).toEqual(["a", "b"]);
    expect(moved[0]!.anchor).toMatchObject({ quote: "pay rent", suffix: expect.stringContaining("Also, ") });
    expect(moved[1]!.anchor).toMatchObject({ quote: "the roof", prefix: expect.stringContaining("Also, ") });
    setCommentThreads(e.view, moved.map((m) => ({ ...m, resolved: false })));
    expect(movedAnchors(e.state)).toEqual([]);
    expect(quoted(e, "b")).toBe("the roof");
  });
});
