import { expect, test } from "@playwright/test";
import { AUTH_STATE, expectAccessible, expectHydrated, LEASE, matterIdByNumber } from "./docs-support";

/*
 * Every page accounted for (track D, slice 5), on local mode's seeded firm. Dana adds an eight-page chart whose
 * seventh page is the only one that shows symptoms before the collision, then reviews all records: each page gets
 * one outcome, page 7 included, and each links to itself. Pages are read by the verify service (`pnpm verify:dev`);
 * without it there is nothing to review, and the test stops after the upload.
 */

/** A PDF with one line of text per page, built here so the test needs no fixture file. */
function pdf(lines: string[]): Buffer {
  const objects: string[] = ["<< /Type /Catalog /Pages 2 0 R >>", "", "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"];
  const kids: string[] = [];
  for (const line of lines) {
    const stream = `BT /F1 12 Tf 72 720 Td (${line}) Tj ET`;
    const pageNo = objects.length + 1;
    kids.push(`${pageNo} 0 R`);
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${pageNo + 1} 0 R /Resources << /Font << /F1 3 0 R >> >> >>`);
    objects.push(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
  }
  objects[1] = `<< /Type /Pages /Kids [${kids.join(" ")}] /Count ${lines.length} >>`;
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

const SHOTS = process.env.SPECTOR_E2E_SHOTS;
const NAME = `Chart ${Date.now()}.pdf`;
const PAGES = [1, 2, 3, 4, 5, 6, 7, 8].map((n) =>
  n === 7 ? "Visit 7. Lumbar pain reported two weeks before the collision." : `Visit ${n}. Lumbar pain after the collision, improving with therapy.`,
);

test.describe("reviewing all of a matter's records, as Dana", () => {
  test.use({ storageState: AUTH_STATE.dana });

  test("every page gets one outcome, page 7 included", async ({ page }) => {
    test.setTimeout(180_000);
    await page.goto(`/matters/${await matterIdByNumber(LEASE.number)}`);
    const tab = page.getByRole("tab", { name: "Records" });
    await expectHydrated(tab);
    await tab.click();
    await page.getByLabel("Choose PDF records to add").setInputFiles({ name: NAME, mimeType: "application/pdf", buffer: pdf(PAGES) });
    const row = page.getByRole("row").filter({ has: page.getByRole("link", { name: NAME }) });
    await expect(row).toBeVisible();
    if (!(await verifyRunning())) return;
    await expect(row.getByText("Ready")).toBeVisible({ timeout: 90_000 });

    const review = page.getByRole("region", { name: "Review all records" });
    // An earlier run of these tests may have left a review: this record makes it stale, and Refresh covers it.
    await review.getByRole("button", { name: /^(Review all records|Refresh|Review again)$/ }).click();
    await expect(review.getByTestId("review-status")).toContainText("Every page accounted for", { timeout: 60_000 });
    await expect(review.getByTestId("review-count-pending")).toHaveText("0");
    await expect(review.getByTestId("review-count-failed")).toHaveText("0");

    await review.getByText(/^Every page \(\d+\)$/).click();
    const mine = review.getByTestId("review-page").filter({ hasText: NAME });
    await expect(mine).toHaveCount(8);
    await expect(mine.nth(6)).toContainText("Read");
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/records-review.png`, fullPage: true });
    await expectAccessible(page);

    await mine.nth(6).getByRole("link", { name: `${NAME}, page 7` }).click();
    await expect(page.getByTestId("page-text")).toContainText("two weeks before the collision");
  });
});
