import { describe, expect, it } from "vitest";
import { doc, para, type DocJSON } from "./build";
import {
  asRejected,
  attachmentHeader,
  downloadName,
  hasSuggestions,
  leftOutHeader,
  leftOutWords,
  MAX_FILE_NAME,
  MAX_WORD_UPLOAD_BYTES,
  titleFromFileName,
  wordUploadProblem,
} from "./export";
import { numberingLevel } from "./numbering";

const by = { id: "s1", by: null, name: "Dana" };
const text = (t: string): DocJSON => ({ type: "text", text: t });
const inserted = (t: string): DocJSON => ({ type: "text", text: t, marks: [{ type: "insertion", attrs: by }] });
const deleted = (t: string): DocJSON => ({ type: "text", text: t, marks: [{ type: "deletion", attrs: by }] });

describe("asRejected", () => {
  it("leaves a document without suggestions as it is", () => {
    const content = doc(para("Plain."));
    expect(hasSuggestions(content)).toBe(false);
    expect(asRejected(content)).toBe(content);
  });

  it("leaves out insertions, keeps deletions as plain text and ignores modifications", () => {
    const content = doc({
      type: "paragraph",
      content: [
        text("Kept "),
        inserted("new "),
        deleted("old "),
        {
          type: "text",
          text: "bold",
          marks: [
            { type: "bold" },
            { type: "modification", attrs: { ...by, type: "format", attrName: "bold", previousValue: null, newValue: true } },
          ],
        },
      ],
    });
    expect(hasSuggestions(content)).toBe(true);
    expect(asRejected(content)).toEqual(
      doc({
        type: "paragraph",
        content: [text("Kept "), { type: "text", text: "old " }, { type: "text", text: "bold", marks: [{ type: "bold" }] }],
      }),
    );
  });

  it("drops an inserted block, and a list or table left empty by it", () => {
    const item = (t: DocJSON): DocJSON => ({ type: "listItem", content: [{ type: "paragraph", content: [t] }] });
    const content = doc(
      para("Before."),
      { type: "paragraph", marks: [{ type: "insertion", attrs: by }], content: [text("A new paragraph.")] },
      { type: "bulletList", content: [{ ...item(text("Only item")), marks: [{ type: "insertion", attrs: by }] }] },
      {
        type: "table",
        content: [
          {
            type: "tableRow",
            marks: [{ type: "insertion", attrs: by }],
            content: [{ type: "tableCell", content: [para("New row")] }],
          },
        ],
      },
      { type: "orderedList", content: [item(inserted("All of it new"))] },
    );
    expect(asRejected(content)).toEqual(
      doc(para("Before."), { type: "orderedList", content: [{ type: "listItem", content: [{ type: "paragraph", content: [] }] }] }),
    );
  });

  it("keeps an empty paragraph in a cell whose content was all suggested", () => {
    const content = doc({
      type: "table",
      content: [
        {
          type: "tableRow",
          content: [
            { type: "tableCell", content: [{ type: "paragraph", marks: [{ type: "insertion", attrs: by }], content: [text("x")] }] },
          ],
        },
      ],
    });
    const cell = asRejected(content).content![0]!.content![0]!.content![0]!;
    expect(cell).toEqual({ type: "tableCell", content: [{ type: "paragraph" }] });
  });

  it("keeps a paragraph when the whole document was a suggestion", () => {
    const content = doc({ type: "paragraph", marks: [{ type: "insertion", attrs: by }], content: [text("x")] });
    expect(asRejected(content)).toEqual(doc({ type: "paragraph" }));
  });

  it("passes marks it doesn't know through untouched", () => {
    const content = doc({ type: "paragraph", content: [{ type: "text", text: "x", marks: [{ type: "sparkle" }] }, inserted("y")] });
    expect(asRejected(content)).toEqual(doc({ type: "paragraph", content: [{ type: "text", text: "x", marks: [{ type: "sparkle" }] }] }));
  });
});

describe("downloadName", () => {
  it("cuts a long title by characters, so an emoji at the cut is kept whole, and the header can be written", () => {
    const name = downloadName(`${"a".repeat(119)}😀 and more`, "docx");
    expect(name).toBe(`${"a".repeat(119)}😀.docx`);
    expect(() => attachmentHeader(name)).not.toThrow();
  });

  it("names the ASCII fallback 'document' when the title has no ASCII at all", () => {
    expect(attachmentHeader("契約書.docx")).toContain('filename="document.docx"');
  });

  it("is the title with the extension", () => {
    expect(downloadName("Smith v. Jones — draft (2)", "docx")).toBe("Smith v. Jones — draft (2).docx");
    expect(downloadName("Engagement letter", "pdf")).toBe("Engagement letter.pdf");
  });

  it("takes out what no computer allows in a name", () => {
    expect(downloadName('a/b\\c:d*e?f"g<h>i|j', "docx")).toBe("a b c d e f g h i j.docx");
    expect(downloadName("tab\there\nnewline", "pdf")).toBe("tab here newline.pdf");
    expect(downloadName("..hidden. ", "docx")).toBe("hidden.docx");
  });

  it("falls back on Untitled document and cuts long titles", () => {
    expect(downloadName("  ///  ", "docx")).toBe("Untitled document.docx");
    expect(downloadName("x".repeat(300), "pdf")).toBe(`${"x".repeat(MAX_FILE_NAME)}.pdf`);
  });
});

describe("attachmentHeader", () => {
  it("names the file in ASCII and in UTF-8", () => {
    expect(attachmentHeader("Smith v. Jones — draft (2).docx")).toBe(
      "attachment; filename=\"Smith v. Jones  draft (2).docx\"; filename*=UTF-8''Smith%20v.%20Jones%20%E2%80%94%20draft%20%282%29.docx",
    );
    expect(attachmentHeader("Café.pdf")).toContain('filename="Cafe.pdf"');
  });
});

describe("wordUploadProblem", () => {
  const file = (name: string, size = 1000) => ({ name, size });
  it("takes a .docx up to the limit", () => {
    expect(wordUploadProblem(file("Lease.docx"))).toBeNull();
    expect(wordUploadProblem(file("LEASE.DOCX", MAX_WORD_UPLOAD_BYTES))).toBeNull();
  });
  it("says why it refuses anything else", () => {
    expect(wordUploadProblem(file("Lease.doc"))).toMatch(/older Word file/);
    expect(wordUploadProblem(file("Lease.pdf"))).toBe("Only Word files (.docx) can be opened here.");
    expect(wordUploadProblem(file("Lease.docx", 0))).toBe("That file is empty.");
    expect(wordUploadProblem(file("Lease.docx", MAX_WORD_UPLOAD_BYTES + 1))).toMatch(/over 20 MB/);
  });
});

describe("titleFromFileName", () => {
  it("is the file's name without its extension", () => {
    expect(titleFromFileName("Master services agreement.docx")).toBe("Master services agreement");
    expect(titleFromFileName("C:\\Users\\x\\Lease  v2.DOCX")).toBe("Lease v2");
    expect(titleFromFileName(".docx")).toBe("Untitled document");
  });
});

describe("numberingLevel", () => {
  it("describes each scheme's levels as the labels show them", () => {
    expect(numberingLevel("decimal", 1)).toEqual({ format: "decimal", wrap: "dot", chain: false });
    expect(numberingLevel("legal", 2)).toEqual({ format: "decimal", wrap: "none", chain: true });
    expect(numberingLevel("legal", 3)).toEqual({ format: "lower-alpha", wrap: "parens", chain: false });
  });
});

describe("what a download couldn't hold", () => {
  const said = (characters: string[], pictures: number, format: "docx" | "pdf" = "pdf") =>
    leftOutWords(leftOutHeader({ characters, pictures }), format);

  it("says nothing when everything is in the file", () => {
    expect(leftOutHeader({ characters: [], pictures: 0 })).toBeNull();
    expect(said([], 0)).toBeNull();
    expect(leftOutWords("not a header", "pdf")).toBeNull();
  });
  it("names the characters, a few of them when there are many, and says where they're kept", () => {
    expect(leftOutHeader({ characters: ["ř"], pictures: 0 })).toMatch(/^[\x20-\x7e]+$/);
    expect(said(["ř", "ł"], 0)).toBe(
      'The PDF can\'t show these characters, and has "?" in their place: ř ł. Download it as Word to keep them.',
    );
    expect(said([..."Договор"], 0)).toContain("Д о г о в and others.");
  });
  it("counts the pictures", () => {
    expect(said([], 1)).toBe("One picture isn't in the PDF: the description is there instead.");
    expect(said([], 2, "docx")).toBe("2 pictures aren't in the Word file: the description is there instead.");
  });
});
