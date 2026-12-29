// @vitest-environment jsdom
import { FEE_TABLE, markupToDoc, readableBody, type PMDoc } from "@spector/core/agreements";
import { rewritePieces, type DocJSON, type RewrittenPiece } from "@spector/core/docs";
import { Editor } from "@tiptap/core";
import { NodeSelection } from "@tiptap/pm/state";
import { afterEach, describe, expect, it } from "vitest";
import { targetsAt, type Spot } from "../docs/rewrite-selection";
import { AGREEMENT_EXTENSIONS } from "./agreement-editor";
import { goToRead, putInReword } from "./reword-at";

/* A reword on a real draft's editor: only the words that change, as the lawyer's own edit, and never a value or a field. */

let editor: Editor;
afterEach(() => editor.destroy());

const VALUES = { "Client.Name": "Tidewell Marine Supply, Inc." };
const open = (doc: PMDoc) => (editor = new Editor({ extensions: AGREEMENT_EXTENSIONS, content: doc }));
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
/** What the server makes of the selection (it reads values where the text has variables), with its words changed by `edit`. */
function reworded(at: Spot[], edit: (before: string) => string): { pieces: RewrittenPiece[]; at: Spot[] } {
  const targets = targetsAt(editor.state.doc, at);
  const read = rewritePieces(readableBody(body(), VALUES, { client: "Jordan Pike" }) as DocJSON, targets.map((t) => t.target));
  if (!("pieces" in read)) throw new Error(read.bar);
  return { pieces: read.pieces.map(({ text, ...piece }) => ({ ...piece, before: text, after: edit(text) })), at: targets.map((t) => t.spot) };
}
const put = ({ pieces, at }: ReturnType<typeof reworded>) => putInReword(editor, pieces, at);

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

describe("a passage a reword is from", () => {
  it("is found by what the server read, values and all, and a fee table by its lines", () => {
    const doc = markupToDoc("First.\n\nWe act for {{Client.Name}} now.");
    open({ ...doc, content: [...doc.content, { type: FEE_TABLE, attrs: { rows: [{ service: "Lease review", detail: null, charge: "flat", cents: 250_000, quantity: 1 }] } }] });
    const go = (index: number, text: string, label: string | null = null) => goToRead(editor, { index, text, label }, VALUES, {});
    expect(go(1, "We act for Tidewell Marine Supply, Inc. now.")).toBe(true);
    expect(editor.state.doc.textBetween(editor.state.selection.from, editor.state.selection.to)).toMatch(/^We act for/);
    expect(go(1, "We act for somebody else.")).toBe(false);
    // The table is shown and not selected: a key typed would take its place.
    expect(go(2, "Lease review: $2,500.00", "Fee table")).toBe(true);
    expect(editor.state.selection).not.toBeInstanceOf(NodeSelection);
  });
});
