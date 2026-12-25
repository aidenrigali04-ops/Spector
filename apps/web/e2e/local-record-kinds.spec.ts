import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { cut, p, PAGE_BREAK, r, tracked, wordFile } from "../src/server/records/word-file";
import { addMatter, AUTH_STATE, createTestClient, deleteClientsWithDocumentsNamed, expectAccessible, expectHydrated } from "./docs-support";

/*
 * Word files and photos as a matter's records (Firm setup slice 5), on local mode's seeded firm. On a matter only Dana
 * opens, Dana adds a Word affidavit and a photo together, and a letter from an old Word that can't be added. The
 * affidavit reads page by page, with the comment and the deletion in it told below its page; the photo is shown as it was
 * taken; both are handed back byte for byte, under their names. Priya, who can't open the matter, is answered as if there
 * were no such record. What a Word page says is proven in src/server/records/word-pages.test.ts. The photo is read by the
 * verify service; without it the walk is skipped, and says so. No model is asked, so the photo's words stay unread.
 */

test.describe.configure({ mode: "serial" });
// The dev server compiles each page on first open.
test.setTimeout(240_000);

const SHOTS = process.env.SPECTOR_E2E_SHOTS;
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` });
};
const CLIENT = `Alder Point Ferries ${Date.now()}`;
const AFFIDAVIT = "Nurse's affidavit (signed).docx";
const PHOTO = "Left knée, day two.jpg";
const OLD = "Intake letter 2003.doc";
let matter = "";
const address: Record<string, string> = {};
const original: Record<string, Buffer> = {};

const says = (text: string) => p(text, '<w:spacing w:after="160"/>');
const affidavit = () =>
  Buffer.from(
    wordFile({
      comments: `<w:comment w:id="0" w:author="Sam Reyes" w:date="2026-03-12T17:00:00Z">${p("Check this against the visit log.")}</w:comment>`,
      body: [
        says("AFFIDAVIT OF MARISOL VANCE, R.N."),
        says("I am a registered nurse with Alder Point Home Health. I make this affidavit from my own knowledge and from the notes I kept at each visit."),
        p(
          `${r("I visited the patient at home ")}<w:commentRangeStart w:id="0"/>${tracked("del", cut("three"), "Sam Reyes", "2026-03-12T17:00:00Z")}${tracked("ins", r("four"), "Sam Reyes", "2026-03-12T17:00:00Z")}${r(" times")}<w:commentRangeEnd w:id="0"/><w:r><w:commentReference w:id="0"/></w:r>${r(", the first on March 9, 2026.")}`,
        ),
        p(PAGE_BREAK + r("At the second visit the left knee was still swollen, and the patient could not climb the stairs without help.")),
        says("Sworn before me on March 30, 2026."),
      ].join(""),
    }),
  );

/** A photo, made here: a page of shapes and light, saved as a JPEG. */
async function photo(page: Page): Promise<Buffer> {
  await page.setViewportSize({ width: 900, height: 1200 });
  await page.setContent(
    `<body style="margin:0;height:100vh;background:radial-gradient(circle at 45% 40%,#e9c3a4 0 22%,#c98f6b 40%,#5b6b7c 62%,#2e3a47)">
     <div style="position:absolute;left:38%;top:34%;width:20%;height:14%;border-radius:50%;background:#b4574f;filter:blur(24px)"></div></body>`,
  );
  return page.screenshot({ type: "jpeg", quality: 90 });
}

async function verifyRunning(): Promise<boolean> {
  try {
    return (await fetch("http://127.0.0.1:8787/health", { signal: AbortSignal.timeout(1000) })).ok;
  } catch {
    return false;
  }
}

test.beforeAll(async () => {
  await createTestClient(CLIENT);
  matter = (await addMatter(CLIENT, "Gangway fall")).id;
});
test.afterAll(() => deleteClientsWithDocumentsNamed(CLIENT));

const row = (page: Page, name: string) => page.getByRole("row").filter({ has: page.getByRole("link", { name }) });

/** Saves the record being looked at, and checks it's the file that was added, under its name, with the page still there. */
async function expectOriginal(page: Page, name: string) {
  const here = page.url();
  const [saved] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: "Download the original" }).click()]);
  expect(saved.suggestedFilename()).toBe(name);
  expect((await readFile(await saved.path())).equals(original[name]!)).toBe(true);
  expect(page.url()).toBe(here);
}

/** The page on a phone: nothing wider than the screen. */
async function onPhone(page: Page, name: string) {
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await shot(page, name);
}

test.describe("as Dana", () => {
  test.use({ storageState: AUTH_STATE.dana });

  test("adds a Word file and a photo together, and is told what to do with an old Word file", async ({ page, context }) => {
    test.skip(!(await verifyRunning()), "The verify service isn't running, so a photo isn't read.");
    original[AFFIDAVIT] = affidavit();
    const camera = await context.newPage();
    original[PHOTO] = await photo(camera);
    await camera.close();

    await page.goto(`/matters/${matter}?tab=records`);
    const drop = page.getByLabel("Choose records to add");
    await expectHydrated(drop);
    await expect(page.getByText("Drop records here: PDFs, Word files or photos, up to 200 MB each.")).toBeVisible();
    await drop.setInputFiles([
      { name: AFFIDAVIT, mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", buffer: original[AFFIDAVIT] },
      { name: PHOTO, mimeType: "image/jpeg", buffer: original[PHOTO] },
      { name: OLD, mimeType: "application/msword", buffer: Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0]) },
    ]);
    await expect(page.getByRole("list", { name: "Uploads" }).getByRole("listitem").filter({ hasText: OLD })).toContainText(
      "This is an older kind of Word file. Open it in Word and save it as .docx, then add that.",
    );
    for (const name of [AFFIDAVIT, PHOTO]) await expect(row(page, name).getByText("Ready")).toBeVisible({ timeout: 90_000 });
    await expect(row(page, AFFIDAVIT)).toContainText(/Word file · \d+ KB/);
    await expect(row(page, AFFIDAVIT)).toContainText("None flagged");
    await expect(row(page, PHOTO)).toContainText(/Photo · \d+ KB/);
    await expect(row(page, PHOTO)).toContainText("1 page flagged");
    await expectAccessible(page);
    await shot(page, "s5-10-kinds");
    for (const name of [AFFIDAVIT, PHOTO]) address[name] = (await row(page, name).getByRole("link", { name }).getAttribute("href"))!;
  });

  test("reads the Word file page by page, finds its words, and downloads it", async ({ page }) => {
    test.skip(!address[AFFIDAVIT], "needs the records from the test before");
    await page.goto(address[AFFIDAVIT]!);
    await expect(page.getByRole("heading", { level: 1, name: AFFIDAVIT })).toBeVisible();
    await expect(page.getByText("2 pages from the Word file's text")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Page 1 of 2" })).toBeVisible();
    const text = page.getByTestId("page-text");
    await expect(text).toContainText("I visited the patient at home four times, the first on March 9, 2026.");
    // What was deleted, and a comment, are beside the page and no part of what it says.
    const beside = page.getByRole("region", { name: "Changes, comments and hidden text" });
    await expect(beside).toContainText("Deleted after “I visited the patient at home”: “three” (Sam Reyes, Mar 12, 2026)");
    await expect(beside).toContainText("Comment on “four times”: “Check this against the visit log.” (Sam Reyes, Mar 12, 2026)");
    for (const words of ["three", "Check this", "Sam Reyes"]) await expect(text).not.toContainText(words);
    // There's no picture of a Word page, so none is offered.
    await expect(page.getByRole("navigation", { name: "Show" })).toHaveCount(0);
    await expect(page.getByRole("img", { name: /^Image of page/ })).toHaveCount(0);
    await expect(page.getByText("Page numbers can differ from the ones Word shows.")).toBeVisible();
    await expectAccessible(page);
    await shot(page, "s5-11-word");
    await expectOriginal(page, AFFIDAVIT);

    await page.goto(`/matters/${matter}?tab=records#find=swollen`);
    await expect(page.getByText("1 record, 1 page")).toBeVisible();
    await page.getByRole("link", { name: /^Page 2/ }).click();
    await expect(page.getByRole("heading", { name: "Page 2 of 2" })).toBeVisible();
    await expect(text.locator("mark[data-found]")).toHaveText(["swollen"]);
    await onPhone(page, "s5-12-word-phone");
  });

  test("shows the photo as it was taken, and downloads it", async ({ page }) => {
    test.skip(!address[PHOTO], "needs the records from the first test");
    await page.goto(address[PHOTO]!);
    await expect(page.getByRole("heading", { level: 1, name: PHOTO })).toBeVisible();
    const image = page.getByRole("img", { name: "Image of page 1" });
    await expect(image).toBeVisible();
    expect(await image.evaluate((img: HTMLImageElement) => [img.naturalWidth, img.naturalHeight])).toEqual([900, 1200]);
    await expect(page.getByText("Image only; it couldn't be read")).toBeVisible();
    await expectAccessible(page);
    await shot(page, "s5-13-photo");
    await expectOriginal(page, PHOTO);
    await onPhone(page, "s5-14-photo-phone");
  });
});

test("Priya, who can't open the matter, asks for the original and is told what a missing one says", async ({ browser }) => {
  test.skip(!address[AFFIDAVIT], "needs the records from the first test");
  const context = await browser.newContext({ storageState: AUTH_STATE.priya });
  const ask = async (record: string) => {
    const answer = await context.request.get(`/api/crm/records/${record}/original`, { maxRedirects: 0 });
    return [answer.status(), await answer.text()];
  };
  const none = await ask("5eed0000-0000-4000-8000-0000000e0fff");
  expect(none[0]).toBe(404);
  for (const at of Object.values(address)) expect(await ask(at.split("/").at(-1)!)).toEqual(none);
  await context.close();
});
