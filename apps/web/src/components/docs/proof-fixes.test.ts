// @vitest-environment jsdom
import { bodyText, doc, para, proofAround, proofPart, type DocFix, type DocJSON } from "@spector/core/docs";
import { Editor } from "@tiptap/core";
import { afterEach, describe, expect, it } from "vitest";
import { DOC_EXTENSIONS } from "./doc-body";
import { DocChips } from "./extensions/mention";
import { acceptAllSuggestions, rejectAllSuggestions, setSuggesting, Suggesting, suggestionsIn } from "./extensions/suggestions";
import { blockAt, blockFrom, carryFixes, carryPlace, makeFixes, placeFixes, type PlacedFix } from "./proof-fixes";

/* What a proofread found, in a real editor: found where it was read, followed as the text is edited, and made one at a time or together. */

let editor: Editor | null = null;
let placed: readonly PlacedFix[] = [];
const me = { id: "00000000-0000-4000-8000-00000000000d", name: "Dana Okafor" };
afterEach(() => {
  editor?.destroy();
  editor = null;
});
/** The document open, with these fixes ("was > now", each in the first paragraph that has it) followed as it's edited. */
function open(content: DocJSON, ...fixes: string[]): Editor {
  const e = (editor = new Editor({ extensions: [...DOC_EXTENSIONS, DocChips({ onOpen: () => undefined, items: () => [], render: () => ({}) }), Suggesting.configure({ author: () => me })], content }));
  placed = placeFixes(e.state.doc, found(content, ...fixes));
  e.on("transaction", ({ transaction }) => void (placed = carryFixes(transaction, placed)));
  return e;
}
const found = (content: DocJSON, ...fixes: string[]): DocFix[] =>
  fixes.map((line) => {
    const [was, now] = line.split(" > ") as [string, string];
    const piece = proofPart(content).pieces.find((p) => p.text.includes(was))!;
    const at = piece.text.indexOf(was);
    return { index: piece.index, start: piece.at[at]!, end: piece.at[at + was.length - 1]! + 1, was, now, ...proofAround(piece, at, at + was.length) };
  });
const states = () => placed.map((p) => p.state);
const text = () => bodyText(editor!.getJSON() as DocJSON);
const LETTER = () => doc(para("We recieve it. Pay the the fee."), para("It are due."));
const ALL = ["recieve > receive", "the the > the", "are > is"];
/** Just before `words` in the document. */
const before = (words: string) => {
  let at = -1;
  editor!.state.doc.descendants((node, pos) => {
    if (at < 0 && node.isText && node.text!.includes(words)) at = pos + node.text!.indexOf(words);
  });
  return at;
};

describe("a proofread's fixes", () => {
  it("are found where they were read, or by the words around them when the text has moved", () => {
    const fixes = found(LETTER(), ...ALL);
    const e = open(LETTER());
    const at = (all: readonly PlacedFix[]) => all.map((p) => (p.state === "open" ? e.state.doc.textBetween(p.from, p.to) : p.state));
    expect(at(placeFixes(e.state.doc, fixes))).toEqual(["recieve", "the the", "are"]);
    e.commands.insertContentAt(0, "<p>New first line.</p>");
    expect(at(placeFixes(e.state.doc, fixes))).toEqual(["recieve", "the the", "are"]);
    // Someone put one right before the answer came, and there are two of another now.
    e.commands.insertContentAt({ from: before("recieve"), to: before("recieve") + 7 }, "receive");
    e.commands.insertContentAt(e.state.doc.content.size, "<p>It are due.</p>");
    expect(at(placeFixes(e.state.doc, fixes))).toEqual(["gone", "gone", "gone"]);
  });

  it("are made one at a time, each a step to undo, and undone they're open again", () => {
    const e = open(LETTER(), ...ALL);
    expect(makeFixes(e, [placed[0]!])).toBe(1);
    expect(text()).toBe("We receive it. Pay the the fee.\nIt are due.");
    expect(states()).toEqual(["fixed", "open", "open"]);
    makeFixes(e, [placed[1]!]);
    e.commands.undo();
    expect(text()).toBe("We receive it. Pay the the fee.\nIt are due.");
    expect(states()).toEqual(["fixed", "open", "open"]);
    e.commands.undo();
    expect(states()).toEqual(["open", "open", "open"]);
  });

  it("are made together as one step", () => {
    const e = open(LETTER(), ...ALL);
    expect(makeFixes(e, placed)).toBe(3);
    expect(text()).toBe("We receive it. Pay the fee.\nIt is due.");
    expect(states()).toEqual(["fixed", "fixed", "fixed"]);
    // Made already, there's nothing to make.
    expect(makeFixes(e, placed)).toBe(0);
    e.commands.undo();
    expect(text()).toBe(bodyText(LETTER()));
    expect(states()).toEqual(["open", "open", "open"]);
  });

  it("are followed as the text around them is edited, and given up when their words are", () => {
    const e = open(LETTER(), ...ALL);
    e.commands.insertContentAt(before("recieve"), "will ");
    e.commands.insertContentAt(before("t. Pay") + 1, "s");
    expect(states()).toEqual(["open", "open", "open"]);
    // Run into something typed, it's another word.
    e.commands.insertContentAt(before(" its."), "d");
    expect(states()).toEqual(["gone", "open", "open"]);
    e.commands.undo();
    expect(states()).toEqual(["open", "open", "open"]);
    e.commands.insertContentAt(before("cieve"), "x");
    expect(states()).toEqual(["gone", "open", "open"]);
    e.commands.undo();
    // Put right by hand, it's fixed.
    e.commands.insertContentAt({ from: before("are due"), to: before("are due") + 3 }, "is");
    expect(states()[2]).toBe("fixed");
    makeFixes(e, [placed[1]!]);
    e.commands.insertContentAt(before(" fee."), " late");
    expect(states()[1]).toBe("fixed");
    e.commands.deleteRange({ from: 0, to: e.state.doc.child(0).nodeSize });
    expect(states()).toEqual(["gone", "gone", "fixed"]);
  });

  it("aren't made again where someone put the slip right by typing beside it", () => {
    for (const [text, fix, at, typed, reads] of [
      ["Send a invoice now.", "a > an", " invoice", "n", "Send an invoice now."],
      ["It is subject the terms.", "subject > subject to", " the terms", " to", "It is subject to the terms."],
      ["It is subject the terms.", "subject > subject to", "the terms", "to ", "It is subject to the terms."],
      ["Resolve terms here.", "terms > the terms", "terms", "the ", "Resolve the terms here."],
      ["Pay it each month", "month > month.", null, ".", "Pay it each month."],
    ] as const)
      for (const suggesting of [false, true]) {
        const e = open(doc(para(text)), fix);
        expect(states(), text).toEqual(["open"]);
        setSuggesting(e, suggesting);
        e.view.dispatch(e.state.tr.insertText(typed, at ? before(at) : e.state.doc.content.size - 1));
        expect(states(), `${text} + ${typed}`).toEqual(["fixed"]);
        expect(makeFixes(e, placed)).toBe(0);
        expect(bodyText(e.getJSON() as DocJSON)).toBe(reads);
        e.destroy();
      }
    // Typed before the word, it's part of another one.
    const e = open(doc(para("Send it form here.")), "form > from");
    e.view.dispatch(e.state.tr.insertText("con", before("form")));
    expect(states()).toEqual(["gone"]);
  });

  it("go to the paragraph they were read in, or nowhere", () => {
    const at = (e: Editor, all: readonly PlacedFix[]) => all.map((p) => (p.state === "open" ? e.state.doc.resolve(p.from).parent.textContent : p.state));
    // A line added above, meanwhile: the paragraph with that number is another one now, with the same word there.
    const fees = doc(para("Heading."), para("The fees are due in May."), para("The rent are due in May."));
    const [rent] = found(fees, "rent are > rent is").map((f) => ({ ...f, start: f.start + 5, was: "are", now: "is", before: "The rent " }));
    let e = open(doc(para("New."), ...fees.content!));
    expect(at(e, placeFixes(e.state.doc, [rent!]))).toEqual(["The rent are due in May."]);
    e.destroy();
    // Its own paragraph gone, a word like it inside another isn't it.
    const [due] = found(doc(para("do")), "do > due");
    e = open(doc(para("It was undone.")));
    expect(at(e, placeFixes(e.state.doc, [due!]))).toEqual(["gone"]);
    e.destroy();
    // The same paragraph twice: the one it was read in.
    e = open(doc(para("It are due."), para("It are due.")));
    const second = found(doc(para("It are due."), para("x")), "are > is").map((f) => ({ ...f, index: 1 }));
    expect(placeFixes(e.state.doc, second)[0]!.from).toBeGreaterThan(e.state.doc.child(0).nodeSize);
  });

  it("are found and made beside a chip, a footnote, a line break and what's only suggested", () => {
    const t = (text: string, ...marks: string[]) => ({ type: "text", text, ...(marks.length ? { marks: marks.map((type) => ({ type, ...(type === "deletion" ? { attrs: { id: "s1" } } : {}) })) } : {}) });
    const content: DocJSON = doc({
      type: "paragraph",
      content: [t("We recieve "), { type: "mention", attrs: { kind: "client", id: "c1", label: "Bellhaven Marine" } }, t(" and pay"), { type: "footnote", content: [t("Monthly.")] }, t(" the the fee."), { type: "hardBreak" }, t("It are due"), t(" soon", "deletion"), t(".")],
    });
    const fixes = found(content, ...ALL);
    const e = open(content, ...ALL);
    expect(states()).toEqual(["open", "open", "open"]);
    e.commands.insertContentAt(0, "<p>It are due.</p>");
    expect(placeFixes(e.state.doc, fixes).map((p) => p.state)).toEqual(["open", "open", "open"]);
    expect(makeFixes(e, placed)).toBe(3);
    expect(text().split("\n").slice(1).join(" ")).toMatch(/^We receive @?Bellhaven Marine and pay.* the fee\. It is due/);
    expect(text()).toMatch(/^It are due\.\n/);
  });

  it("know where the rest of a long document starts, whatever was edited before it", () => {
    const e = open(doc(para("One."), para("Two."), para("Three."), para("Four.")));
    let rest = blockAt(e.state.doc, 2)!;
    e.on("transaction", ({ transaction }) => void (rest = carryPlace(transaction, rest)));
    const starts = () => e.state.doc.maybeChild(blockFrom(e.state.doc, rest))?.textContent;
    e.commands.deleteRange({ from: 0, to: e.state.doc.child(0).nodeSize });
    expect(starts()).toBe("Three.");
    e.commands.insertContentAt(0, "<p>New.</p><p>Newer.</p>");
    expect(starts()).toBe("Three.");
    const three = e.state.doc.child(0).nodeSize + e.state.doc.child(1).nodeSize + e.state.doc.child(2).nodeSize;
    e.commands.deleteRange({ from: three, to: three + e.state.doc.child(3).nodeSize });
    expect(starts()).toBe("Four.");
  });

  it("are the person's suggestions in Suggesting, each accepted or rejected by itself", () => {
    const e = open(LETTER(), ...ALL);
    setSuggesting(e, true);
    makeFixes(e, placed);
    expect(suggestionsIn(e.state.doc)).toHaveLength(3);
    expect(states()).toEqual(["fixed", "fixed", "fixed"]);
    rejectAllSuggestions(e);
    expect(text()).toBe(bodyText(LETTER()));
    expect(states()).toEqual(["open", "open", "open"]);
    makeFixes(e, [placed[2]!]);
    acceptAllSuggestions(e);
    expect(text()).toBe("We recieve it. Pay the the fee.\nIt is due.");
    expect(states()).toEqual(["open", "open", "fixed"]);
  });

  it("leave the look of the words as it is, where only half of them has it", () => {
    const bold = { type: "text", text: "partys", marks: [{ type: "bold" }] };
    const content: DocJSON = doc({ type: "paragraph", content: [{ type: "text", text: "Both " }, bold, { type: "text", text: " agrees." }] });
    const e = open(content, "partys agrees. > parties agree.");
    makeFixes(e, placed);
    expect(text()).toBe("Both parties agree.");
    expect(e.getHTML()).toContain("<strong>part");
    expect(e.getHTML()).not.toMatch(/<strong>[^<]*agree/);
    expect(states()).toEqual(["fixed"]);
  });

  it("aren't made in a document that can't be edited", () => {
    const e = open(LETTER(), ...ALL);
    e.setEditable(false);
    expect(makeFixes(e, placed)).toBe(0);
    expect(text()).toBe(bodyText(LETTER()));
  });
});
