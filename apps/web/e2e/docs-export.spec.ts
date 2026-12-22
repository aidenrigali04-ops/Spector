import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { PDFDocument } from "pdf-lib";
import {
  AUTH_STATE,
  BELLHAVEN,
  CONTRACT,
  createTestDocument,
  deleteDocumentsTitledLike,
  expectHydrated,
  expectLeaseSettled,
  type TestDocContent,
} from "./docs-support";

/*
 * Word, PDF and print (Slice 7): File > Download as a Word file and as a PDF, made from the saved document; Upload
 * (the Docs home's, and File > Open's) making a new document from a Word file; and printing the pages as drawn,
 * with none of the app around them. Every document a test makes is made for it.
 */

const PREFIX = "Export spec:";

const t = (text: string): TestDocContent => ({ type: "text", text });
const p = (...content: TestDocContent[]): TestDocContent => ({ type: "paragraph", content });
const item = (text: string): TestDocContent => ({ type: "listItem", content: [p(t(text))] });

/** A short agreement: a numbered heading, a legal list, a footnote, a header and a footer with page numbers. */
const AGREEMENT: TestDocContent = {
  type: "doc",
  attrs: {
    headingNumbering: "legal",
    header: { type: "doc", content: [p(t("Hale & Ortiz LLP — Confidential"))] },
    footer: {
      type: "doc",
      content: [{ type: "paragraph", attrs: { textAlign: "right" }, content: [t("Page "), { type: "pageNumber" }] }],
    },
  },
  content: [
    { type: "heading", attrs: { level: 1 }, content: [t("Definitions")] },
    p(t("The parties agree as follows."), { type: "footnote", content: [t("As amended on 1 March 2026.")] }),
    {
      type: "orderedList",
      attrs: { scheme: "legal" },
      content: [item("Services means the work in Schedule A."), item("Fees means the amounts in Schedule B.")],
    },
    { type: "pageBreak" },
    { type: "heading", attrs: { level: 1 }, content: [t("Payment")] },
    p(t("Invoices are due in thirty days.")),
  ],
};

const body = (page: Page) => page.getByRole("textbox", { name: "Document text" });
const menubar = (page: Page) => page.getByRole("menubar", { name: "Menus" });
const trigger = (page: Page, name: string) => menubar(page).getByRole("menuitem", { name, exact: true });
const menuItem = (page: Page, name: string) => page.getByRole("menu").getByRole("menuitem", { name, exact: true }).first();
const toast = (page: Page) => page.getByRole("status", { name: "Notifications" });

async function openDocument(page: Page, id: string) {
  await page.goto(`/docs/${id}`);
  await expect(body(page)).toBeVisible();
  await expectHydrated(trigger(page, "File"));
  await expectLeaseSettled(page);
}

/** File > Download > `name`: the file the browser was given. */
async function download(page: Page, name: string) {
  await trigger(page, "File").click();
  await menuItem(page, "Download").hover();
  const done = page.waitForEvent("download");
  await menuItem(page, name).click();
  const file = await done;
  return { name: file.suggestedFilename(), bytes: new Uint8Array(await readFile((await file.path())!)) };
}

const W =
  'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";

/** A small Word file as Word writes one: a title, headings, a numbered list, a table and a picture. */
function wordFile(): Uint8Array {
  const para = (text: string, pPr = "") => `<w:p>${pPr ? `<w:pPr>${pPr}</w:pPr>` : ""}<w:r><w:t>${text}</w:t></w:r></w:p>`;
  const numbered = (text: string) => para(text, '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>');
  const cell = (text: string) => `<w:tc>${para(text)}</w:tc>`;
  const body = [
    para("Uploaded agreement", '<w:pStyle w:val="Title"/>'),
    para("Scope of work", '<w:pStyle w:val="Heading1"/>'),
    numbered("Draft the lease."),
    numbered("Review the title report."),
    para("Fees", '<w:pStyle w:val="Heading2"/>'),
    `<w:tbl><w:tblGrid><w:gridCol w:w="4000"/><w:gridCol w:w="4000"/></w:tblGrid><w:tr>${cell("Retainer")}${cell("$5,000")}</w:tr></w:tbl>`,
    `<w:p><w:r><w:drawing/></w:r></w:p>`,
  ].join("");
  return zipSync({
    "[Content_Types].xml": strToU8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>'),
    "_rels/.rels": strToU8(
      `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="word/document.xml"/></Relationships>`,
    ),
    "word/document.xml": strToU8(`<?xml version="1.0"?><w:document ${W}><w:body>${body}</w:body></w:document>`),
    "word/_rels/document.xml.rels": strToU8(
      `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rS" Type="${REL}/styles" Target="styles.xml"/><Relationship Id="rN" Type="${REL}/numbering" Target="numbering.xml"/></Relationships>`,
    ),
    "word/styles.xml": strToU8(
      `<?xml version="1.0"?><w:styles ${W}><w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/></w:style><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/></w:style><w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/></w:style></w:styles>`,
    ),
    "word/numbering.xml": strToU8(
      `<?xml version="1.0"?><w:numbering ${W}><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>`,
    ),
    "word/media/image1.png": new Uint8Array(2048).fill(1),
  });
}

/** Picks Bellhaven's contract dispute in the file-under dialog and confirms with `confirm`. */
async function fileUnderContract(page: Page, dialogName: string, confirm: string) {
  const dialog = page.getByRole("dialog", { name: dialogName });
  await dialog.getByRole("combobox", { name: "Client" }).fill("bellhaven");
  await dialog.getByRole("option", { name: new RegExp(`^${BELLHAVEN.split(" ")[0]}`) }).click();
  await dialog.getByRole("radiogroup", { name: "Matter" }).getByRole("radio", { name: CONTRACT.label }).click();
  await dialog.getByRole("button", { name: confirm }).click();
}

test.describe("Word, PDF and print", () => {
  test.use({ storageState: AUTH_STATE.dana });
  // Each test is the first to reach a route of its own (the download, the upload, the print stylesheet's page).
  test.describe.configure({ timeout: 120_000 });

  test.afterAll(async () => {
    await deleteDocumentsTitledLike(PREFIX);
  });

  test("File > Download > Microsoft Word gives the saved text with its numbering and footnote", async ({ page }) => {
    const id = await createTestDocument({ title: `${PREFIX} Word`, matterNumber: CONTRACT.number, content: AGREEMENT });
    await openDocument(page, id);
    const file = await download(page, "Microsoft Word (.docx)");
    // A colon can't be in a file name on Windows: the name leaves it out.
    expect(file.name).toBe("Export spec Word.docx");
    const parts = unzipSync(file.bytes);
    const xml = strFromU8(parts["word/document.xml"]!);
    expect(xml).toContain("Services means the work in Schedule A.");
    expect(xml).toContain("<w:numPr>");
    expect(xml).toContain("<w:footnoteReference");
    expect(strFromU8(parts["word/footnotes.xml"]!)).toContain("As amended on 1 March 2026.");
    expect(strFromU8(parts["word/numbering.xml"]!)).toContain('w:val="%1.%2"');
    expect(Object.keys(parts).some((name) => /^word\/header\d*\.xml$/.test(name))).toBe(true);
  });

  test("File > Download > PDF gives a PDF on the document's paper, a page for each page", async ({ page }) => {
    const id = await createTestDocument({ title: `${PREFIX} PDF`, matterNumber: CONTRACT.number, content: AGREEMENT });
    await openDocument(page, id);
    const file = await download(page, "PDF document (.pdf)");
    expect(file.name).toBe("Export spec PDF.pdf");
    const pdf = await PDFDocument.load(file.bytes);
    expect(pdf.getPageCount()).toBe(2);
    expect(pdf.getPage(0).getSize()).toEqual({ width: 612, height: 792 });
  });

  test("Upload on the Docs home opens a Word file as a new document, with its headings, list and table", async ({
    page,
  }) => {
    await page.goto("/docs");
    await expectHydrated(page.getByRole("button", { name: "Upload" }));
    const chooser = page.waitForEvent("filechooser");
    await page.getByRole("button", { name: "Upload" }).click();
    await (await chooser).setFiles({
      name: `${PREFIX} Uploaded.docx`,
      mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      buffer: Buffer.from(wordFile()),
    });
    await fileUnderContract(page, "Upload a Word file", "Upload");

    // The notice comes as the upload finishes, while the new document opens.
    await expect(toast(page)).toContainText("Its images weren't brought in.");
    await expect(page).toHaveURL(/\/docs\/[0-9a-f-]{36}$/);
    await expect(body(page)).toBeVisible();
    await expect(page.getByRole("heading", { level: 1 }).first()).toHaveText(`${PREFIX} Uploaded`);
    await expect(body(page).locator("p[data-named-style=title]")).toHaveText("Uploaded agreement");
    await expect(body(page).locator("h1")).toHaveText("Scope of work");
    await expect(body(page).locator("h2")).toHaveText("Fees");
    await expect(body(page).locator("ol > li")).toHaveText(["Draft the lease.", "Review the title report."]);
    await expect(body(page).locator("ol > li > p").first()).toHaveAttribute("data-label", "1.");
    await expect(body(page).locator("table td")).toHaveText(["Retainer", "$5,000"]);
  });

  test("File > Open > Upload refuses what isn't a Word file, and says why", async ({ page }) => {
    const id = await createTestDocument({ title: `${PREFIX} Open`, matterNumber: CONTRACT.number, content: AGREEMENT });
    await openDocument(page, id);
    await trigger(page, "File").click();
    await menuItem(page, "Open").click();
    const open = page.getByRole("dialog", { name: "Open a document" });
    const chooser = page.waitForEvent("filechooser");
    await open.getByRole("button", { name: "Upload a Word file" }).click();
    await (await chooser).setFiles({ name: "Old contract.doc", mimeType: "application/msword", buffer: Buffer.from("old") });
    await expect(toast(page)).toContainText("That's an older Word file (.doc).");
    await expect(page.getByRole("dialog", { name: "Upload a Word file" })).toHaveCount(0);
  });

  test("printing shows the pages as drawn: no menus or toolbar, each page's header, footer and footnotes", async ({
    page,
  }) => {
    const id = await createTestDocument({ title: `${PREFIX} Print`, matterNumber: CONTRACT.number, content: AGREEMENT });
    await openDocument(page, id);
    await expect(body(page)).toHaveAttribute("data-paged", "true");
    const sheets = page.locator("[data-doc-sheet] > [data-page]");
    await expect(sheets).toHaveCount(2);

    await page.emulateMedia({ media: "print" });
    await expect(page.getByRole("toolbar", { name: "Formatting" })).toBeHidden();
    await expect(menubar(page)).toBeHidden();
    await expect(sheets.nth(0).locator("[data-page-header]")).toBeVisible();
    await expect(sheets.nth(1).locator("[data-page-footer]")).toBeVisible();
    await expect(page.locator("[data-page-notes]").first()).toBeVisible();
    await expect(page.locator("[data-footnote-list]")).toBeHidden();
    // Page after page with no desk between them.
    const tops = await sheets.evaluateAll((els) => els.map((el) => el.getBoundingClientRect().top));
    expect(Math.round(tops[1]! - tops[0]!)).toBe(1056);

    // As the browser prints it: one sheet of paper for each page.
    const pdf = await PDFDocument.load(await page.pdf({ preferCSSPageSize: true }));
    expect(pdf.getPageCount()).toBe(2);
    expect(pdf.getPage(0).getSize()).toEqual({ width: 612, height: 792 });
    await page.emulateMedia({ media: "screen" });
  });
});
