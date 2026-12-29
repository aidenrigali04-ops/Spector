// @vitest-environment jsdom
import { agreementPassages, FEE_TABLE, markupToDoc, readableBody, type PMDoc } from "@spector/core/agreements";
import { rewritePieces, type DocJSON, type RewrittenPiece } from "@spector/core/docs";
import { Editor } from "@tiptap/core";
import { NodeSelection } from "@tiptap/pm/state";
import { afterEach, describe, expect, it } from "vitest";
import { targetsAt, type Spot } from "../docs/rewrite-selection";
import { AGREEMENT_EXTENSIONS } from "./agreement-editor";
import { goToBlank } from "./go-to-blank";
import { goToRead, putInReword } from "./reword-at";

/* A reword on a real draft's editor: only the words that change, as the lawyer's own edit, and never a value or a field. */

let editor: Editor;
const editors: Editor[] = [];
// Every one: an editor left open looks at the page again once the page is gone.
afterEach(() => editors.splice(0).forEach((e) => e.destroy()));

const VALUES = { "Client.Name": "Tidewell Marine Supply, Inc." };
const READS = { values: VALUES, roles: { client: "Jordan Pike" } };
const open = (doc: PMDoc) => {
  editors.push((editor = new Editor({ extensions: AGREEMENT_EXTENSIONS, content: doc })));
};
const markup = (text: string) => open(markupToDoc(text));
const body = () => editor.getJSON() as PMDoc;
const lines = () => (body().content ?? []).map((b) => (b.content ?? []).map((n) => n.text ?? `<${n.attrs?.key ?? n.attrs?.kind}>`).join(""));
/** Every paragraph that has one of these words in it, whole. */
const spots = (...having: string[]): Spot[] => {
  const out: Spot[] = [];
  editor.state.doc.descendants((node, pos) => {
    if (node.isTextblock && having.some((w) => node.textContent.includes(w))) out.push({ from: pos + 1, to: pos + 1 + node.content.size });
    return !node.isTextblock;
  });
  return out;
};
/** Each fee table's place, and its first service. */
const tables = (): Map<number, string> => {
  const out = new Map<number, string>();
  editor.state.doc.descendants((n, pos) => void (n.type.name === FEE_TABLE && out.set(pos, n.attrs.rows[0].service)));
  return out;
};
/** What the server makes of the selection (it reads values where the text has variables), with its words changed by `edit`. */
function reworded(at: Spot[], edit: (before: string) => string): { pieces: RewrittenPiece[]; at: Spot[] } {
  const targets = targetsAt(editor.state.doc, at);
  const read = rewritePieces(readableBody(body(), READS.values, READS.roles) as DocJSON, targets.map((t) => t.target));
  if (!("pieces" in read)) throw new Error(read.bar);
  return { pieces: read.pieces.map(({ text, ...piece }) => ({ ...piece, before: text, after: edit(text) })), at: targets.map((t) => t.spot) };
}
const put = ({ pieces, at }: ReturnType<typeof reworded>) => putInReword(editor, pieces, at, READS);

describe("a reword the lawyer uses", () => {
  it("changes only the words that change, around the values and fields in the text, and one undo takes it back", () => {
    markup("We will bill {{Client.Name}} each month. Each bill is due in **30 days** and [[initials:client]] agrees.");
    const before = body();
    editor.commands.insertContentAt(editor.state.doc.content.size - 1, " Thanks.");
    expect(put(reworded(spots("bill"), (s) => s.replace("each month", "monthly").replace("30 days", "15 days")))).toBe(true);
    expect(lines()).toEqual(["We will bill <Client.Name> monthly. Each bill is due in 15 days and <initials> agrees. Thanks."]);
    const paragraph = body().content[0]!.content!;
    // The field is the one that was there, and new words look like those they took the place of.
    expect(paragraph.find((n) => n.type === "agreementField")).toEqual(before.content[0]!.content!.find((n) => n.type === "agreementField"));
    expect(paragraph.find((n) => n.text?.includes("15"))?.marks).toEqual([{ type: "bold" }]);
    expect(JSON.stringify(body())).not.toMatch(/Tidewell|suggest|insertion|deletion/);
    editor.commands.undo();
    // What was typed just before stays.
    expect(lines()).toEqual(["We will bill <Client.Name> each month. Each bill is due in 30 days and <initials> agrees. Thanks."]);
  });

  it("goes in paragraph by paragraph, each in its own place", () => {
    markup("The Firm will act.\n\nThe Client will pay.\n\nThe Firm will report.");
    expect(put(reworded(spots("Firm", "Client"), (s) => s.replace("will", "shall promptly")))).toBe(true);
    expect(lines()).toEqual(["The Firm shall promptly act.", "The Client shall promptly pay.", "The Firm shall promptly report."]);
  });

  it("changes nothing when the text isn't what was reworded any more, or can't be changed", () => {
    markup("We will bill {{Client.Name}} each month.\n\nAnother.");
    const made = reworded(spots("bill"), (s) => s.replace("each month", "monthly"));
    editor.setEditable(false);
    expect(put(made)).toBe(false);
    editor.setEditable(true);
    editor.commands.insertContentAt(4, "gladly ");
    expect(put(made)).toBe(false);
    expect(lines()[0]).toContain("gladly");
    // The same words with a value taken out from between them.
    markup("We will bill {{Client.Name}} each month.");
    const again = reworded(spots("bill"), (s) => s.replace("each month", "monthly"));
    let chip = -1;
    editor.state.doc.descendants((n, pos) => void (n.type.name === "agreementVariable" && (chip = pos)));
    editor.commands.deleteRange({ from: chip, to: chip + 1 });
    expect(put(again)).toBe(false);
    // One that changes nothing isn't an edit: there's nothing to save.
    expect(put(reworded(spots("bill"), (s) => s))).toBe(false);
  });
});

describe("a reword whose value or field was swapped for another", () => {
  const swapped = (text: string, attrs: Record<string, unknown>) => {
    markup(text);
    const made = reworded(spots("agrees"), (s) => s.replace("agrees", "accepts"));
    let chip = -1;
    editor.state.doc.descendants((n, pos) => void (n.type.name.startsWith("agreement") && (chip = pos)));
    const node = editor.state.doc.nodeAt(chip)!;
    editor.view.dispatch(editor.state.tr.setNodeMarkup(chip, null, { ...node.attrs, ...attrs }));
    return put(made);
  };

  it("doesn't go in around the new one", () => {
    expect(swapped("{{Client.Name}} agrees.", { key: "Matter.Name" })).toBe(false);
    expect(swapped("[[initials:client]] agrees.", { role: "firm" })).toBe(false);
    expect(swapped("[[initials:client]] agrees.", { kind: "date" })).toBe(false);
    expect(lines()).toEqual(["<date> agrees."]);
    expect(swapped("{{Client.Name}} agrees.", {})).toBe(true);
  });
});

describe("a blank left in the text", () => {
  it("is selected to write over, past the values before it, and the text's start is shown when it's gone", () => {
    markup("Fees.\n\n{{Client.Name}} pays [NEEDED: the retainer] by [NEEDED: the due date], at [Hourly rate]. [Initials, for Client to fill in]");
    const selected = () => editor.state.doc.textBetween(editor.state.selection.from, editor.state.selection.to);
    goToBlank(editor, "the due date");
    expect(selected()).toBe("[NEEDED: the due date]");
    goToBlank(editor, "the retainer");
    expect(selected()).toBe("[NEEDED: the retainer]");
    goToBlank(editor, "Hourly rate");
    expect(selected()).toBe("[Hourly rate]");
    goToBlank(editor, "Initials from Client");
    expect(selected()).toBe("[Initials, for Client to fill in]");
    goToBlank(editor, "the governing law");
    expect([selected(), editor.state.selection.from]).toEqual(["", 1]);
  });
});

describe("a passage a reword is from", () => {
  it("is found by what the server read, values and all, and a fee table by its lines", () => {
    const doc = markupToDoc("First.\n\nWe act for {{Client.Name}} now.");
    open({ ...doc, content: [...doc.content, { type: FEE_TABLE, attrs: { rows: [{ service: "Lease review", detail: null, charge: "flat", cents: 250_000, quantity: 1 }] } }] });
    const go = (index: number, text: string, label: string | null = null) => goToRead(editor, { index, text, label }, READS);
    expect(go(1, "We act for Tidewell Marine Supply, Inc. now.")).toBe(true);
    expect(editor.state.doc.textBetween(editor.state.selection.from, editor.state.selection.to)).toMatch(/^We act for/);
    expect(go(1, "We act for somebody else.")).toBe(false);
    // The table is shown and not selected: a key typed would take its place.
    expect(go(2, "Lease review | Flat fee | $2,500.00", "Fee table")).toBe(true);
    expect(editor.state.selection).not.toBeInstanceOf(NodeSelection);
  });

  it("is the fee table that says it, past an empty paragraph, and not found once its line is gone", () => {
    const fees = (service: string, cents: number) => ({ type: FEE_TABLE, attrs: { rows: [{ service, detail: null, charge: "flat", cents, quantity: 1 }] } });
    const doc = markupToDoc("First.");
    open({ ...doc, content: [{ type: "paragraph" }, ...doc.content, fees("Lease review", 250_000), { type: "paragraph" }, fees("Filing", 90_000)] });
    const { passages } = agreementPassages(body(), READS.values);
    // Each number is one passage's alone.
    expect(new Set(passages.map((p) => p.index)).size).toBe(passages.length);
    const shown: string[] = [];
    for (const [pos, name] of [...tables()]) {
      const button = document.createElement("button");
      button.addEventListener("focus", () => shown.push(name));
      (editor.view.nodeDOM(pos) as HTMLElement).replaceChildren(button);
    }
    document.body.append(editor.view.dom);
    const go = (text: string) => goToRead(editor, { index: 0, text, label: "Fee table" }, READS);
    expect(go("Filing | Flat fee | $900.00")).toBe(true);
    expect(go("Lease review | Flat fee | $2,500.00")).toBe(true);
    expect(shown).toEqual(["Filing", "Lease review"]);
    expect(go("Travel | Flat fee | $100.00")).toBe(false);
    editor.view.dom.remove();
  });
});
