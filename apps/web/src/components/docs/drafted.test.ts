// @vitest-environment jsdom
import { draftedLeft, type DocJSON, type DraftOutline, type WrittenBlock } from "@spector/core/docs";
import { Editor } from "@tiptap/core";
import { afterEach, describe, expect, it } from "vitest";
import { setStyle } from "./commands";
import { DOC_EXTENSIONS } from "./doc-body";
import { draftedHere, isBlank, keepDrafted, nextDrafted, putSection, putTemplate, removeDrafted, type Written } from "./drafted";
import { replaceDocument } from "./extensions/document";
import { draftedIn } from "./extensions/drafted";
import { setFind } from "./extensions/find-highlight";
import { labelsOf } from "./extensions/numbering";
import { acceptAllSuggestions, rejectAllSuggestions, setSuggesting, Suggesting } from "./extensions/suggestions";
import { replaceAll } from "./find-replace";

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
/** Puts a section in as the panel does: the title with the first. */
const put = (e: Editor, at: number, blocks: WrittenBlock[], { plan = outline, id = "d1", first = at === 0, named = undefined as Written["named"] } = {}) => putSection(e, plan, at, { blocks, named }, { id, first });
const drafted = (e = edit(), id = "d1") => {
  [parties, fees, term].forEach((blocks, at) => expect(put(e, at, blocks, { id })).toBe(true));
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
    expect(put(e, 0, parties, { plan: { ...outline, title: "" } })).toBe(true);
    expect(words(e)).toEqual(["Ours.", "This is between A and B."]);
    expect(e.state.selection.head).toBe(3);
    expect(JSON.stringify(e.getJSON())).not.toContain("insertion");
    put(e, 1, fees);
    expect(e.state.doc.attrs.headingNumbering).toBe("outline");
    // Nothing for a section that isn't in the plan, or where nobody may write.
    expect(put(e, 9, fees)).toBe(false);
    e.setEditable(false);
    expect(put(e, 2, term)).toBe(false);
  });
});

describe("where it goes", () => {
  it("has its title over the first section that's written, with what to check in it and in a section's name", () => {
    const e = edit();
    put(e, 1, fees, { first: true, named: { title: ["7"], section: ["8"] } });
    expect(words(e)).toEqual(["Services Agreement", "Fees", "Fees are due monthly.", "A late amount bears 5%."]);
    expect(draftedIn(e.state).map((b) => b.checks)).toEqual([["7"], ["8"], [], ["5"]]);
  });

  it("numbers its sections only where that numbers nobody else's headings", () => {
    const heading = (text: string): DocJSON => ({ type: "heading", attrs: { level: 1 }, content: [{ type: "text", text }] });
    const e = drafted(edit([heading("Background"), para("Ours.")]));
    expect(e.state.doc.attrs.headingNumbering).toBeNull();
    expect(labelsOf(e.state.doc).map((l) => l.label)).toEqual(["1.", "2.", "1."]);
  });

  it("goes above the empty last line when someone is about to type there, and in its place when nobody is", () => {
    const e = edit([para("Ours."), para("")]);
    e.commands.setTextSelection(e.state.doc.content.size - 1);
    Object.defineProperty(e, "isFocused", { value: true });
    put(e, 0, parties);
    e.commands.insertContent("Mine.");
    expect(words(e)).toEqual(["Ours.", "Services Agreement", "This is between A and B.", "Mine."]);
    expect(unread(e)).toEqual(["Services Agreement", "This is between A and B."]);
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

  it("stays through a new style, on each of several, and with what to check", () => {
    const e = drafted();
    const was = draftedIn(e.state).map((b) => [b.checks, b.id]);
    e.commands.selectAll();
    setStyle(e, "normal");
    expect(unread(e)).toEqual(ALL);
    expect(draftedIn(e.state).map((b) => [b.checks, b.id])).toEqual(was);
    setStyle(e, "heading2");
    expect(unread(e)).toEqual(ALL);
    e.chain().toggleBulletList().run();
    expect(unread(e)).toEqual(ALL);
  });

  it("is on both halves of one that's split, what to check with the half that has it, and on two put together", () => {
    const e = edit();
    put(e, 0, [{ kind: "paragraph", text: "Rent is $5,000. It is due monthly.", unsure: ["5,000"] }], { plan: { ...outline, title: "" } });
    const checks = () => draftedIn(e.state).map((b) => b.checks);
    e.chain().setTextSelection(at(e, "It is due")).splitBlock().run();
    expect(unread(e)).toEqual(["Rent is $5,000. ", "It is due monthly."]);
    expect(checks()).toEqual([["5,000"], []]);
    e.commands.joinBackward();
    expect(unread(e)).toEqual(["Rent is $5,000. It is due monthly."]);
    expect(checks()).toEqual([["5,000"]]);
    // In a list too, and a line put in above it is a person's.
    const list = drafted();
    list.chain().setTextSelection(at(list, "bears")).splitListItem("listItem").run();
    expect(unread(list)).toEqual([...ALL.slice(0, 4), "A late amount ", "bears 5%.", ...ALL.slice(5)]);
    expect(draftedIn(list.state).map((b) => b.checks)).toEqual([[], [], [], [], [], ["5"], [], []]);
    e.chain().setTextSelection(1).splitBlock().setTextSelection(1).insertContent("Mine.").run();
    expect(words(e)).toEqual(["Mine.", "Rent is $5,000. It is due monthly."]);
    expect(unread(e)).toEqual(["Rent is $5,000. It is due monthly."]);
    // Joined to a person's own, it's theirs.
    e.chain().setTextSelection(at(e, "Rent is")).joinBackward().run();
    expect(unread(e)).toEqual([]);
  });

  it("stays while a change is only suggested, and goes when that's accepted", () => {
    const e = drafted();
    setSuggesting(e, true);
    e.chain().setTextSelection(at(e, "monthly")).insertContent("each ").run();
    e.commands.deleteRange({ from: at(e, "a year"), to: at(e, "a year") + 6 });
    expect(draftedIn(e.state)).toHaveLength(7);
    rejectAllSuggestions(e);
    expect(unread(e)).toEqual(ALL);
    e.chain().setTextSelection(at(e, "monthly")).insertContent("each ").run();
    acceptAllSuggestions(e);
    expect(words(e)).toContain("Fees are due each monthly.");
    expect(unread(e)).toEqual(ALL.filter((w) => !w.startsWith("Fees are")));
  });

  it("stays through Replace all, which reads nothing", () => {
    const e = drafted();
    setFind(e, "late amount", { matchCase: false, regex: false });
    expect(replaceAll(e, "late sum")).toMatchObject({ replaced: 1 });
    expect(unread(e)).toEqual(ALL.map((w) => w.replace("amount", "sum")));
  });

  it("comes in with a newer save of the text", () => {
    const e = drafted();
    e.commands.insertContentAt(at(e, "monthly"), "each ");
    replaceDocument(e, drafted().getJSON() as DocJSON, { emitUpdate: false });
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
    expect(removeDrafted(e, "d1")).toBe(true);
    expect(words(e)).toEqual(["Services Agreement", "Fees are due monthly in advance."]);
    e.commands.undo();
    expect(words(e)).toHaveLength(7);
    // All of it: a line to type on is left, and nothing of how it was numbered.
    const whole = drafted();
    expect(removeDrafted(whole, "d1")).toBe(true);
    expect(words(whole)).toEqual([""]);
    expect(unread(whole)).toEqual([]);
    expect(whole.state.doc.attrs.headingNumbering).toBeNull();
    expect(removeDrafted(whole, "d1")).toBe(false);
  });

  it("leaves another draft nobody has read, and what someone suggested a change to", () => {
    const e = drafted(drafted(), "d2");
    expect(unread(e)).toEqual([...ALL, ...ALL]);
    setSuggesting(e, true);
    e.chain().setTextSelection(e.state.doc.content.size - 4).insertContent("full ").run();
    expect(removeDrafted(e, "d2")).toBe(true);
    expect(words(e)).toHaveLength(ALL.length + 1);
    expect(words(e).slice(0, ALL.length)).toEqual(ALL);
    expect(e.state.doc.attrs.headingNumbering).toBe("legal");
  });
});

describe("a clause of the library", () => {
  const clause: DocJSON[] = [
    para("In witness whereof:"),
    para(""),
    { type: "horizontalRule" },
    { type: "codeBlock", content: [{ type: "text", text: "By: ____" }] },
    { type: "table", content: [{ type: "tableRow", content: [para("Name"), para("")].map((p) => ({ type: "tableCell", content: [p] })) }] },
  ];

  it("comes out whole, its empty lines, rules, code and table too", () => {
    const e = edit();
    expect(putSection(e, { ...outline, title: "" }, 0, { clause }, { id: "d1", first: true })).toBe(true);
    expect(unread(e)).toEqual(["In witness whereof:", "By: ____", "Name"]);
    expect(removeDrafted(e, "d1")).toBe(true);
    expect(isBlank(e)).toBe(true);
  });

  it("leaves a rule a person put after it", () => {
    const e = edit();
    putSection(e, { ...outline, title: "" }, 0, { clause: [para("In witness whereof:")] }, { id: "d1", first: true });
    e.commands.insertContentAt(e.state.doc.content.size, [{ type: "horizontalRule" }, para("Mine.")]);
    removeDrafted(e, "d1");
    expect(e.state.doc.children.map((n) => n.type.name)).toEqual(["horizontalRule", "paragraph"]);
  });

  it("has what to check in the title over it", () => {
    const e = edit();
    putSection(e, { ...outline, title: "Services for $45,000" }, 0, { clause: [para("Between us.")], named: { title: ["$45,000"], section: [] } }, { id: "d1", first: true });
    expect(draftedIn(e.state).map((b) => b.checks)).toEqual([["$45,000"], []]);
  });
});

describe("a template", () => {
  const template: DocJSON = { type: "doc", content: [para("This agreement is with Marlow.")] };
  const styles = { normal: { fontFamily: "Georgia" } };

  it("keeps the firm's styles when it has none, and has its own when it does", () => {
    const e = edit();
    e.view.dispatch(e.state.tr.setDocAttribute("styles", styles));
    expect(putTemplate(e, template)).toBe(true);
    expect(e.state.doc.attrs.styles).toEqual(styles);
    const own = edit();
    own.view.dispatch(own.state.tr.setDocAttribute("styles", styles));
    putTemplate(own, { ...template, attrs: { styles: { normal: { fontFamily: "Arial" } } } });
    expect(own.state.doc.attrs.styles).toEqual({ normal: { fontFamily: "Arial" } });
  });
});
