import { expect, test } from "@playwright/test";
import { AUTH_STATE, expectAccessible, expectHydrated, LEASE, matterIdByNumber } from "./docs-support";

/*
 * Checking a page's text against its image (track D, slice 3), on local mode's seeded firm. Dana opens a cited
 * passage, says it matches the image, then corrects the page's text: the page becomes version 2, the comparison of
 * the earlier text no longer shows, and the old link no longer highlights anything. Pages are read by the verify
 * service (`pnpm verify:dev`); without it there is no page to check, and the test stops after the upload.
 */

/** A one-page PDF with a line of text, built here so the test needs no fixture file. */
function onePagePdf(line: string): Buffer {
  const objects: (string | null)[] = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    null,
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

async function verifyRunning(): Promise<boolean> {
  try {
    return (await fetch("http://127.0.0.1:8787/health", { signal: AbortSignal.timeout(1000) })).ok;
  } catch {
    return false;
  }
}

const NAME = "Clinic intake 2026-02-10.pdf";
const LINE = "Patient reports lumbar pain since 02/1O/2026, before the collision.";
const QUOTE = "lumbar pain since 02/1O/2026";

test.describe("checking a page's text against its image, as Dana", () => {
  test.use({ storageState: AUTH_STATE.dana });

  test("compare a cited passage, correct the text, and the old link stops highlighting", async ({ page }) => {
    // A first visit compiles each page on the dev server, and the record's page is read by the verify service.
    test.setTimeout(180_000);
    // The lease matter: the records spec expects the contract matter to start with no records.
    await page.goto(`/matters/${await matterIdByNumber(LEASE.number)}`);
    const tab = page.getByRole("tab", { name: "Records" });
    await expectHydrated(tab);
    await tab.click();
    await page.getByLabel("Choose records to add").setInputFiles({ name: NAME, mimeType: "application/pdf", buffer: onePagePdf(LINE) });
    const row = page.getByRole("row").filter({ has: page.getByRole("link", { name: NAME }) });
    await expect(row).toBeVisible();
    test.skip(!(await verifyRunning()), "The verify service isn't running, so no page is read.");
    await expect(row.getByText("Ready")).toBeVisible({ timeout: 60_000 });

    await row.getByRole("link", { name: NAME }).click();
    await expect(page.getByRole("heading", { name: "Page 1 of 1" })).toBeVisible();
    const viewer = page.url().split("?")[0]!;
    const pageText = page.getByTestId("page-text");
    const text = (await pageText.textContent()) ?? "";
    const start = text.indexOf(QUOTE);
    expect(start).toBeGreaterThanOrEqual(0);
    const link = `${viewer}?p=1&s=${start}-${start + QUOTE.length}&r=1#passage`;

    // The cited passage, as a chat answer links to it.
    await page.goto(link);
    await expect(page.locator("mark#passage")).toHaveText(QUOTE);
    const panel = page.getByRole("region", { name: "Check the text against the image" });
    await expect(panel.getByText("Does the highlighted passage match the page image?", { exact: false })).toBeVisible();
    await expectHydrated(panel.getByRole("button", { name: "It matches" }));
    await expectAccessible(page);

    // By keyboard alone: the comparison is kept with Dana's name.
    await panel.getByRole("button", { name: "It differs" }).focus();
    await page.keyboard.press("Enter");
    await expect(panel.getByRole("status")).toHaveText("Saved: the text differs from the image.");
    const comparisons = panel.getByRole("list", { name: "Comparisons with the image" });
    await expect(comparisons.getByRole("listitem")).toHaveText(/found the highlighted passage differs from the image/);
    // The page is one to check, however well it was read.
    const list = page.getByRole("navigation", { name: "Pages" });
    await expect(list.getByRole("heading", { name: "To check" })).toBeVisible();
    await expect(list.getByRole("link", { name: "Page 1 Text differs" }).first()).toBeVisible();

    // She corrects the misread date. Saving needs a reason and a change.
    await panel.getByRole("button", { name: "Correct the text" }).click();
    const save = panel.getByRole("button", { name: "Save the correction" });
    await expect(save).toBeDisabled();
    await panel.getByLabel("The text of page 1").fill(text.replace("02/1O/2026", "02/10/2026"));
    await panel.getByLabel("Why you're changing it").fill("The date read 1O for 10");
    await expectAccessible(page);
    await save.click();

    // Version 2: the corrected text shows, the comparison of the earlier text is gone, and the correction is listed.
    await expect(page.getByText("as corrected (version 2)", { exact: false })).toBeVisible();
    await expect(pageText).toContainText("02/10/2026");
    await expect(page.getByRole("list", { name: "Comparisons with the image" })).toHaveCount(0);
    await expect(list.getByText("Text differs")).toHaveCount(0);
    const correction = page.getByRole("list", { name: "Corrections to the text" }).getByRole("listitem");
    await expect(correction).toContainText("The date read 1O for 10");
    // The earlier text is kept and can be read.
    await correction.getByText("The text before this correction (version 1)").click();
    await expect(correction.locator("pre")).toContainText("02/1O/2026");
    // The old link's offsets were in the earlier text: nothing is highlighted, and the page says why.
    await expect(page.locator("mark#passage")).toHaveCount(0);
    await expect(page.getByText("This page's text was corrected after this link was made.")).toBeVisible();
    await expectAccessible(page);

    // With no passage, the question is about the whole page, on the current text.
    await page.goto(`${viewer}?p=1`);
    const whole = page.getByRole("region", { name: "Check the text against the image" });
    await expect(whole.getByText("Does this page's text match the page image?", { exact: false })).toBeVisible();
    await expectHydrated(whole.getByRole("button", { name: "It matches" }));
    await whole.getByRole("button", { name: "It matches" }).click();
    await expect(whole.getByRole("list", { name: "Comparisons with the image" }).getByRole("listitem")).toHaveText(/found the whole page matches the image/);
  });
});
