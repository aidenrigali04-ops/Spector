import type { DocJSON } from "@spector/core/docs";

/*
 * A document that holds a little of everything a Word file or a PDF must keep, for the converters' tests: a title,
 * numbered headings, legal numbering three levels deep, bullets, a checklist, a table with a header row and merged
 * cells, a footnote, a link, colours, a page break, a table of contents, and a header and footer with page numbers.
 * Synthetic text only.
 */

const t = (text: string, ...marks: (string | { type: string; attrs?: Record<string, unknown> })[]): DocJSON => ({
  type: "text",
  text,
  ...(marks.length ? { marks: marks.map((m) => (typeof m === "string" ? { type: m } : m)) } : {}),
});
const p = (...content: DocJSON[]): DocJSON => ({ type: "paragraph", content });
const item = (...content: DocJSON[]): DocJSON => ({ type: "listItem", content });
const cell = (type: "tableCell" | "tableHeader", text: string, attrs: Record<string, unknown> = {}): DocJSON => ({
  type,
  attrs: { colspan: 1, rowspan: 1, colwidth: null, ...attrs },
  content: [p(t(text))],
});

export const SAMPLE: DocJSON = {
  type: "doc",
  attrs: {
    headingNumbering: "legal",
    header: { type: "doc", content: [{ type: "paragraph", content: [t("Hale & Ortiz LLP — Confidential")] }] },
    footer: {
      type: "doc",
      content: [
        {
          type: "paragraph",
          attrs: { textAlign: "right" },
          content: [t("Page "), { type: "pageNumber" }, t(" of "), { type: "pageCount" }],
        },
      ],
    },
  },
  content: [
    { type: "paragraph", attrs: { namedStyle: "title" }, content: [t("Master Services Agreement")] },
    { type: "tableOfContents", attrs: { style: "page_numbers" } },
    { type: "heading", attrs: { level: 1 }, content: [t("Definitions")] },
    p(
      t("This Agreement is made between "),
      t("Northwind Example Co.", "bold"),
      t(" and "),
      t("Contoso Example LLC", "italic"),
      t(", as set out at "),
      t("example.com", { type: "link", attrs: { href: "https://example.com/terms" } }),
      t("."),
      { type: "footnote", content: [t("As amended on 1 March 2026.")] },
    ),
    {
      type: "orderedList",
      attrs: { scheme: "legal", start: null, continues: false },
      content: [
        item(p(t("Services means the work in Schedule A."))),
        item(
          p(t("Fees means the amounts in Schedule B.")),
          {
            type: "orderedList",
            attrs: { scheme: "legal" },
            content: [item(p(t("including expenses"))), item(p(t("excluding taxes")))],
          },
        ),
      ],
    },
    { type: "heading", attrs: { level: 1 }, content: [t("Obligations")] },
    {
      type: "bulletList",
      content: [item(p(t("Deliver on time."))), item(p(t("Report monthly.", { type: "textStyle", attrs: { color: "#1a73e8" } })))],
    },
    {
      type: "taskList",
      content: [
        { type: "taskItem", attrs: { checked: true }, content: [p(t("Signed by the client"))] },
        { type: "taskItem", attrs: { checked: false }, content: [p(t("Countersigned"))] },
      ],
    },
    { type: "pageBreak" },
    { type: "heading", attrs: { level: 2 }, content: [t("Fees table")] },
    {
      type: "table",
      content: [
        { type: "tableRow", content: [cell("tableHeader", "Item"), cell("tableHeader", "Amount")] },
        { type: "tableRow", content: [cell("tableCell", "Retainer"), cell("tableCell", "$5,000", { align: "right" })] },
        { type: "tableRow", content: [cell("tableCell", "Total due on signing", { colspan: 2 })] },
      ],
    },
    p(t("Closing paragraph.", "underline")),
  ],
};
