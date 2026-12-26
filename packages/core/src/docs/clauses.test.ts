import { describe, expect, it } from "vitest";
import { checkAgreementBody } from "../agreements/body";
import { markupToDoc, type PMNode } from "../agreements/markup";
import { agreementText } from "../agreements/variables";
import { bullets, footnote, heading, para, type DocJSON } from "./build";
import { clauseBlockers, clauseForAgreements, clauseForDocs, clauseFromDocs, clauseLines, isClauseText, namesToFields } from "./clauses";

const field = (key: string): DocJSON => ({ type: "mergeField", attrs: { key } });
const chip = (label: string): DocJSON => ({ type: "mention", attrs: { kind: "person", id: "p1", label } });
const styled = (text: string, ...marks: { type: string; attrs?: Record<string, unknown> }[]): DocJSON => ({ type: "text", text, marks });
const item = (...content: DocJSON[]): DocJSON => ({ type: "listItem", content });
const legal = (attrs: Record<string, unknown>, ...items: DocJSON[]): DocJSON => ({ type: "orderedList", attrs: { scheme: "legal", start: null, continues: false, ...attrs }, content: items });
const cell = (...content: DocJSON[]): DocJSON => ({ type: "tableCell", attrs: { colspan: 1, rowspan: 1, colwidth: null }, content });
const table = (...rows: DocJSON[][]): DocJSON => ({ type: "table", content: rows.map((cells) => ({ type: "tableRow", content: cells })) });

/** Every body Agreements is given has to pass the check its own editor's bodies do, unchanged. */
const agreed = (blocks: DocJSON[]) => {
  const body = clauseForAgreements(blocks);
  expect(checkAgreementBody(body)).toEqual({ ok: true, doc: body });
  return body;
};

describe("a clause saved from a document", () => {
  it("keeps the numbering scheme and starts its first list again, wherever it was taken from", () => {
    const saved = clauseFromDocs([
      legal({ start: 4 }, item(para("Fees")), item(para("Costs"))),
      para("Between them."),
      legal({ continues: true }, item(para("Interest"))),
    ]);
    expect(saved[0]).toMatchObject({ attrs: { scheme: "legal", start: null, continues: false } });
    expect(saved[2]).toMatchObject({ attrs: { scheme: "legal", continues: true } });
  });

  it("leaves out what belongs to the document: page breaks, a table of contents, empty ends", () => {
    expect(
      clauseFromDocs([para(), { type: "pageBreak" }, para("One."), para(), para("Two."), { type: "tableOfContents", attrs: { style: "links" } }, para("  "), para()]),
    ).toEqual([para("One."), para(), para("Two.")]);
  });

  it("names nobody: a chip is its text, joined to the text around it", () => {
    expect(clauseFromDocs([para("Send it to ", chip("Dana Okafor"), " at once.")])).toEqual([para("Send it to Dana Okafor at once.")]);
  });

  it("keeps merge fields and tables, even with nothing typed in them", () => {
    const empty = table([cell(para()), cell(para())]);
    expect(clauseFromDocs([para(field("Client.Name")), empty])).toEqual([para(field("Client.Name")), empty]);
  });

  it("says what it can't be saved with, once each", () => {
    expect(clauseBlockers([para("Plain."), bullets(["One"])])).toEqual([]);
    expect(
      clauseBlockers([
        para(styled("New", { type: "insertion", attrs: { id: "s1" } })),
        bullets(["One"]),
        { type: "bulletList", content: [item(para("See", footnote("The note.")), para({ type: "image", attrs: { path: "a" } }))] },
        para(styled("Old", { type: "deletion", attrs: { id: "s2" } })),
      ]),
    ).toEqual(["images", "footnotes", "suggestions"]);
    // A change of a whole paragraph is marked on the paragraph.
    expect(clauseBlockers([{ ...para("Centered."), marks: [{ type: "modification", attrs: { id: "s3" } }] }])).toEqual(["suggestions"]);
  });
});

describe("the names in it", () => {
  const names = [
    { key: "Client.Name", name: "Bellhaven" },
    { key: "Matter.Name", name: "Bellhaven v. Orr (2026)" },
    { key: "Matter.Number", name: "7" },
  ];

  it("become merge fields where they stand as words of their own, the longest first, with the text's own marks", () => {
    expect(
      namesToFields([para("BELLHAVEN agrees in ", styled("Bellhaven v. Orr (2026)", { type: "bold" }), ", not Bellhavens. Clause 7."), bullets(["Bellhaven"])], names),
    ).toEqual({
      blocks: [
        para(field("Client.Name"), " agrees in ", { ...field("Matter.Name"), marks: [{ type: "bold" }] }, ", not Bellhavens. Clause 7."),
        { type: "bulletList", content: [item(para(field("Client.Name")))] },
      ],
      found: ["Client.Name", "Matter.Name"],
    });
  });

  it("are found however they were typed: curled or straight, with a space that doesn't break, with or without the comma", () => {
    const orr = [{ key: "Client.Name", name: "O'Neil & Orr Inc." }];
    for (const typed of ["O'Neil & Orr Inc.", "O’Neil & Orr Inc.", "O’Neil\u00a0&\u202fOrr, Inc.", "O'NEIL &  ORR INC."])
      expect(namesToFields([para(`${typed} pays.`)], orr)).toEqual({ blocks: [para(field("Client.Name"), " pays.")], found: ["Client.Name"] });
    expect(namesToFields([para("O’Neil & Orr Inc’s bills")], orr).blocks).toEqual([para(field("Client.Name"), "’s bills")]);
    expect(namesToFields([para("See 2026‑0001.")], [{ key: "Matter.Number", name: "2026-0001" }]).found).toEqual(["Matter.Number"]);
  });

  it("aren't the ordinary words a short one is spelled like, or part of a figure", () => {
    const lease = [
      { key: "Matter.Name", name: "Lease" },
      { key: "Matter.Number", name: "200" },
    ];
    const blocks = [para("The lease costs $1,200, or $200 with 200% interest and 200.50 in fees, not 200,000.")];
    expect(namesToFields(blocks, lease)).toEqual({ blocks, found: [] });
    expect(namesToFields([para("LEASE no. 200, the Lease")], lease)).toEqual({
      blocks: [para(field("Matter.Name"), " no. ", field("Matter.Number"), ", the ", field("Matter.Name"))],
      found: ["Matter.Name", "Matter.Number"],
    });
  });

  it("are left when there are none, and in code", () => {
    const blocks = [para("The client agrees."), { type: "codeBlock", content: [{ type: "text", text: "Bellhaven" }] }];
    expect(namesToFields(blocks, names)).toEqual({ blocks, found: [] });
    expect(namesToFields(blocks, [])).toEqual({ blocks, found: [] });
  });
});

describe("a clause line by line", () => {
  it("has the numbers, bullets and rows a document would draw", () => {
    expect(
      clauseLines([
        heading(1, "Fees"),
        para(),
        legal({}, item(para("Hourly"), para("In tenths."), legal({}, item(para("Partners"))))),
        bullets(["A point"]),
        { type: "taskList", content: [{ type: "taskItem", attrs: { checked: true }, content: [para("Signed")] }] },
        table([cell(para("Work")), cell(para("Rate"), para("an hour"))]),
      ]),
    ).toEqual([
      { kind: "heading", label: null, depth: 0, text: "Fees" },
      { kind: "text", label: "1.", depth: 1, text: "Hourly" },
      { kind: "text", label: null, depth: 1, text: "In tenths." },
      { kind: "text", label: "1.1", depth: 2, text: "Partners" },
      { kind: "text", label: "•", depth: 1, text: "A point" },
      { kind: "text", label: "☑", depth: 1, text: "Signed" },
      { kind: "row", label: null, depth: 0, text: "Work | Rate an hour" },
    ]);
  });
});

describe("what may be saved", () => {
  it("is blocks of the kinds a document holds", () => {
    expect(isClauseText([para("One ", field("Client.Name")), legal({}, item(para("Two"))), table([cell(para())]), { type: "horizontalRule" }])).toBe(true);
    for (const wrong of [null, "text", {}, [], [null], [{ type: "script" }], [{ type: "text", text: "loose" }], [para(chip("Dana"))], [{ type: "paragraph", content: [{ type: "text", text: "" }] }], [{ type: "paragraph", content: "x" }], [{ type: "paragraph", attrs: [] }], [para(styled("a", { type: "insertion" }))]])
      expect(isClauseText(wrong), JSON.stringify(wrong)).toBe(false);
  });
});

describe("a clause from Docs, as Agreements reads it", () => {
  it("keeps the words, headings, lists and the three marks, and drops the rest of the formatting", () => {
    expect(
      agreed([
        { ...heading(2, "Fees"), attrs: { level: 2, textAlign: "center" } },
        para("The ", styled("Client", { type: "bold" }, { type: "textStyle", attrs: { color: "#f00" } }), styled(" pays", { type: "textStyle", attrs: { color: "#f00" } }), " ", field("Fee.Rate"), "."),
        legal({}, item(para("Hourly"), legal({}, item(para("In tenths")))), item(para("Fixed"))),
      ]),
    ).toEqual({
      type: "doc",
      content: [
        { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Fees" }] },
        {
          type: "paragraph",
          content: [
            { type: "text", text: "The " },
            { type: "text", text: "Client", marks: [{ type: "bold" }] },
            { type: "text", text: " pays " },
            { type: "agreementVariable", attrs: { key: "Fee.Rate" } },
            { type: "text", text: "." },
          ],
        },
        {
          type: "orderedList",
          attrs: { start: 1 },
          content: [
            {
              type: "listItem",
              content: [
                { type: "paragraph", content: [{ type: "text", text: "Hourly" }] },
                { type: "orderedList", attrs: { start: 1 }, content: [{ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "In tenths" }] }] }] },
              ],
            },
            { type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "Fixed" }] }] },
          ],
        },
      ],
    });
  });

  it("writes a table a line a row, with its fields still fields", () => {
    const body = agreed([
      table(
        [cell(para("Work")), cell(para("Rate"))],
        [cell(para("Drafting"), para("and review")), cell(para(field("Fee.Rate")))],
        [cell(para()), cell(para())],
      ),
    ]);
    expect(agreementText(body)).toBe("Work | Rate\nDrafting and review | [Fee.Rate]");
  });

  it("starts each list at the number the document gave it, so one that goes on goes on", () => {
    const body = agreed([
      legal({}, item(para("Fees")), item(para("Costs"), legal({}, item(para("Filing"))), para("and"), legal({}, item(para("Travel"))))),
      para("Between them."),
      legal({ continues: true }, item(para("Interest"))),
      legal({ start: 9 }, item(para("Notices"))),
      { type: "orderedList", attrs: { scheme: "decimal", start: null, continues: true }, content: [item(para("Another kind"))] },
    ]);
    const starts = (nodes: PMNode[]): unknown[] => nodes.flatMap((n) => [...(n.type === "orderedList" ? [n.attrs!.start] : []), ...starts(n.content ?? [])]);
    expect(starts(body.content)).toEqual([1, 1, 2, 3, 9, 1]);
  });

  it("holds its text as an editor would, so saving it there unchanged changes nothing", () => {
    const body = agreed([table([cell(para("Work")), cell(para(styled("Rate", { type: "bold" })), para("a", { type: "hardBreak" }, "b"))])]);
    expect(body.content).toEqual([
      {
        type: "paragraph",
        content: [
          { type: "text", text: "Work | " },
          { type: "text", text: "Rate", marks: [{ type: "bold" }] },
          { type: "text", text: " a b" },
        ],
      },
    ]);
  });

  it("reads quotes, code and checklists as text, and rules as nothing", () => {
    const body = agreed([
      { type: "blockquote", content: [para("Quoted.")] },
      { type: "codeBlock", attrs: { language: null }, content: [{ type: "text", text: "a\n\nb" }] },
      { type: "taskList", content: [{ type: "taskItem", attrs: { checked: true }, content: [para("Signed")] }] },
      { type: "horizontalRule" },
    ]);
    expect(agreementText(body)).toBe("Quoted.\na\n\nb\nSigned");
    expect(body.content.map((n) => n.type)).toEqual(["paragraph", "paragraph", "bulletList"]);
  });

  it("keeps a table's lines whole when a cell is empty or broken over lines", () => {
    const body = agreed([table([cell(para("One", { type: "hardBreak" }, "line")), cell(para()), cell({ type: "bulletList", content: [item(para("a")), item(para("b"))] })])]);
    expect(agreementText(body)).toBe("One line | a b");
  });

  it("is a body even when nothing is left", () => {
    expect(agreed([{ type: "horizontalRule" }])).toEqual({ type: "doc", content: [{ type: "paragraph" }] });
  });

  it("starts a list item that begins with another kind of block with a paragraph", () => {
    const body = agreed([{ type: "bulletList", content: [item(heading(1, "Term"))] }]);
    expect(body.content[0]!.content![0]!.content!.map((n) => n.type)).toEqual(["paragraph", "heading"]);
  });
});

describe("an Agreements clause in a document", () => {
  it("is the same words and shape, a variable as its merge field and a signing field by name", () => {
    const blocks = clauseForDocs({
      type: "doc",
      content: [
        { type: "heading", attrs: { level: 1 }, content: [{ type: "text", text: "Term" }] },
        { type: "paragraph", content: [{ type: "text", text: "For " }, { type: "agreementVariable", attrs: { key: "Client.Name" } }] },
        { type: "orderedList", attrs: { start: 3 }, content: [{ type: "listItem", content: [{ type: "paragraph" }] }] },
        {
          type: "paragraph",
          content: [
            { type: "text", text: "Signed " },
            { type: "agreementField", attrs: { id: "a", kind: "signature", role: "client", required: true, label: null } },
            { type: "agreementField", attrs: { id: "b", kind: "text", role: "firm", required: true, label: "Title" } },
          ],
        },
      ],
    });
    expect(blocks).toEqual([
      heading(1, "Term"),
      para("For ", field("Client.Name")),
      { type: "orderedList", attrs: { start: 3 }, content: [{ type: "listItem", content: [{ type: "paragraph" }] }] },
      para("Signed [Client signature][Title]"),
    ]);
  });

  it("comes back as it was, when it holds only what both have", () => {
    const body = markupToDoc("# Term\n\nThis **ends** on {{Matter.CloseDate}}.\n\n1. First\n2. Second\n\n- A point");
    expect(clauseForAgreements(clauseForDocs(body))).toEqual(body);
  });
});
