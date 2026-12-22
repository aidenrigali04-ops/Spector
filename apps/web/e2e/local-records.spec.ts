import { expect, test, type Page } from "@playwright/test";
import { ACQUISITION, AUTH_STATE, CONTRACT, expectAccessible, expectHydrated, matterIdByNumber } from "./docs-support";

/*
 * A matter's records (track D, slice 1), on local mode's seeded firm. Dana adds a PDF on a matter's Records tab
 * and opens its page viewer. A record on the walled Ridgeway acquisition review (Dana and Sam) reads to Priya,
 * a paralegal at the same firm, exactly as a missing one. Pages are read by the verify service: with it running
 * (`pnpm verify:dev`) the record becomes Ready; without it the record stays waiting, and the test doesn't wait.
 */

/** A one-page PDF with a line of text, built here so the test needs no fixture file. */
function onePagePdf(line: string): Buffer {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    null, // the content stream, below
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  const stream = `BT /F1 12 Tf 72 720 Td (${line}) Tj ET`;
  objects[3] = `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`;
  let body = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((o, i) => {
    offsets.push(body.length);
    body += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = body.length;
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) body += `${String(off).padStart(10, "0")} 00000 n \n`;
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(body, "latin1");
}

/** True when the local verify service is up, so pages are really read and the record should become Ready. */
async function verifyRunning(): Promise<boolean> {
  try {
    return (await fetch("http://127.0.0.1:8787/health", { signal: AbortSignal.timeout(1000) })).ok;
  } catch {
    return false;
  }
}

const recordsTab = (page: Page) => page.getByRole("tab", { name: "Records" });

async function openRecords(page: Page, matterId: string) {
  await page.goto(`/matters/${matterId}`);
  await expectHydrated(recordsTab(page));
  await recordsTab(page).click();
}

async function addRecord(page: Page, name: string, line: string) {
  await page.getByLabel("Choose PDF records to add").setInputFiles({ name, mimeType: "application/pdf", buffer: onePagePdf(line) });
  const row = page.getByRole("row").filter({ has: page.getByRole("link", { name }) });
  await expect(row).toBeVisible();
  await expect(row.getByText(/^(Waiting|Reading pages|Ready|Couldn't read)$/)).toBeVisible();
  return row;
}

test.describe("a matter's records, as Dana", () => {
  test.use({ storageState: AUTH_STATE.dana });

  test("adding a PDF lists it with its state, and its page viewer opens", async ({ page }) => {
    await openRecords(page, await matterIdByNumber(CONTRACT.number));
    await expect(page.getByRole("heading", { name: "No records yet" })).toBeVisible();
    await expectAccessible(page);

    const row = await addRecord(page, "ER visit 2026-03-03.pdf", "Patient presented with lower back pain after the collision.");
    // The same file again is refused, not filed twice.
    await page.getByLabel("Choose PDF records to add").setInputFiles({
      name: "ER visit copy.pdf",
      mimeType: "application/pdf",
      buffer: onePagePdf("Patient presented with lower back pain after the collision."),
    });
    await expect(page.getByText("This file is already on the matter.")).toBeVisible();
    await expectAccessible(page);
    const reading = await verifyRunning();
    if (reading) await expect(row.getByText("Ready")).toBeVisible({ timeout: 60_000 });

    await row.getByRole("link", { name: "ER visit 2026-03-03.pdf" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "ER visit 2026-03-03.pdf" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Back to the matter" })).toBeVisible();
    if (reading) {
      await expect(page.getByRole("heading", { name: "Page 1 of 1" })).toBeVisible();
      await expect(page.getByText("From the PDF's text", { exact: true })).toBeVisible();
      await expect(page.getByText("Patient presented with lower back pain after the collision.")).toBeVisible();
      await expect(page.getByRole("img", { name: "Image of page 1" })).toBeVisible();
      expect(await page.getByRole("img", { name: "Image of page 1" }).evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);

      // A cited span's link (slice 2) opens the page with the passage marked; a span outside the page marks nothing.
      const text = (await page.locator("pre").textContent()) ?? "";
      const quote = "lower back pain after the collision";
      const start = text.indexOf(quote);
      expect(start).toBeGreaterThanOrEqual(0);
      const viewer = page.url().split("?")[0];
      await page.goto(`${viewer}?p=1&s=${start}-${start + quote.length}#passage`);
      await expect(page.locator("mark#passage")).toHaveText(quote);
      await expectAccessible(page);
      await page.goto(`${viewer}?p=1&s=0-999999`);
      await expect(page.locator("mark#passage")).toHaveCount(0);
    }
    await expectAccessible(page);
  });
});

test.describe("a walled matter's records", () => {
  let address = "";

  test("Dana adds one on the Ridgeway acquisition review", async ({ browser }) => {
    const context = await browser.newContext({ storageState: AUTH_STATE.dana });
    const page = await context.newPage();
    const matterId = await matterIdByNumber(ACQUISITION.number);
    await openRecords(page, matterId);
    const row = await addRecord(page, "Diligence medical summary.pdf", "Summary of the seller's injury claims.");
    address = (await row.getByRole("link", { name: "Diligence medical summary.pdf" }).getAttribute("href")) ?? "";
    expect(address).toMatch(new RegExp(`^/matters/${matterId}/records/[0-9a-f-]{36}$`));
    await context.close();
  });

  test("Priya, outside the wall, finds the record as if it weren't there", async ({ browser }) => {
    test.skip(!address, "needs the record from the test before");
    const context = await browser.newContext({ storageState: AUTH_STATE.priya });
    const page = await context.newPage();
    await page.goto(address);
    await expect(page.getByRole("heading", { name: "This matter isn't available" })).toBeVisible();
    await expect(page.getByText("Diligence medical summary.pdf")).toHaveCount(0);
    // A citation's link (Slice 7), as it would be pasted into a spreadsheet or a draft: the same answer, and
    // neither the page nor its title names the record.
    await page.goto(`${address}?p=1&s=0-10&r=1#passage`);
    await expect(page.getByRole("heading", { name: "This matter isn't available" })).toBeVisible();
    await expect(page.getByText("Diligence medical summary.pdf")).toHaveCount(0);
    expect(await page.title()).not.toContain("Diligence");
    await expect(page.locator("mark")).toHaveCount(0);
    await context.close();
  });
});
