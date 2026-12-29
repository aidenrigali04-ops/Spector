import { expect, test, type Page } from "@playwright/test";
import { AUTH_STATE, CONTRACT, deleteReviewTables, expectAccessible, expectHydrated, forgetPrintedPage, matterIdByNumber, shot } from "./docs-support";

/*
 * The number printed on a page, in its citation (Case Review), on local mode's seeded firm. Dana adds two pages of a
 * production with numbers stamped on them and links an answer to a passage of each. The first page's source gives its
 * number at once. The second stands for a page read before the number was kept: its source gives the file's page only,
 * until somebody opens the page. Pages are read by the verify service (`pnpm verify:dev`); without it the test stops
 * after the upload.
 */

const PREFIX = "PP spec:";
const DOC = `${PREFIX} Smith production.pdf`;
const TABLE = `${PREFIX} dock`;
const PAGES = [
  { words: "The dock was inspected in April.", stamp: "SMITH 000122", question: "When was it inspected?" },
  { words: "The inspector closed the dock on May 2.", stamp: "SMITH 000123", question: "When was it closed?" },
];

/** A PDF with a line of text on each page, and its number at the foot. */
function production(): Buffer {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${PAGES.map((_, i) => `${4 + i * 2} 0 R`).join(" ")}] /Count ${PAGES.length} >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ...PAGES.flatMap(({ words, stamp }, i) => {
      const stream = `BT /F1 12 Tf 72 600 Td (${words}) Tj ET BT /F1 9 Tf 480 30 Td (${stamp}) Tj ET`;
      return [
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${5 + i * 2} 0 R /Resources << /Font << /F1 3 0 R >> >> >>`,
        `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
      ];
    }),
  ];
  let body = "%PDF-1.4\n";
  const offsets = objects.map((o, i) => {
    const at = body.length;
    body += `${i + 1} 0 obj\n${o}\nendobj\n`;
    return at;
  });
  const xref = body.length;
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(body, "latin1");
}

async function verifyRunning(): Promise<boolean> {
  try {
    return (await fetch("http://127.0.0.1:8787/health", { signal: AbortSignal.timeout(1000) })).ok;
  } catch {
    return false;
  }
}

/** Asks a question of the table, answers it, and links the answer to its page's words. */
async function answerFrom(page: Page, { words, question }: (typeof PAGES)[number], pageNo: number): Promise<void> {
  await page.getByRole("button", { name: new RegExp(`^${question.replace("?", "\\?")}, ${DOC}: `) }).click();
  await page.getByRole("textbox", { name: `${question}, ${DOC}` }).fill(words);
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: `Actions for ${question}, ${DOC}` }).click();
  await page.getByRole("menuitem", { name: "Link a source…" }).click();
  const picker = page.getByRole("dialog", { name: "Link a source" });
  await picker.getByRole("combobox", { name: "Page" }).click();
  await page.getByRole("option", { name: `Page ${pageNo}`, exact: true }).click();
  const text = picker.getByRole("textbox", { name: "Passage" });
  await expect(text).toHaveValue(new RegExp(words));
  const start = (await text.inputValue()).indexOf(words);
  await text.focus();
  await text.evaluate((el: HTMLTextAreaElement, [a, b]) => el.setSelectionRange(a!, b!), [start, start + words.length - 1]);
  await page.keyboard.press("Shift+ArrowRight");
  await expect(picker.getByText(`Selected: “${words}”`)).toBeVisible();
  await picker.getByRole("button", { name: "Link passage" }).click();
  await expect(picker).toBeHidden();
}

test.use({ storageState: AUTH_STATE.dana, viewport: { width: 1400, height: 900 } });
test.afterAll(() => deleteReviewTables(PREFIX));

test("a source gives the number printed on its page, and one read before it was kept gets it once opened", async ({ page }) => {
  // The dev server compiles each page on first open.
  test.setTimeout(240_000);
  await page.goto(`/matters/${await matterIdByNumber(CONTRACT.number)}?tab=records`);
  await expectHydrated(page.getByRole("tab", { name: "Records" }));
  await page.getByLabel("Choose records to add").setInputFiles({ name: DOC, mimeType: "application/pdf", buffer: production() });
  const row = page.getByRole("row").filter({ has: page.getByRole("link", { name: DOC }) });
  await expect(row).toBeVisible();
  test.skip(!(await verifyRunning()), "The verify service isn't running, so no page is read.");
  await expect(row.getByText("Ready")).toBeVisible({ timeout: 90_000 });
  await forgetPrintedPage(DOC, 2);

  await page.goto("/review-tables");
  const make = page.getByRole("button", { name: "New table" });
  await expectHydrated(make);
  await make.click();
  const dialog = page.getByRole("dialog", { name: "New review table" });
  await dialog.getByRole("combobox", { name: "Matter" }).click();
  await page.getByRole("option", { name: CONTRACT.label }).click();
  await dialog.getByRole("textbox", { name: "Name" }).fill(TABLE);
  await dialog.getByRole("button", { name: "Make table" }).click();
  await expect(page).toHaveURL(/\/review-tables\/[0-9a-f-]{36}$/);
  const table = page.url();
  for (const { question } of PAGES) {
    await page.getByRole("button", { name: "Add question" }).click();
    const ask = page.getByRole("dialog", { name: "Add a question" });
    await ask.getByRole("textbox", { name: "Question" }).fill(question);
    await ask.getByRole("button", { name: "Add question" }).click();
    await expect(ask).toBeHidden();
  }
  await page.getByRole("button", { name: "Add documents" }).click();
  const add = page.getByRole("dialog", { name: "Add documents" });
  await add.getByRole("checkbox", { name: DOC }).click();
  await add.getByRole("button", { name: "Add document" }).click();
  await expect(add).toBeHidden();
  await answerFrom(page, PAGES[0]!, 1);
  await answerFrom(page, PAGES[1]!, 2);

  // The file's page first, since that's what the link opens, then the one that's printed.
  await expect(page.getByRole("link", { name: "Source p. 1 (printed SMITH 000122)", exact: true })).toBeVisible();
  const second = page.getByRole("link", { name: "Source p. 2", exact: true });
  await expect(second).toBeVisible();
  await expectAccessible(page);
  await shot(page, "printed-1-table");

  // Opened, the page says its number, and it's kept with the page.
  await page.keyboard.press("Escape");
  await second.click();
  await expect(page.getByRole("heading", { name: "Page 2 of 2" })).toBeVisible();
  await expect(page.locator("mark#passage")).toHaveText(PAGES[1]!.words);
  await expect(page.getByText("The number printed on it is SMITH 000123. The passage is marked on it.")).toBeVisible();
  await expectAccessible(page);
  await page.goto(table);
  await expectHydrated(page.getByRole("button", { name: "Add documents" }));
  await expect(page.getByRole("link", { name: "Source p. 2 (printed SMITH 000123)", exact: true })).toBeVisible();
  await expect(page.getByText("Source changed")).toHaveCount(0);
  await shot(page, "printed-2-kept");
});
