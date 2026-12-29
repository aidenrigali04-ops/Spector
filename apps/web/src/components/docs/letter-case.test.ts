// @vitest-environment jsdom
import { anchorAt, doc, footnote, para, type DocJSON } from "@spector/core/docs";
import { Editor, type JSONContent } from "@tiptap/core";
import { AllSelection, TextSelection } from "@tiptap/pm/state";
import { afterEach, describe, expect, it } from "vitest";
import { DOC_EXTENSIONS } from "./doc-body";
import { commentRanges, Comments, setCommentThreads } from "./extensions/comments";
import { acceptAllSuggestions, rejectAllSuggestions, setSuggesting, Suggesting, suggestionsIn } from "./extensions/suggestions";
import { setLetterCase } from "./letter-case";
import { textIndex } from "./text-index";

/*
 * Capitalization on a real editor: what's selected changes in one undo step, with its formatting, its comments and
 * the selection where they were; footnotes and struck suggestions are left alone; and in Suggesting mode it's a
 * suggestion like any other.
 */

const DANA = { id: "00000000-0000-4000-8000-00000000000d", name: "Dana Okafor" };
let editor: Editor | null = null;

function open(content: DocJSON | JSONContent): Editor {
  editor = new Editor({
    extensions: [...DOC_EXTENSIONS, Comments, Suggesting.configure({ author: () => DANA })],
    content: content as JSONContent,
  });
  return editor;
}
afterEach(() => {
  editor?.destroy();
  editor = null;
});

const bold = (text: string) => ({ type: "text" as const, text, marks: [{ type: "bold" as const }] });
const all = (e: Editor) => e.view.dispatch(e.state.tr.setSelection(new AllSelection(e.state.doc)));
const select = (e: Editor, from: number, to: number) =>
  e.view.dispatch(e.state.tr.setSelection(TextSelection.create(e.state.doc, from, to)));
const inParagraph = (e: Editor, n: number) => (e.getJSON() as JSONContent).content![n]!.content ?? [];
const lines = (e: Editor) => [...Array(e.state.doc.childCount).keys()].map((n) => inParagraph(e, n).map((c) => c.text ?? `<${c.type}>`).join("|"));

describe("Capitalization", () => {
  it("changes what's selected, keeps the selection, and is one undo step", () => {
    const e = open(doc(para("the tenant shall pay"), para("rent to ACME llc")));
    select(e, 1, 11);
    setLetterCase(e, "upper");
    expect(lines(e)).toEqual(["THE TENANT shall pay", "rent to ACME llc"]);
    expect([e.state.selection.from, e.state.selection.to]).toEqual([1, 11]);
    all(e);
    setLetterCase(e, "title");
    expect(lines(e)).toEqual(["THE TENANT Shall Pay", "Rent To ACME Llc"]);
    e.commands.undo();
    expect(lines(e)).toEqual(["THE TENANT shall pay", "rent to ACME llc"]);
  });

  it("keeps formatting inside a word, and reads the word as one", () => {
    const e = open(doc(para("an ", bold("in"), "demnity")));
    all(e);
    setLetterCase(e, "title");
    expect(inParagraph(e, 0)).toMatchObject([
      { text: "An " },
      { text: "In", marks: [{ type: "bold" }] },
      { text: "demnity" },
    ]);
  });

  it("doesn't start a word in the middle of one", () => {
    const e = open(doc(para("indemnity clause")));
    select(e, 3, 17);
    setLetterCase(e, "title");
    expect(lines(e)).toEqual(["indemnity Clause"]);
  });

  it("follows letters that take two places in capitals", () => {
    const e = open(doc(para("straße und weg")));
    all(e);
    setLetterCase(e, "upper");
    expect(lines(e)).toEqual(["STRASSE UND WEG"]);
  });

  it("leaves a footnote's text alone: it isn't what's selected", () => {
    const e = open(doc(para("the claim", footnote("see the lease"), " stands")));
    all(e);
    setLetterCase(e, "upper");
    const [first, note, last] = inParagraph(e, 0);
    expect([first!.text, last!.text]).toEqual(["THE CLAIM", " STANDS"]);
    expect(JSON.stringify(note)).toContain("see the lease");
  });

  it("changes nothing, and leaves nothing to undo, where the text is in that case already", () => {
    const e = open(doc(para("ACME")));
    all(e);
    setLetterCase(e, "upper");
    expect(e.can().undo()).toBe(false);
  });

  it("keeps every comment on its words, also one that begins or ends inside a word", () => {
    const e = open(doc(para("the tenant shall pay rent monthly")));
    const on = (quote: string) => {
      const { text } = textIndex(e.state.doc);
      const from = text.indexOf(quote);
      return anchorAt(text, from, from + quote.length)!;
    };
    setCommentThreads(e.view, [
      { id: "word", anchor: on("tenant"), resolved: false },
      { id: "part", anchor: on("hall pa"), resolved: false },
      { id: "across", anchor: on("pay rent"), resolved: false },
    ]);
    const quotes = () =>
      Object.fromEntries([...commentRanges(e.state)].map(([id, r]) => [id, r && e.state.doc.textBetween(r.from, r.to)]));
    all(e);
    setLetterCase(e, "upper");
    expect(quotes()).toEqual({ word: "TENANT", part: "HALL PA", across: "PAY RENT" });
    setLetterCase(e, "title");
    expect(quotes()).toEqual({ word: "Tenant", part: "hall Pa", across: "Pay Rent" });
    e.commands.undo();
    e.commands.undo();
    expect(quotes()).toMatchObject({ word: "tenant", across: "pay rent" });
  });

  it("is a suggestion in Suggesting mode, to accept or reject, and never touches what's struck", () => {
    const e = open(doc(para("the tenant shall pay")));
    setSuggesting(e, true);
    select(e, 5, 11);
    setLetterCase(e, "upper");
    expect(suggestionsIn(e.state.doc)).toHaveLength(1);
    expect(e.state.doc.textContent.replaceAll("\u200B", "")).toBe("the tenantTENANT shall pay");
    // The struck "tenant" stays as it was; only what's still in the text changes.
    all(e);
    setLetterCase(e, "lower");
    expect(e.state.doc.textContent).toContain("tenant");
    acceptAllSuggestions(e);
    expect(e.state.doc.textContent.replaceAll("\u200B", "")).toBe("the tenant shall pay");
  });

  it("keeps every letter when what changes touches a suggestion, or is formatted in parts", () => {
    const added = (text: string) => ({ type: "text" as const, text, marks: [{ type: "insertion", attrs: { id: "sam-1" } }] });
    const plain = (e: Editor) => e.state.doc.textContent.replaceAll("\u200B", "");
    const cases: [DocJSON, string, string][] = [
      [para("the tenant", added("s"), " shall pay"), "THE TENANTS SHALL PAY", "the tenant shall pay"],
      [para(added("in"), "demnity"), "INDEMNITY", "demnity"],
      [para("an ", bold("in"), "demnity"), "AN INDEMNITY", "an indemnity"],
      [para("a", added("b"), "c", added("d")), "ABCD", "ac"],
    ];
    for (const [content, accepted, rejected] of cases)
      for (const [answer, reads] of [
        [acceptAllSuggestions, accepted],
        [rejectAllSuggestions, rejected],
      ] as const) {
        const e = open(doc(content));
        setSuggesting(e, true);
        all(e);
        setLetterCase(e, "upper");
        answer(e);
        expect(plain(e)).toBe(reads);
        e.destroy();
      }
    const e = open(doc(para("an ", bold("in"), "demnity")));
    setSuggesting(e, true);
    all(e);
    setLetterCase(e, "upper");
    acceptAllSuggestions(e);
    expect(inParagraph(e, 0).filter((c) => c.marks?.length)).toMatchObject([{ text: "IN", marks: [{ type: "bold" }] }]);
  });

  it("reads a merge field as a word: its 's, and an LLC after it", () => {
    const client = { type: "mergeField", attrs: { key: "Client.Name" } };
    const e = open(doc(para(client, "'s lease"), para(client, " LLC"), para("LEASE WITH ", client, " AND OTHERS")));
    all(e);
    setLetterCase(e, "title");
    expect(lines(e)).toEqual(["<mergeField>|'s Lease", "<mergeField>| LLC", "Lease With |<mergeField>| And Others"]);
  });

  it("starts a word after one that's struck", () => {
    const e = open(doc(para({ type: "text", text: "old", marks: [{ type: "deletion", attrs: { id: "s1" } }] }, "new rent")));
    select(e, 4, 12);
    setLetterCase(e, "title");
    expect(lines(e)).toEqual(["old|New Rent"]);
  });

  it("goes back to what it was when the suggestion is rejected", () => {
    const e = open(doc(para("the tenant shall pay")));
    setSuggesting(e, true);
    all(e);
    setLetterCase(e, "title");
    rejectAllSuggestions(e);
    expect(e.state.doc.textContent.replaceAll("\u200B", "")).toBe("the tenant shall pay");
  });
});
