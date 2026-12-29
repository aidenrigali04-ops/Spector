import { expect, test, type Page } from "@playwright/test";
import { addMatter, AUTH_STATE, createTestClient, deleteClientsWithDocumentsNamed, expectAccessible, expectHydrated } from "./docs-support";

/*
 * Records found by what their pages say (Firm setup slice 5), on local mode's seeded firm. A client has two matters: one
 * the whole firm opens and one only Dana does. Dana adds a chart and bills to the first and a report to the second, finds
 * a word on the Records tab, follows it from page to page in the page viewer, and finds it across both matters from ⌘K.
 * Priya, a paralegal, finds the first matter's pages and nothing of the second: its words, its record's name and its
 * address answer as words nobody wrote. Pages are read by the verify service; without it the walk is skipped, and says so.
 * How words are matched and counted is proven in packages/db/test/record-search.test.ts.
 * The counts are the whole firm's, so the word looked for is one no other spec puts in a record.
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

test.describe.configure({ mode: "serial" });
// The dev server compiles each page on first open.
test.setTimeout(240_000);

const SHOTS = process.env.SPECTOR_E2E_SHOTS;
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` });
};
const CLIENT = `Harwick Marine ${Date.now()}`;
const CHART = "Harbor clinic chart.pdf";
const BILLS = "Physical therapy bills.pdf";
const REPORT = "Ostrander report.pdf";
let open = { id: "", number: "" };
let quiet = { id: "", number: "" };
let report = "";

test.beforeAll(async () => {
  await createTestClient(CLIENT);
  open = await addMatter(CLIENT, "Dock injury claim", "open");
  quiet = await addMatter(CLIENT, "Quiet settlement");
});
test.afterAll(() => deleteClientsWithDocumentsNamed(CLIENT));

const box = (page: Page, name: string) => page.getByRole("searchbox", { name });
const found = (page: Page) => page.getByTestId("page-text").locator("mark[data-found]");
/** Every address the page asks for: what's looked for must be in none of them. */
function addresses(page: Page): string[] {
  const urls: string[] = [];
  page.on("request", (r) => urls.push(decodeURIComponent(r.url())));
  return urls;
}

async function addRecords(page: Page, matter: string, files: [string, string[]][]) {
  await page.goto(`/matters/${matter}?tab=records`);
  const drop = page.getByLabel("Choose records to add");
  await expectHydrated(drop);
  await drop.setInputFiles(files.map(([name, lines]) => ({ name, mimeType: "application/pdf", buffer: pdf(lines) })));
  for (const [name] of files) {
    await expect(page.getByRole("row").filter({ has: page.getByRole("link", { name }) }).getByText("Ready")).toBeVisible({ timeout: 90_000 });
  }
}

test.describe("as Dana", () => {
  test.use({ storageState: AUTH_STATE.dana });

  test("finds a word on a matter's records, and follows it from page to page", async ({ page }) => {
    test.skip(!(await verifyRunning()), "The verify service isn't running, so no page is read: there is nothing to search.");
    await addRecords(page, quiet.id, [[REPORT, ["Examined by Dr. Ostrander for thoracic pain and sarcoidosis."]]]);
    report = (await page.getByRole("link", { name: REPORT }).getAttribute("href"))!;
    await addRecords(page, open.id, [
      [CHART, ["Intake form, dock foreman.", "Knee exam normal.", "Thoracic strain after the fall.", "Medication list.", "Thoracic pain is better with therapy.", "Discharged. No thoracic tenderness."]],
      [BILLS, ["Therapy for the thoracic spine, 45 minutes, $180.00.", "Neck/back care. Balance due $1,200.50."]],
    ]);

    const urls = addresses(page);
    await box(page, "Search these records").fill("thoracic");
    await expect(page.getByText("2 records, 4 pages")).toBeVisible();
    await expect(page.getByRole("listitem").getByRole("heading", { level: 3 })).toHaveText([CHART, BILLS], { useInnerText: true });
    await expect(page.getByText("Ostrander")).toHaveCount(0);
    await expectAccessible(page);
    await shot(page, "s5-1-tab");
    await box(page, "Search these records").fill('"thoracic pain"');
    await expect(page.getByText("1 record, 1 page")).toBeVisible();
    await expect(page.locator("li mark")).toHaveText(["Thoracic pain"]);
    // An amount however it's written, and words with only a stroke between them.
    await box(page, "Search these records").fill("back 1200.50");
    await expect(page.locator("li mark")).toHaveText(["back", "1,200.50"]);
    await box(page, "Search these records").fill("thoracic");
    await expect(page.getByText("2 records, 4 pages")).toBeVisible();

    await page.getByRole("link", { name: /^Page 5/ }).click();
    await expect(page).toHaveURL(/\/records\/[0-9a-f-]{36}\?p=5#find=thoracic$/);
    await expect(page.getByRole("heading", { level: 1, name: CHART })).toBeVisible();
    await expect(found(page)).toHaveText(["Thoracic"]);
    const finder = page.getByRole("search", { name: "This record" });
    await expect(finder).toContainText("On 3 pages, this one included");
    await expectAccessible(page);
    await shot(page, "s5-2-page");
    await finder.getByRole("link", { name: "Next match" }).click();
    await expect(page.getByRole("heading", { name: "Page 6 of 6" })).toBeVisible();
    await expect(found(page)).toHaveText(["thoracic"]);
    // Enter goes on, round to the first; and other words are looked for from here.
    await finder.getByRole("searchbox").press("Enter");
    await expect(page.getByRole("heading", { name: "Page 3 of 6" })).toBeVisible();
    await expect(found(page)).toHaveText(["Thoracic"]);
    await finder.getByRole("searchbox").fill("knee");
    await expect(finder).toContainText("Only on page 2");
    await expect(found(page)).toHaveCount(0);

    // Back on the tab, with the same search.
    await finder.getByRole("searchbox").fill("thoracic");
    await expect(finder).toContainText("On 3 pages, this one included");
    await page.getByRole("link", { name: "Back to the matter" }).click();
    await expect(page.getByText("2 records, 4 pages")).toBeVisible();
    await expect(box(page, "Search these records")).toHaveValue("thoracic");
    // The words went to the server in no address, and a reload keeps them.
    expect(urls.filter((u) => /thoracic|knee/i.test(u))).toEqual([]);
    await page.reload();
    await expect(page.getByText("2 records, 4 pages")).toBeVisible();
    await box(page, "Search these records").fill("thoracotomy");
    await expect(page.getByRole("heading", { name: "Nothing found for “thoracotomy”" })).toBeVisible();
  });

  test("finds it across every matter, from ⌘K", async ({ page }) => {
    test.skip(!report, "needs the records from the test before");
    await page.goto(`/matters/${open.id}`);
    await expectHydrated(page.getByRole("tab", { name: "Records" }));
    await page.keyboard.press("ControlOrMeta+k");
    await page.getByRole("combobox").fill("thoracic");
    await expect(page.getByRole("option", { name: /^Ostrander report\.pdf/ })).toBeVisible();
    await expect(page.getByRole("option", { name: /^Harbor clinic chart\.pdf/ })).toBeVisible();
    await shot(page, "s5-3-palette");
    await page.getByRole("option", { name: /^See every match/ }).click();
    await expect(page).toHaveURL(/\/matters\/records#find=thoracic$/);
    await expect(page.getByRole("heading", { level: 1, name: "Search records" })).toBeVisible();
    await expect(page.getByText("3 records, 5 pages")).toBeVisible();
    await expect(page.getByRole("link", { name: `${quiet.number} Quiet settlement` })).toHaveAttribute("href", `/matters/${quiet.id}`);
    await expectAccessible(page);
    await shot(page, "s5-4-all");
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await shot(page, "s5-5-all-phone");
    // A page opened from here on a phone goes down to the words.
    await page.getByRole("link", { name: /^Page 5/ }).click();
    await expect(found(page)).toBeInViewport();
    await shot(page, "s5-6-page-phone");
  });
});

test.describe("as Priya, who can't open the quiet matter", () => {
  test.use({ storageState: AUTH_STATE.priya });

  test("finds what they can open, and nothing that hints at the rest", async ({ page }) => {
    test.skip(!report, "needs the records from the first test");
    await page.goto("/matters/records#find=thoracic");
    await expect(page.getByText("2 records, 4 pages")).toBeVisible();
    await expect(page.getByText(/Ostrander|Quiet settlement/)).toHaveCount(0);

    // What only the quiet matter says answers as a word nobody wrote does, by its text and by its record's name.
    const said = async (words: string) => {
      await box(page, "Search records").fill(words);
      await expect(page.getByRole("heading", { name: `Nothing found for “${words}”` })).toBeVisible();
      return (await page.getByRole("main").innerText()).replaceAll(words, "…");
    };
    const nobody = await said("xylophone");
    expect(await said("sarcoidosis")).toBe(nobody);
    expect(await said("ostrander")).toBe(nobody);
    await expectAccessible(page);
    await shot(page, "s5-7-priya");
    await page.keyboard.press("ControlOrMeta+k");
    await page.getByRole("combobox").fill("sarcoidosis");
    await expect(page.getByText("Nothing matches.")).toBeVisible();

    // And its address, asked for directly.
    const ask = (record: string) => page.request.post("/api/crm/records/find", { data: { record, q: "sarcoidosis", page: 1 } });
    const [theirs, none] = await Promise.all([ask(report.split("/").at(-1)!), ask("5eed0000-0000-4000-8000-0000000e0fff")]);
    expect([theirs.status(), await theirs.text()]).toEqual([none.status(), await none.text()]);
    expect(theirs.status()).toBe(404);
    await page.goto(`${report}?p=1#find=sarcoidosis`);
    await expect(page.getByRole("heading", { name: "This matter isn't available" })).toBeVisible();
  });
});
