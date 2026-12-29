// @vitest-environment jsdom
import { draftedLeft, type DocJSON, type DraftOutline, type WrittenBlock } from "@spector/core/docs";
import { Editor } from "@tiptap/core";
import { afterEach, describe, expect, it } from "vitest";
import { DOC_EXTENSIONS } from "./doc-body";
import { draftedHere, keepDrafted, nextDrafted, putSection, removeDrafted } from "./drafted";
import { replaceDocument } from "./extensions/document";
import { draftedIn } from "./extensions/drafted";
import { labelsOf } from "./extensions/numbering";
import { setSuggesting, Suggesting } from "./extensions/suggestions";

/** What Spector drafted, in a real editor: put in marked, and marked until it's changed or kept. */

const outline: DraftOutline = {
  title: "Services Agreement",
  numbered: true,
  sections: [
    { name: "Parties", covers: "", titled: false },
    { name: "Fees", covers: "", titled: true },
    { name: "Term", covers: "", titled: true },
  ],
};
const parties: WrittenBlock[] = [{ kind: "paragraph", text: "This is between A and B." }];
const fees: WrittenBlock[] = [
  { kind: "numbered", text: "Fees are due monthly.", unsure: [] },
  { kind: "numbered", text: "A late amount bears 5%.", unsure: ["5"] },
];
const term: WrittenBlock[] = [{ kind: "numbered", text: "It lasts a year." }];
const para = (text: string): DocJSON => ({ type: "paragraph", ...(text ? { content: [{ type: "text", text }] } : {}) });

const open: Editor[] = [];
afterEach(() => void open.splice(0).forEach((e) => e.destroy()));
function edit(content: DocJSON[] = [para("")]): Editor {
  const editor = new Editor({
    element: document.body.appendChild(document.createElement("div")),
    extensions: [...DOC_EXTENSIONS, Suggesting.configure({ author: () => ({ id: "p1", name: "Dana Okafor" }) })],
    content: { type: "doc", content },
  });
  open.push(editor);
  return editor;
}
const drafted = () => {
  const e = edit();
  [parties, fees, term].forEach((blocks, at) => expect(putSection(e, outline, at, blocks)).toBe(true));
  return e;
};
/** Each paragraph's words. The editor keeps an empty line under a list the document ends on: it isn't one. */
const words = (e: Editor) => {
  const out: string[] = [];
  e.state.doc.descendants((n) => (n.isTextblock ? (out.push(n.textContent), false) : true));
  return out.length > 1 && out.at(-1) === "" ? out.slice(0, -1) : out;
};
const unread = (e: Editor) => draftedIn(e.state).map((b) => e.state.doc.nodeAt(b.pos)!.textContent);
const at = (e: Editor, text: string) => {
  let found = -1;
  e.state.doc.descendants((n, pos) => {
    if (n.isText && found < 0 && n.text!.includes(text)) found = pos + n.text!.indexOf(text);
  });
  return found < 0 ? expect.fail(`nothing says “${text}”`) : found;
};
const ALL = ["Services Agreement", "This is between A and B.", "Fees", "Fees are due monthly.", "A late amount bears 5%.", "Term", "It lasts a year."];

describe("a drafted section", () => {
  it("goes in at the end, the title over the first, numbered as a contract is, and every paragraph unread", () => {
    const e = drafted();
    expect(words(e)).toEqual(ALL);
    expect(unread(e)).toEqual(ALL);
    expect(labelsOf(e.state.doc).map((l) => l.label)).toEqual(["1.", "1.1", "1.2", "2.", "2.1"]);
    expect(draftedIn(e.state).map((b) => b.checks)).toEqual([[], [], [], [], ["5"], [], []]);
    expect(draftedLeft(e.getJSON() as DocJSON)).toEqual({ paragraphs: 7, toCheck: 1 });
    // One undo takes out one section.
    e.commands.undo();
    expect(words(e)).toEqual(ALL.slice(0, 5));
  });

  it("goes after what's there, leaves the caret where it was and a person's own heading numbers alone, and isn't a suggestion", () => {
    const e = edit([para("Ours."), para("")]);
    e.commands.command(({ tr }) => Boolean(tr.setDocAttribute("headingNumbering", "outline")));
    setSuggesting(e, true);
    e.commands.setTextSelection(3);
    expect(putSection(e, { ...outline, title: "" }, 0, parties)).toBe(true);
    expect(words(e)).toEqual(["Ours.", "This is between A and B."]);
    expect(e.state.selection.head).toBe(3);
    expect(JSON.stringify(e.getJSON())).not.toContain("insertion");
    putSection(e, outline, 1, fees);
    expect(e.state.doc.attrs.headingNumbering).toBe("outline");
    // Nothing for a section that isn't in the plan, or where nobody may write.
    expect(putSection(e, outline, 9, fees)).toBe(false);
    e.setEditable(false);
    expect(putSection(e, outline, 2, term)).toBe(false);
  });
});

describe("the mark", () => {
  it("goes when someone changes the paragraph's words, and undo brings both back", () => {
    const e = drafted();
    e.commands.insertContentAt(at(e, "bears") + 5, " interest at");
    expect(unread(e)).toEqual(ALL.filter((w) => !w.startsWith("A late")));
    e.commands.undo();
    expect(unread(e)).toEqual(ALL);
  });

  it("stays when only its looks change, when its neighbors do, and when it moves", () => {
    const e = drafted();
    const from = at(e, "Fees are");
    e.chain().setTextSelection({ from, to: from + 4 }).toggleBold().run();
    e.chain().setTextSelection(at(e, "It lasts")).setTextAlign("center").run();
    e.commands.insertContentAt(0, { type: "paragraph", content: [{ type: "text", text: "Ours." }] });
    expect(unread(e)).toEqual(ALL);
    // One taken out leaves the next as it was.
    const gone = draftedIn(e.state)[1]!;
    e.commands.deleteRange({ from: gone.pos, to: gone.pos + gone.size });
    expect(unread(e)).toEqual(ALL.filter((w) => !w.startsWith("This is")));
  });

  it("isn't on what's typed in a new line after it, or in one that was emptied", () => {
    const e = drafted();
    e.chain().setTextSelection(at(e, "between") + "between A and B.".length).splitBlock().insertContent("Ours.").run();
    expect(words(e)).toContain("Ours.");
    expect(unread(e)).toEqual(ALL);
    const term = draftedIn(e.state).at(-1)!;
    e.commands.deleteRange({ from: term.pos + 1, to: term.pos + term.size - 1 });
    e.commands.insertContentAt(term.pos + 1, "Ours too.");
    expect(words(e).at(-1)).toBe("Ours too.");
    expect(unread(e)).toEqual(ALL.slice(0, -1));
  });

  it("goes while suggesting too, and comes in with a newer save of the text", () => {
    const e = drafted();
    setSuggesting(e, true);
    e.chain().setTextSelection(at(e, "monthly")).insertContent("each ").run();
    expect(unread(e)).not.toContain(expect.stringContaining("monthly"));
    expect(unread(e)).toHaveLength(6);
    const other = drafted();
    replaceDocument(e, other.getJSON() as DocJSON, { emitUpdate: false });
    expect(unread(e)).toEqual(ALL);
  });

  it("is carried by a copy, and holds only words", () => {
    const e = drafted();
    const again = edit();
    again.commands.setContent(e.getHTML());
    expect(unread(again)).toEqual(ALL);
    again.commands.setContent(`<p data-drafted="nonsense">One</p><p data-drafted='[1,"5"]'>Two</p><p data-drafted="true">Three</p>`);
    expect(draftedIn(again.state).map((b) => b.checks)).toEqual([["5"]]);
  });
});

describe("reading what's left", () => {
  it("goes from one to the next and around, and keeps one or all, each undone in one", () => {
    const e = drafted();
    e.commands.setTextSelection(1);
    expect(draftedHere(e)).toMatchObject({ pos: 0, checks: [] });
    const next = nextDrafted(e)!;
    expect(e.state.doc.nodeAt(next.pos)!.textContent).toBe(ALL[1]);
    expect(keepDrafted(e, [draftedHere(e)!])).toBe(true);
    expect(unread(e)).toEqual(ALL.slice(1));
    expect(draftedHere(e)).toBeNull();
    e.commands.setTextSelection(e.state.doc.content.size - 2);
    expect(e.state.doc.nodeAt(nextDrafted(e)!.pos)!.textContent).toBe(ALL[1]);
    setSuggesting(e, true);
    expect(keepDrafted(e, draftedIn(e.state))).toBe(true);
    expect(unread(e)).toEqual([]);
    expect(nextDrafted(e)).toBeNull();
    expect(JSON.stringify(e.getJSON())).not.toContain("modification");
    e.commands.undo();
    expect(unread(e)).toEqual(ALL.slice(1));
    expect(keepDrafted(e, [])).toBe(false);
  });

  it("takes out what nobody kept or changed, and nothing of a person's", () => {
    const e = drafted();
    e.commands.insertContentAt(at(e, "monthly") + 7, " in advance");
    keepDrafted(e, [draftedIn(e.state)[0]!]);
    expect(removeDrafted(e)).toBe(true);
    expect(words(e)).toEqual(["Services Agreement", "Fees are due monthly in advance."]);
    e.commands.undo();
    expect(words(e)).toHaveLength(7);
    // All of it: a line to type on is left.
    const whole = drafted();
    expect(removeDrafted(whole)).toBe(true);
    expect(words(whole)).toEqual([""]);
    expect(unread(whole)).toEqual([]);
    expect(removeDrafted(whole)).toBe(false);
  });
});
