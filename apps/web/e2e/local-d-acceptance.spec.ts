import { expect, test, type Browser, type Page } from "@playwright/test";
import { ACQUISITION, AUTH_STATE, expectAccessible, expectHydrated, matterIdByNumber } from "./docs-support";

/*
 * Track D's acceptance walk (slice 8), on local mode's seeded firm: one walled matter, the Ridgeway acquisition
 * review, as three people. Dana (owner, inside the wall) adds an eight-page chart whose seventh page alone shows
 * symptoms before the collision, reviews every page, and corrects a date on the fact sheet. Sam (attorney, inside
 * the wall) sees the same review and the corrected fact with its history, opens page 7 and compares it with its
 * image. Priya (paralegal, outside the wall) gets nothing: not the matter, not the record from a copied link, not
 * its name. Pages are read by the verify service (`pnpm verify:dev`); without it the whole walk is skipped, and says so.
 * What a chat answer says of these records needs a model, so it is not walked here.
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
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
};
const NAME = "Seller injury chart.pdf";
const PAGE_7 = "Visit 7. Lumbar pain reported two weeks before the collision.";
const PAGES = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => (n === 7 ? PAGE_7 : `Visit ${n}. Lumbar pain after the collision, improving with therapy.`));
const FACT = "First treatment date";

async function as(browser: Browser, who: keyof typeof AUTH_STATE): Promise<Page> {
  const context = await browser.newContext({ storageState: AUTH_STATE[who] });
  return context.newPage();
}

async function openRecords(page: Page, matterId: string) {
  await page.goto(`/matters/${matterId}`);
  const tab = page.getByRole("tab", { name: "Records" });
  await expectHydrated(tab);
  await tab.click();
}

test.describe.serial("track D, walked as Dana, Sam and Priya", () => {
  let matterId = "";
  let record = "";
  let pagesRead = false;

  test("Dana adds a chart, reviews every page, and corrects a date", async ({ browser }) => {
    test.setTimeout(240_000);
    test.skip(!(await verifyRunning()), "The verify service isn't running, so no page is read: the walk proves nothing without it.");
    matterId = await matterIdByNumber(ACQUISITION.number);
    const page = await as(browser, "dana");
    await openRecords(page, matterId);
    await page.getByLabel("Choose PDF records to add").setInputFiles({ name: NAME, mimeType: "application/pdf", buffer: pdf(PAGES) });
    const row = page.getByRole("row").filter({ has: page.getByRole("link", { name: NAME }) });
    await expect(row).toBeVisible();
    record = (await row.getByRole("link", { name: NAME }).getAttribute("href")) ?? "";
    expect(record).toContain(`/matters/${matterId}/records/`);

    {
      await expect(row.getByText("Ready")).toBeVisible({ timeout: 90_000 });
      // Page 7 of 8: a full review accounts for it, with every other page.
      const review = page.getByRole("region", { name: "Review all records" });
      await review.getByRole("button", { name: /^(Review all records|Refresh|Review again)$/ }).click();
      await expect(review.getByTestId("review-status")).toContainText("Every page accounted for", { timeout: 60_000 });
      await expect(review.getByTestId("review-count-pending")).toHaveText("0");
      await review.getByText(/^Every page \(\d+\)$/).click();
      const mine = review.getByTestId("review-page").filter({ hasText: NAME });
      await expect(mine).toHaveCount(8);
      await expect(mine.nth(6)).toContainText("Read");
      await expectAccessible(page);
      await shot(page, "d8-1-dana-review");
      pagesRead = true;
    }

    // The corrected date: March 12 as the client said it, then March 5 with a reason. Both are kept.
    await page.goto(`/matters/${matterId}/file`);
    const sheet = page.getByRole("region", { name: "Fact sheet" });
    const add = sheet.getByRole("form", { name: "Add a fact" });
    await expectHydrated(add.getByRole("button", { name: "Add a fact" }));
    await add.getByLabel("Label", { exact: true }).fill(FACT);
    await add.getByLabel("Value").fill("March 12, 2026");
    await add.getByLabel("Type").selectOption("key_date");
    await add.getByLabel("Basis", { exact: true }).selectOption("client_reported");
    await add.getByRole("button", { name: "Add a fact" }).click();
    const fact = sheet.getByRole("listitem").filter({ hasText: FACT }).first();
    await expect(fact).toContainText("Client-reported");
    await fact.getByRole("button", { name: `Edit ${FACT}` }).click();
    const edit = sheet.getByRole("form", { name: `Edit ${FACT}` });
    await edit.getByLabel("Value").fill("March 5, 2026");
    await edit.getByLabel("Reason for the change").fill("The chart's first visit is March 5");
    await edit.getByRole("button", { name: "Save" }).click();
    await expect(fact).toContainText("March 5, 2026");
    // The new date carries the basis it was given, what the client reported: a correction never makes it more.
    await expect(fact).toContainText("Key date · Client-reported");
    await fact.getByText(/^History \(2\)$/).click();
    await expect(fact).toContainText("March 12, 2026");
    await shot(page, "d8-2-dana-fact");
    await page.context().close();
  });

  test("Sam, inside the wall, sees the same review and fact, and checks page 7 against its image", async ({ browser }) => {
    test.skip(!record, "needs the record from the test before");
    test.setTimeout(180_000);
    const page = await as(browser, "sam");
    await page.goto(`/matters/${matterId}/file`);
    const fact = page.getByRole("region", { name: "Fact sheet" }).getByRole("listitem").filter({ hasText: FACT }).first();
    await expect(fact).toContainText("March 5, 2026");
    await fact.getByText(/^History \(2\)$/).click();
    await expect(fact).toContainText("Reason: The chart's first visit is March 5");
    await shot(page, "d8-3-sam-fact");

    await openRecords(page, matterId);
    await expect(page.getByRole("link", { name: NAME })).toBeVisible();
    expect(pagesRead).toBe(true);
    await expect(page.getByRole("region", { name: "Review all records" }).getByTestId("review-status")).toContainText("Every page accounted for");

    // A citation's link to page 7, as it would be copied: the passage opens highlighted.
    const start = PAGE_7.indexOf("two weeks before the collision");
    await page.goto(`${record}?p=7&s=${start}-${PAGE_7.length - 1}&r=1#passage`);
    await expect(page.getByRole("heading", { name: "Page 7 of 8" })).toBeVisible();
    await expect(page.locator("mark#passage")).toHaveText("two weeks before the collision");
    const panel = page.getByRole("region", { name: "Check the text against the image" });
    await expectHydrated(panel.getByRole("button", { name: "It matches" }));
    await panel.getByRole("button", { name: "It matches" }).click();
    await expect(panel.getByRole("status")).toHaveText("Saved: the text matches the image.");
    await expect(panel.getByRole("list", { name: "Comparisons with the image" }).getByRole("listitem").first()).toContainText("Sam");
    await expectAccessible(page);
    await shot(page, "d8-4-sam-page7");
    await page.context().close();
  });

  test("Priya, outside the wall, gets nothing: not the matter, the record, the copied link or a name", async ({ browser }) => {
    test.skip(!record, "needs the record from the first test");
    const page = await as(browser, "priya");
    for (const address of [`/matters/${matterId}`, `/matters/${matterId}/file`, record, `${record}?p=7&s=10-40&r=1#passage`]) {
      await page.goto(address);
      // The matter's own pages say "wasn't found" and a record's page says "isn't available": neither says it exists.
      await expect(page.getByRole("heading", { name: /^This matter (wasn't found|isn't available)$/ })).toBeVisible();
      await expect(page.getByText(NAME)).toHaveCount(0);
      await expect(page.getByText(FACT)).toHaveCount(0);
      await expect(page.getByText("Ridgeway")).toHaveCount(0);
      expect(await page.title()).not.toMatch(/Seller|Ridgeway/);
    }
    await shot(page, "d8-5-priya-link");
    // Her list of matters doesn't count it either.
    await page.goto("/matters");
    await expect(page.getByRole("heading", { level: 1, name: /^Matters/ })).toBeVisible();
    await expect(page.getByText(ACQUISITION.name)).toHaveCount(0);
    await expect(page.getByText(ACQUISITION.number)).toHaveCount(0);
    // Dana's own list does hold it, so the check above is about the wall.
    const dana = await as(browser, "dana");
    await dana.goto("/matters");
    await expect(dana.getByText(ACQUISITION.name).first()).toBeVisible();
    await dana.context().close();
    await shot(page, "d8-6-priya-matters");
    await page.context().close();
  });

  test("Dana removes the chart, so the tests that follow find the matter as it was seeded", async ({ browser }) => {
    test.skip(!record, "needs the record from the first test");
    const page = await as(browser, "dana");
    await openRecords(page, matterId);
    const row = page.getByRole("row").filter({ has: page.getByRole("link", { name: NAME }) });
    await expectHydrated(row.getByRole("button", { name: `Remove ${NAME}` }));
    await row.getByRole("button", { name: `Remove ${NAME}` }).click();
    await expect(page.getByRole("status").filter({ hasText: `${NAME} removed.` })).toHaveCount(1);
    await expect(page.getByRole("row").filter({ has: page.getByRole("link", { name: NAME }) })).toHaveCount(0);
    await page.context().close();
  });
});
