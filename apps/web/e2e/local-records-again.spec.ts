import { expect, test, type Page } from "@playwright/test";
import { addMatter, AUTH_STATE, createTestClient, deleteClientsWithDocumentsNamed, deleteReviewTables, expectAccessible, expectHydrated, failRecord, shot } from "./docs-support";

/*
 * What's said before a record is added, and a second reading (Case Review), on local mode's seeded firm. A client has
 * declined AI use: the Records tab says so, and a photo added there is kept and not read. Once the client allows it,
 * Dana has its page read, told first that it's a paid reading. Nobody can read it, so Dana types in what it says: search
 * finds it, a review table links to it, and each says that a person typed it. Then a record whose reading failed is tried
 * again, from the list and from its own page. The verify service reads the pages, in the real background job; without it the walk is
 * skipped. No model is asked here, so the photo's page ends as one that couldn't be read, no longer as one that wasn't.
 */

test.describe.configure({ mode: "serial" });
// The dev server compiles each page on first open.
test.setTimeout(240_000);
test.use({ storageState: AUTH_STATE.dana });

const CLIENT = `Tern Harbor Towing ${Date.now()}`;
const PHOTO = "Dock step.jpg";
const VISIT = "ER visit.pdf";
const LINE = "Patient slipped on the dock step and struck the left elbow.";
const DECLINED = "This client declined AI use, so Spector didn't read this page's image.";
const PAID = "Each page is a paid reading.";
const TYPED = "Step 4 is cracked. Reported to the harbor master on May 2.";
const PASSAGE = "Reported to the harbor master";
const TABLE = "RA spec: dock step";
const QUESTION = "Who was told?";
let client = "";
let matter = "";
let number = "";

/** A one-page PDF with a line of text. */
function pdf(line: string): Buffer {
  const stream = `BT /F1 12 Tf 72 720 Td (${line}) Tj ET`;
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

/** On the client's page, as anybody would. */
async function setAiUse(page: Page, choice: "Allowed" | "Declined") {
  await page.goto(`/clients/${client}`);
  const edit = page.getByRole("button", { name: "Edit AI use" });
  await expectHydrated(edit);
  await edit.click();
  // The field shows the choice before it's saved, so a page opened right after could still be read without it.
  const saving = page.waitForResponse((r) => r.request().method() === "POST" && r.request().headers()["next-action"] !== undefined);
  await page.getByRole("option", { name: choice, exact: true }).click();
  await (await saving).finished();
  await page.reload();
  await expect(page.locator('dt:text-is("AI use") + dd')).toContainText(choice);
}

async function openRecords(page: Page) {
  await page.goto(`/matters/${matter}?tab=records`);
  await expectHydrated(page.getByLabel("Choose records to add"));
}
const row = (page: Page, name: string) => page.getByRole("row").filter({ has: page.getByRole("link", { name }) });
const kept = (page: Page) => page.getByRole("group").filter({ hasText: "What Spector keeps, and who can open it" });

test.beforeAll(async () => {
  client = await createTestClient(CLIENT);
  ({ id: matter, number } = await addMatter(CLIENT, "Dock step fall"));
  await deleteReviewTables(TABLE);
});
test.afterAll(async () => {
  await deleteReviewTables(TABLE);
  await deleteClientsWithDocumentsNamed(CLIENT);
});

test("before the first record the tab says what's kept, who can open it, and that this client's scans aren't read", async ({ page, context }) => {
  test.skip(!(await verifyRunning()), "The verify service isn't running, so a photo isn't read.");
  await setAiUse(page, "Declined");
  await openRecords(page);
  await expect(kept(page)).toContainText("This matter's team, the firm's owners and admins, and anyone covering the matter or given access to it.");
  await expect(page.getByText("so scanned pages and photos are kept but not read")).toBeVisible();
  await expect(page.getByText("neither removing a record nor closing the matter deletes it")).toBeVisible();
  await expectAccessible(page);
  await shot(page, "again-1-kept");

  const camera = await context.newPage();
  await camera.setViewportSize({ width: 900, height: 1200 });
  await camera.setContent(`<body style="margin:0;height:100vh;background:linear-gradient(160deg,#8aa0b4,#3d4c5a 55%,#22303b)"><div style="position:absolute;left:20%;top:55%;width:60%;height:9%;background:#b98a5a;transform:rotate(-4deg)"></div></body>`);
  const photo = await camera.screenshot({ type: "jpeg", quality: 90 });
  await camera.close();
  await page.getByLabel("Choose records to add").setInputFiles({ name: PHOTO, mimeType: "image/jpeg", buffer: photo });
  await expect(row(page, PHOTO).getByText("Ready")).toBeVisible({ timeout: 90_000 });
  await expect(row(page, PHOTO)).toContainText("1 page flagged");
  // It isn't said any more than a line now, and nothing offers to read the page while the client declines.
  await expect(page.getByText("neither removing a record nor closing the matter deletes it")).toBeHidden();
  await expect(page.getByRole("button", { name: /^Read 1 page/ })).toHaveCount(0);
  await row(page, PHOTO).getByRole("link", { name: PHOTO }).click();
  await expect(page.getByText(DECLINED)).toBeVisible();
  await expect(page.getByRole("button", { name: /^Read 1 page/ })).toHaveCount(0);
});

test("once the client allows it, the page can be read, and it's said first that it's a paid reading", async ({ page }) => {
  test.skip(!(await verifyRunning()), "The verify service isn't running, so a photo isn't read.");
  await setAiUse(page, "Allowed");
  await openRecords(page);
  await expect(row(page, PHOTO)).toContainText("1 page not read while the client declined AI use");
  const read = row(page, PHOTO).getByRole("button", { name: `Read 1 page of ${PHOTO}` });
  await read.click();
  const dialog = page.getByRole("dialog", { name: `Read 1 page of ${PHOTO}?` });
  await expect(dialog).toContainText(PAID);
  await expectAccessible(page);
  await shot(page, "again-2-paid");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(read).toBeFocused();
  await expect(row(page, PHOTO).getByText("Ready")).toBeVisible();

  // Its own page offers the same.
  await row(page, PHOTO).getByRole("link", { name: PHOTO }).click();
  await expect(page.getByText("1 page not read while the client declined AI use.")).toBeVisible();
  await expect(page.getByRole("button", { name: `Read 1 page of ${PHOTO}` })).toBeVisible();
  await openRecords(page);
  await read.click();
  await dialog.getByRole("button", { name: "Read 1 page" }).click();
  await expect(dialog).toHaveCount(0);
  // While it's being read the offer is gone, and the "Ready" from before with it.
  await expect(read).toHaveCount(0);
  await expect(row(page, PHOTO).getByText("Ready")).toBeVisible({ timeout: 90_000 });
  await row(page, PHOTO).getByRole("link", { name: PHOTO }).click();
  await expect(page.getByText("Image only; it couldn't be read")).toBeVisible();
  await expect(page.getByText(DECLINED)).toHaveCount(0);
});

test("a page nobody could read is typed in, found by search, and opened from a source that says a person typed it", async ({ page }) => {
  test.skip(!(await verifyRunning()), "The verify service isn't running, so the photo isn't there.");
  await page.setViewportSize({ width: 1400, height: 900 });
  await openRecords(page);
  const search = page.getByRole("searchbox", { name: "Search these records" });
  await search.fill("harbor master");
  await expect(page.getByRole("link", { name: /^Page 1/ })).toHaveCount(0);
  await search.fill("");

  await row(page, PHOTO).getByRole("link", { name: PHOTO }).click();
  const open = page.getByRole("button", { name: "Type in what it says" });
  await expectHydrated(open);
  await open.click();
  await page.getByRole("textbox", { name: "What page 1 says" }).fill(TYPED);
  await expectAccessible(page);
  await shot(page, "again-4-typing");
  await page.getByRole("button", { name: "Save the text" }).click();
  await expect(page.getByText("Saved. Search, chat and reviews now use this text, and say that a person typed it.")).toBeFocused();
  await expect(page.getByTestId("page-text")).toHaveText(TYPED);
  await expect(page.getByText("Typed by a person", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("1 page · 1 typed by a person")).toBeVisible();
  await expect(page.getByText(/^Dana Okafor typed in this page · /)).toBeVisible();
  await expect(open).toHaveCount(0);
  await expectAccessible(page);
  await shot(page, "again-5-typed");

  // Search finds it, says how it got its text, and opens it.
  await openRecords(page);
  await search.fill("harbor master");
  const found = page.getByRole("link", { name: /^Page 1/ });
  await expect(found).toContainText("Typed by a person");
  await shot(page, "again-6-found");
  await found.click();
  await expect(page.getByTestId("page-text")).toContainText(PASSAGE);

  // A review table's answer is linked to a passage of it.
  await page.goto("/review-tables");
  const make = page.getByRole("button", { name: "New table" });
  await expectHydrated(make);
  await make.click();
  const dialog = page.getByRole("dialog", { name: "New review table" });
  await dialog.getByRole("combobox", { name: "Matter" }).click();
  await page.getByRole("option", { name: `${number} · Dock step fall` }).click();
  await dialog.getByRole("textbox", { name: "Name" }).fill(TABLE);
  await dialog.getByRole("button", { name: "Make table" }).click();
  await page.getByRole("button", { name: "Add question" }).click();
  const ask = page.getByRole("dialog", { name: "Add a question" });
  await ask.getByRole("textbox", { name: "Question" }).fill(QUESTION);
  await ask.getByRole("button", { name: "Add question" }).click();
  await expect(ask).toBeHidden();
  await page.getByRole("button", { name: "Add documents" }).click();
  const add = page.getByRole("dialog", { name: "Add documents" });
  await add.getByRole("checkbox", { name: PHOTO }).click();
  await add.getByRole("button", { name: "Add document" }).click();
  await expect(add).toBeHidden();
  await page.getByRole("button", { name: new RegExp(`^Who was told\\?, ${PHOTO}: `) }).click();
  await page.getByRole("textbox", { name: `${QUESTION}, ${PHOTO}` }).fill("The harbor master");
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: `Actions for ${QUESTION}, ${PHOTO}` }).click();
  await page.getByRole("menuitem", { name: "Link a source…" }).click();
  const picker = page.getByRole("dialog", { name: "Link a source" });
  const text = picker.getByRole("textbox", { name: "Passage" });
  await expect(text).toHaveValue(TYPED);
  const start = TYPED.indexOf(PASSAGE);
  await text.focus();
  await text.evaluate((el: HTMLTextAreaElement, [a, b]) => el.setSelectionRange(a!, b!), [start, start + PASSAGE.length - 1]);
  await page.keyboard.press("Shift+ArrowRight");
  await expect(picker.getByText(`Selected: “${PASSAGE}”`)).toBeVisible();
  await picker.getByRole("button", { name: "Link passage" }).click();
  await expect(picker).toBeHidden();
  const source = page.getByRole("link", { name: "Source p. 1, typed by a person" });
  await expect(source).toBeVisible();
  await expectAccessible(page);
  await shot(page, "again-7-source");
  const table = page.url();

  // The citation opens the page with the passage marked, and says why the photo has no mark on it.
  await page.keyboard.press("Escape");
  await source.click();
  // Its third reading: left unread, then tried and not readable, then typed in.
  await expect(page).toHaveURL(new RegExp(`\\?p=1&s=${start}-${start + PASSAGE.length}&r=3#passage$`));
  await expect(page.locator("mark#passage")).toHaveText(PASSAGE);
  await expect(page.getByText("A person typed in its text, so the passage is marked only in the text.")).toBeVisible();
  await expectAccessible(page);
  await shot(page, "again-8-cited");

  // A word of the passage was mistyped, and is corrected: the citation made before says that its source changed.
  const correct = page.getByRole("button", { name: "Correct the text" });
  await expectHydrated(correct);
  await correct.click();
  await page.getByRole("textbox", { name: "The text of page 1" }).fill(TYPED.replace("harbor master", "harbor police"));
  await page.getByRole("textbox", { name: "Why you're changing it" }).fill("Mistyped who was told");
  await page.getByRole("button", { name: "Save the correction" }).click();
  await expect(page.getByTestId("page-text")).toContainText("harbor police");
  await expect(page.getByText("Typed by a person", { exact: true }).first()).toBeVisible();
  await page.goto(table);
  await expectHydrated(page.getByRole("button", { name: "Add documents" }));
  await expect(page.getByText("Source changed")).toBeVisible();
});

test("a record that couldn't be read is tried again, from the list and from its page; one no reading would change isn't", async ({ page }) => {
  test.skip(!(await verifyRunning()), "The verify service isn't running, so nothing is read.");
  await openRecords(page);
  await page.getByLabel("Choose records to add").setInputFiles({ name: VISIT, mimeType: "application/pdf", buffer: pdf(LINE) });
  await expect(row(page, VISIT).getByText("Ready")).toBeVisible({ timeout: 90_000 });

  await failRecord(VISIT, "Spector couldn't finish reading this record.");
  await openRecords(page);
  await expect(row(page, VISIT)).toContainText("Couldn't read");
  await row(page, VISIT).getByRole("button", { name: `Try again to read ${VISIT}` }).click();
  const dialog = page.getByRole("dialog", { name: `Read ${VISIT} again?` });
  await expect(dialog).toContainText("Each scanned page is a paid reading.");
  await shot(page, "again-3-failed");
  await dialog.getByRole("button", { name: "Try again" }).click();
  await expect(row(page, VISIT).getByText("Ready")).toBeVisible({ timeout: 90_000 });
  await row(page, VISIT).getByRole("link", { name: VISIT }).click();
  await expect(page.locator("pre")).toContainText(LINE);

  await failRecord(VISIT, "Spector couldn't finish reading this record.");
  await page.reload();
  const again = page.getByRole("button", { name: `Try again to read ${VISIT}` });
  await expectHydrated(again);
  await expectAccessible(page);
  await again.click();
  await dialog.getByRole("button", { name: "Try again" }).click();
  await expect(again).toHaveCount(0);
  await expect(async () => {
    await page.reload();
    await expect(page.locator("pre")).toContainText(LINE, { timeout: 5_000 });
  }).toPass({ timeout: 90_000 });

  await failRecord(VISIT, "The file is not a readable PDF.");
  await openRecords(page);
  await expect(row(page, VISIT)).toContainText("The file is not a readable PDF.");
  await expect(row(page, VISIT).getByRole("button", { name: /Try again/ })).toHaveCount(0);
  await expect(row(page, VISIT).getByRole("button", { name: /^Remove/ })).toBeVisible();
});
