// @vitest-environment jsdom
import { numberDocument, type DocJSON } from "@spector/core/docs";
import { Editor, type JSONContent } from "@tiptap/core";
import { afterEach, describe, expect, it } from "vitest";
import { DOC_EXTENSIONS } from "./doc-body";
import { listsFromWord } from "./word-lists";

/*
 * Lists pasted from Word into a real editor. The HTML is as Word puts it on the clipboard: every item a paragraph with
 * its number typed at its start, and the lists' levels in a stylesheet.
 */

const FILLER = `<span style='font:7.0pt "Times New Roman"'>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; </span>`;

/** A list paragraph as Word writes it: its number, or a bullet in a font of signs. */
const item = (label: string, text: string, level = 1, { list = "l0", count = "lfo1", font = "" } = {}) =>
  `<p class=MsoListParagraphCxSpMiddle style='margin-left:${level * 0.5}in;mso-add-space:auto;text-indent:-.25in;mso-list:${list} level${level} ${count}'><![if !supportLists]><span lang=EN-US style='${font ? `font-family:${font};` : ""}mso-bidi-font-family:Calibri'><span style='mso-list:Ignore'>${label}${FILLER}</span></span><![endif]><span lang=EN-US>${text}<o:p></o:p></span></p>`;
const plain = (text: string) => `<p class=MsoNormal><span lang=EN-US>${text}<o:p></o:p></span></p>`;

/** One level of a list in Word's stylesheet: what it prints and how it counts. */
const level = (n: number, text: string, format?: string, list = "l0") =>
  `@list ${list}:level${n}\n\t{${format ? `mso-level-number-format:${format};\n\t` : ""}mso-level-text:"${text}";\n\tmso-level-tab-stop:none;\n\ttext-indent:-.25in;}\n`;

const copied = (levels: string, ...paragraphs: string[]) =>
  `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word"><head><style><!--\n/* List Definitions */\n@list l0\n\t{mso-list-id:1;}\n${levels}--></style></head><body lang=EN-US><!--StartFragment-->${paragraphs.join("\n\n")}<!--EndFragment--></body></html>`;

// jsdom has no clipboard events, and ProseMirror's own way to paste HTML makes one.
if (typeof ClipboardEvent === "undefined") (globalThis as Record<string, unknown>).ClipboardEvent = class extends Event {};

let editor: Editor | null = null;
afterEach(() => {
  editor?.destroy();
  editor = null;
});

function paste(html: string, into?: { content: JSONContent; at: number }): DocJSON {
  editor = new Editor({
    extensions: DOC_EXTENSIONS,
    content: into?.content ?? ({ type: "doc", content: [{ type: "paragraph" }] } satisfies JSONContent),
  });
  if (into) editor.commands.setTextSelection(into.at);
  editor.view.pasteHTML(html);
  return editor.getJSON() as DocJSON;
}

const textIn = (node: DocJSON): string => node.text ?? (node.content ?? []).map(textIn).join("");

/** The document as it reads: each block on a line of its own, its number first, deeper ones set in. */
function reads(doc: DocJSON): string[] {
  const labels = new Map(numberDocument(doc).map((b) => [b.at, b.label]));
  const lines: string[] = [];
  const visit = (node: DocJSON, depth: number, mark: string) => {
    if (node.type === "paragraph" || node.type === "heading") {
      if (textIn(node)) lines.push(`${"  ".repeat(depth)}${mark}${textIn(node)}`);
      return;
    }
    const lists = node.type === "orderedList" || node.type === "bulletList";
    for (const [i, child] of (node.content ?? []).entries()) {
      if (lists) visit(child, depth, node.type === "bulletList" ? "• " : `${labels.get(child)} `);
      else visit(child, node.type === "listItem" && i > 0 ? depth + 1 : depth, i === 0 ? mark : "");
    }
  };
  visit(doc, 0, "");
  return lines;
}

describe("a list copied from Word", () => {
  it("is a list again, with its levels, in Word's own way of numbering", () => {
    const doc = paste(
      copied(
        level(1, "%1\\.") + level(2, "%2\\.", "alpha-lower") + level(3, "%3\\.", "roman-lower"),
        item("1.", "Definitions"),
        item("a.", "Goods", 2),
        item("i.", "Parts", 3),
        item("b.", "Price", 2),
        item("2.", "Delivery"),
      ),
    );
    expect(reads(doc)).toEqual(["1. Definitions", "  a. Goods", "    i. Parts", "  b. Price", "2. Delivery"]);
    expect(JSON.stringify(doc)).not.toContain("indent\":0.");
  });

  it("numbers as a contract's clauses do", () => {
    const doc = paste(
      copied(
        level(1, "%1\\.") + level(2, "%1\\.%2") + level(3, "\\(%3\\)", "alpha-lower") + level(4, "\\(%4\\)", "roman-lower"),
        item("1.", "Term"),
        item("1.1", "Start", 2),
        item("(a)", "on signing;", 3),
        item("(i)", "by both", 4),
        item("(b)", "or on delivery.", 3),
        item("1.2", "End", 2),
        item("2.", "Rent"),
      ),
    );
    expect(doc.content![0]!.attrs).toMatchObject({ scheme: "legal" });
    expect(reads(doc)).toEqual([
      "1. Term",
      "  1.1 Start",
      "    (a) on signing;",
      "      (i) by both",
      "    (b) or on delivery.",
      "  1.2 End",
      "2. Rent",
    ]);
  });

  it("goes by the list's definition where its numbers don't tell which way it counts", () => {
    const outline = level(1, "%1\\.", "roman-upper") + level(2, "%2\\.", "alpha-upper");
    expect(paste(copied(outline, item("I.", "Facts"), item("II.", "Argument"))).content![0]!.attrs).toMatchObject({ scheme: "outline" });
    const clauses = level(1, "%1\\.") + level(2, "%1\\.%2") + level(3, "\\(%3\\)", "alpha-lower");
    expect(paste(copied(clauses, item("1.", "Term"), item("2.", "Rent"))).content![0]!.attrs).toMatchObject({ scheme: "legal" });
    expect(paste(copied("", item("1.", "Term"), item("2.", "Rent"))).content![0]!.attrs).toMatchObject({ scheme: null });
  });

  it("starts where the copied part does, and goes on past a paragraph between its items", () => {
    const doc = paste(copied(level(1, "%1\\."), item("4.", "Notices"), plain("In writing."), item("5.", "Costs"), item("6.", "Law")));
    expect(reads(doc)).toEqual(["4. Notices", "In writing.", "5. Costs", "6. Law"]);
    expect(doc.content![0]!.attrs).toMatchObject({ start: 4 });
    expect(doc.content![2]!.attrs).toMatchObject({ start: null, continues: true });
  });

  it("keeps two lists apart, each from its own start", () => {
    const doc = paste(
      copied(
        level(1, "%1\\.") + level(1, "%1\\.", undefined, "l1"),
        item("1.", "One"),
        item("2.", "Two"),
        plain("And:"),
        item("1.", "First", 1, { list: "l1", count: "lfo2" }),
      ),
    );
    expect(reads(doc)).toEqual(["1. One", "2. Two", "And:", "1. First"]);
  });

  it("makes bullets of Word's signs, and a numbered list under one", () => {
    const symbol = { list: "l2", count: "lfo3", font: "Symbol" };
    const doc = paste(
      copied(
        level(1, "\\F0B7", "bullet", "l2") + level(2, "o", "bullet", "l2") + level(3, "%3\\.", undefined, "l2"),
        item("·", "Invoices", 1, symbol),
        item("o", "Unpaid", 2, { ...symbol, font: `"Courier New"` }),
        item("1.", "March", 3, { ...symbol, font: "" }),
        item("2.", "April", 3, { ...symbol, font: "" }),
        item("·", "Letters", 1, symbol),
      ),
    );
    expect(reads(doc)).toEqual(["• Invoices", "  • Unpaid", "    1. March", "    2. April", "• Letters"]);
    // Without the stylesheet, the sign's font says it's a bullet.
    expect(reads(paste(copied("", item("o", "Unpaid", 1, { font: `"Courier New"` }))))).toEqual(["• Unpaid"]);
  });

  it("changes brackets for points, but never a letter or a figure", () => {
    expect(reads(paste(copied(level(1, "%1\\)"), item("1)", "One"), item("2)", "Two"))))).toEqual(["1. One", "2. Two"]);
    // Docs has no list that starts with (a), counts 1.01 or says Article: those stay as they were typed.
    expect(reads(paste(copied(level(1, "\\(%1\\)", "alpha-lower"), item("(a)", "goods;"), item("(b)", "services."))))).toEqual([
      "(a) goods;",
      "(b) services.",
    ]);
    expect(
      reads(paste(copied(level(1, "Article %1\\.", "roman-upper") + level(2, "%1\\.%2"), item("Article I.", "Term"), item("1.01", "Start", 2)))),
    ).toEqual(["Article I. Term", "1.01 Start"]);
  });

  it("keeps a sign that's part of the number as it was typed", () => {
    expect(reads(paste(copied(level(1, "1-%1"), item("1-1", "One"), item("1-2", "Two"))))).toEqual(["1-1 One", "1-2 Two"]);
    expect(reads(paste(copied(level(1, "§ %1"), item("§ 1", "One"), item("§ 2", "Two"))))).toEqual(["§ 1 One", "§ 2 Two"]);
  });

  it("reads a letter as a letter, not as a Roman hundred", () => {
    const letters = copied(level(1, "%1\\.", "alpha-upper"), item("A.", "One"), plain("Between."), item("B.", "Two"), plain("Between."), item("C.", "Three"));
    expect(reads(paste(letters))).toEqual(["A. One", "Between.", "B. Two", "Between.", "C. Three"]);
  });

  it("keeps the numbers down a table's rows, and on past the table", () => {
    const row = (n: number, text: string) => `<tr><td>${item(`${n}.`, "")}</td><td>${plain(text)}</td></tr>`;
    const cell = (n: number, text: string) => `<tr><td>${item(`${n}.`, text)}</td></tr>`;
    const rows = paste(copied(level(1, "%1\\."), `<table>${cell(1, "Rent")}${cell(2, "Deposit")}${cell(3, "Fees")}</table>`));
    expect(reads(rows)).toEqual(["1. Rent", "2. Deposit", "3. Fees"]);
    const around = paste(copied(level(1, "%1\\."), item("1.", "One"), item("2.", "Two"), `<table>${cell(3, "In the table")}</table>`, item("4.", "After"), item("5.", "Last")));
    expect(reads(around)).toEqual(["1. One", "2. Two", "3. In the table", "4. After", "5. Last"]);
    // A cell with nothing but its number, as a schedule has.
    expect(numberDocument(paste(copied(level(1, "%1\\."), `<table>${row(1, "Rent")}${row(2, "Deposit")}</table>`))).map((b) => b.label)).toEqual(["1.", "2."]);
  });

  it("comes with Word's stylesheet, for the formatting the text has from there, but not a list's indents", () => {
    const made = listsFromWord(copied(level(1, "%1\\."), plain("Title"), item("1.", "One")));
    expect(made).toMatch(/^<style>[\s\S]*@list l0:level1[\s\S]*<\/style><style>p\[data-word-list\]\{margin-left:0in;text-indent:0in\}<\/style>/);
    expect(made).toContain('<ol><li><p class="MsoListParagraphCxSpMiddle"');
    expect(made.match(/data-word-list=/g)).toHaveLength(1);
    // Marked as a list's but with no number in it: nothing to make, so nothing is touched.
    const none = copied("", `<p class=MsoNormal style='mso-list:l0 level1 lfo1'>Text</p>`);
    expect(listsFromWord(none)).toBe(none);
  });

  it("keeps the text's own formatting and links, and a list in a table's cell in the cell", () => {
    const doc = paste(
      copied(
        level(1, "%1\\."),
        `<table><tr><td>${item("1.", `<b>Rent</b> under <a href="https://court.example/rule">the rule</a>`)}</td></tr></table>`,
      ),
    );
    const cell = JSON.stringify(doc.content!.find((n) => n.type === "table"));
    expect(cell).toContain('"orderedList"');
    expect(cell).toContain('"bold"');
    expect(cell).toContain("https://court.example/rule");
    expect(cell).not.toContain("1.");
  });

  it("goes beside the text of a line it's pasted into, with all its numbers", () => {
    const list = copied(level(1, "%1\\."), item("1.", "One"), item("2.", "Two"));
    const line = (text: string) => ({ type: "paragraph", content: [{ type: "text", text }] });
    const agree = "The parties agree:";
    expect(reads(paste(list, { content: { type: "doc", content: [line(agree), line("After.")] }, at: agree.length + 1 }))).toEqual([agree, "1. One", "2. Two", "After."]);
    expect(reads(paste(list, { content: { type: "doc", content: [line(agree)] }, at: 5 }))).toEqual(["The ", "1. One", "2. Two", "parties agree:"]);
    expect(reads(paste(list, { content: { type: "doc", content: [line(agree)] }, at: 1 }))).toEqual(["1. One", "2. Two", agree]);
    // In an item of a list it joins that list.
    const items = { type: "orderedList", content: [{ type: "listItem", content: [line("Zero ")] }] };
    expect(reads(paste(list, { content: { type: "doc", content: [items] }, at: 8 }))).toEqual(["1. Zero One", "2. Two"]);
  });

  it("keeps the format of a paragraph pasted before it into an empty line, and not of one poured into text", () => {
    const title = `<p class=MsoTitle style='text-align:center'>Schedule</p>`;
    const word = `${copied(level(1, "%1\\."), title, item("1.", "One"))}`;
    const first = (doc: DocJSON) => ({ words: textIn(doc.content![0]!), align: doc.content![0]!.attrs?.textAlign ?? null });
    expect(first(paste(word))).toEqual({ words: "Schedule", align: "center" });
    expect(reads(paste(word))).toEqual(["Schedule", "1. One"]);
    const line = { type: "paragraph", content: [{ type: "text", text: "See " }] };
    expect(first(paste(word, { content: { type: "doc", content: [line] }, at: 5 }))).toEqual({ words: "See Schedule", align: null });
    // One paragraph alone is only its words.
    expect(first(paste(title))).toEqual({ words: "Schedule", align: null });
  });

  it("keeps the numbers Word printed under headings that are numbered too", () => {
    const definition = level(1, "%1\\.") + level(2, "%1\\.%2") + level(3, "%1\\.%2\\.%3");
    const list = copied(definition, item("1.", "Pay rent"), item("2.", "Insure"));
    for (const headingNumbering of [null, "legal", "decimal"]) {
      const heading = { type: "heading", attrs: { level: 1 }, content: [{ type: "text", text: "Term" }] };
      const made = paste(list, { content: { type: "doc", attrs: { headingNumbering }, content: [heading, { type: "paragraph" }] }, at: 7 });
      expect([headingNumbering, reads(made).filter((l) => l !== "Term")]).toEqual([headingNumbering, ["1. Pay rent", "2. Insure"]]);
    }
  });

  it("leaves a numbered heading, and anything that isn't from Word, as it was", () => {
    const heading = `<h1 style='mso-list:l0 level1 lfo1'><span style='mso-list:Ignore'>1.${FILLER}</span>Term</h1>`;
    expect(textIn(paste(copied(level(1, "%1\\."), heading)))).toMatch(/^1\.\s+Term$/);
    const google = `<meta charset="utf-8"><ol><li dir="ltr"><p>One</p></li></ol>`;
    expect(listsFromWord(google)).toBe(google);
  });
});
