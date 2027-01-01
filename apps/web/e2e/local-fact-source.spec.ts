import { expect, test } from "@playwright/test";
import { AUTH_STATE, CONTRACT, expectAccessible, expectHydrated, matterIdByNumber, shot } from "./docs-support";

/*
 * A source for a fact somebody typed in (track D), on local mode's seeded firm. Dana adds a record, types a fact in and
 * can't mark it verified. She links it to the passage that says it, opens the passage from the fact sheet, and marks the
 * fact verified. Taking the source off keeps the fact and undoes the verification. Pages are read by the verify service
 * (`pnpm verify:dev`); without it the test stops after the upload.
 */

const WORDS = "The inspector closed the dock on May 2.";
const LINES = ["Dock inspection report", "The dock was inspected in April.", WORDS];

/** A one-page PDF with a few lines of text. */
function report(): Buffer {
  const stream = `BT /F1 12 Tf 72 700 Td 18 TL ${LINES.map((l) => `(${l}) Tj T*`).join(" ")} ET`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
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

test.use({ storageState: AUTH_STATE.dana, viewport: { width: 1400, height: 900 } });

test("a typed-in fact gets a passage as its source, can then be verified, and loses that when the source is taken off", async ({ page }) => {
  // The dev server compiles each page on first open.
  test.setTimeout(240_000);
  const stamp = Date.now();
  const doc = `FS spec ${stamp}.pdf`;
  const label = `Dock closed ${stamp}`;
  const matter = await matterIdByNumber(CONTRACT.number);

  await page.goto(`/matters/${matter}?tab=records`);
  await expectHydrated(page.getByRole("tab", { name: "Records" }));
  // The stamp makes it a new file each run: a matter keeps one copy of each.
  await page.getByLabel("Choose records to add").setInputFiles({ name: doc, mimeType: "application/pdf", buffer: Buffer.concat([report(), Buffer.from(`% ${stamp}\n`)]) });
  const record = page.getByRole("row").filter({ has: page.getByRole("link", { name: doc }) });
  await expect(record).toBeVisible();
  test.skip(!(await verifyRunning()), "The verify service isn't running, so no page is read.");
  await expect(record.getByText("Ready")).toBeVisible({ timeout: 90_000 });

  await page.goto(`/matters/${matter}/file`);
  const sheet = page.getByRole("region", { name: "Fact sheet" });
  const add = sheet.getByRole("form", { name: "Add a fact" });
  await expectHydrated(add.getByRole("button", { name: "Add a fact" }));
  await add.getByLabel("Label", { exact: true }).fill(label);
  await add.getByLabel("Value").fill("May 2");
  await add.getByRole("button", { name: "Add a fact" }).click();
  const row = sheet.getByRole("listitem").filter({ hasText: label }).first();
  await expect(row).toContainText("Unresolved");

  const verify = async () => {
    await row.getByRole("button", { name: `Change basis: ${label}` }).click();
    await row.getByLabel("Basis", { exact: true }).selectOption("verified");
    await row.getByLabel("Reason for the change").fill("Read the report");
    await row.getByRole("button", { name: "Save" }).click();
  };
  await verify();
  await expect(row.getByRole("alert")).toContainText("add its source from the matter's records first");
  await row.getByRole("button", { name: "Cancel" }).click();

  // The record, its page, then the words.
  await row.getByRole("button", { name: `Add source: ${label}` }).click();
  const dialog = page.getByRole("dialog", { name: "Add source" });
  const records = dialog.getByRole("combobox", { name: "Record" });
  await expect(records).toBeVisible();
  // It's open already when it's the matter's only record.
  if (!(await records.textContent())?.includes(doc)) {
    await records.click();
    await page.getByRole("option", { name: doc }).click();
  }
  const text = dialog.getByRole("textbox", { name: "Passage" });
  await expect(text).toHaveValue(new RegExp(WORDS));
  const start = (await text.inputValue()).indexOf(WORDS);
  await text.focus();
  await text.evaluate((el: HTMLTextAreaElement, [a, b]) => el.setSelectionRange(a!, b!), [start, start + WORDS.length - 1]);
  await page.keyboard.press("Shift+ArrowRight");
  await expect(dialog.getByText(`Selected: “${WORDS}”`)).toBeVisible();
  await expectAccessible(page);
  await shot(page, "fact-source-1-dialog");
  await dialog.getByRole("button", { name: "Link passage" }).click();
  await expect(dialog).toBeHidden();
  const source = row.getByRole("link", { name: `${doc}, p. 1` });
  await expect(source).toBeVisible();
  await expect(row).toContainText(`“${WORDS}”`);

  // It opens on the words.
  await source.click();
  await expect(page.locator("mark#passage")).toHaveText(WORDS);
  await page.goBack();

  await expectHydrated(row.getByRole("button", { name: `Change basis: ${label}` }));
  await verify();
  await expect(row).toContainText("Verified fact");
  await expectAccessible(page);
  await shot(page, "fact-source-2-verified");

  // Without it the fact stays, and nobody has checked it any more.
  await row.getByRole("button", { name: `Change source: ${label}` }).click();
  const change = page.getByRole("dialog", { name: "Change source" });
  await expect(change).toContainText("its basis goes back to Unresolved");
  await change.getByRole("button", { name: "Take the source off" }).click();
  await expect(change).toBeHidden();
  await expect(row.getByRole("link", { name: `${doc}, p. 1` })).toHaveCount(0);
  await expect(row).toContainText("Party · Unresolved");
  await row.getByText(/^History \(4\)$/).click();
  await expect(row).toContainText("Source taken off by");
  await expect(row).toContainText(`${doc}, p. 1`);
});
