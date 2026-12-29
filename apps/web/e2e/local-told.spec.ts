import { expect, test, type Page } from "@playwright/test";
import { addMatter, AUTH_STATE, createTestClient, createTestDocument, CONTRACT, deleteClientsWithDocumentsNamed, deleteDocumentsTitledLike, expectAccessible, expectHydrated, matterIdByNumber } from "./docs-support";
import { sendIntake } from "./intake-steps";

/*
 * Whoever something waits on is told (M1; 20261228001010), on local mode's seeded firm. Someone with no account sends
 * the firm's form: Dana, its owner, is told and opens the lead. Priya asks Dana to approve a package;
 * the notice opens the outbox at that package, below others, and Dana's answer reaches Priya. Dana gives Priya a check
 * on a matter's closing, and the notice opens it. Who hears of what, and when a notice is read, is in
 * packages/db/test/told-what-waits.test.ts.
 */

test.describe.configure({ mode: "serial" });
// The dev server compiles each page on first open.
test.setTimeout(240_000);

const SHOTS = process.env.SPECTOR_E2E_SHOTS;
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` });
};
const now = Date.now();
const INQUIRER = `Marla Quince ${now}`;
const CLIENT = `Pierhead Storage ${now}`;
const LETTER = `Told letter ${now}`;
const PACKAGE = `Demand letter ${now}`;
let closing = { id: "", number: "" };

test.beforeAll(async () => {
  await createTestClient(CLIENT);
  closing = await addMatter(CLIENT, "Pier licence", "open");
  await createTestDocument({ title: LETTER, matterNumber: CONTRACT.number });
});
test.afterAll(async () => {
  await deleteDocumentsTitledLike(LETTER);
  await deleteClientsWithDocumentsNamed(CLIENT);
});

/** The member's latest notice with these words, with the rail's panel open on it. */
async function notice(page: Page, words: string) {
  await page.goto("/matters");
  const bell = page.getByRole("button", { name: /^Notifications/ });
  await expectHydrated(bell);
  await bell.click();
  const found = page.getByRole("dialog", { name: "Notifications" }).getByRole("link").filter({ hasText: words }).first();
  await expect(found).toBeVisible();
  return found;
}

/** A package of the test's letter, made on the matter's outbox, which is open. */
async function makePackage(page: Page, title: string) {
  await page.getByRole("button", { name: "New package" }).click();
  const dialog = page.getByRole("dialog", { name: "New package" });
  await dialog.getByLabel("Title", { exact: true }).fill(title);
  await dialog.getByLabel("Purpose").fill("Ask for the deposit back");
  await dialog.getByLabel("Document", { exact: true }).click();
  await page.getByRole("option", { name: LETTER }).click();
  await dialog.getByLabel("Recipient 1 name").fill("Ada Moss");
  await dialog.getByLabel("Recipient 1 address").fill("ada@pierhead.example");
  await dialog.getByRole("button", { name: "Make package" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("article", { name: title })).toBeVisible();
}

test.describe("an inquiry from the firm's form", () => {
  test("somebody sends it, and Dana is told and opens the lead", async ({ browser }) => {
    const staff = await browser.newContext({ storageState: AUTH_STATE.dana });
    const page = await staff.newPage();
    await page.goto("/settings/brand");
    const review = page.getByRole("button", { name: "Review and publish" });
    await expectHydrated(review);
    const card = page.getByRole("region", { name: "Intake form" });
    // A run against a server whose data is kept may find the brand published already.
    if (!(await card.isVisible())) {
      await review.click();
      await page.getByRole("button", { name: "Publish brand" }).click();
    }
    await expect(card).toBeVisible();
    const form = (await card.locator("code").textContent()) ?? "";
    await expect(page.getByRole("region", { name: "Consultations from the form" })).toContainText("They're told of every inquiry the form brings");

    const outside = await browser.newContext();
    const theirs = await outside.newPage();
    await theirs.goto(form);
    await sendIntake(theirs, { help: "My landlord kept the deposit.", name: INQUIRER, email: "marla@example.com" });
    await outside.close();

    const told = await notice(page, `${INQUIRER} sent your intake form`);
    await expectAccessible(page);
    await shot(page, "told-1-inquiry");
    await told.click();
    await expect(page).toHaveURL(/\/clients\/[0-9a-f-]{36}$/);
    await expect(page.getByRole("region", { name: "Inquiry from the intake form" })).toContainText("Conflict check to review");
    await staff.close();
  });
});

test.describe("a package that needs approval", () => {
  test.describe("Priya asks", () => {
    test.use({ storageState: AUTH_STATE.priya });
    test("for Dana's approval, with a word on why", async ({ page }) => {
      await page.goto(`/matters/${await matterIdByNumber(CONTRACT.number)}/outbox`);
      await expectHydrated(page.getByRole("button", { name: "New package" }));
      await makePackage(page, PACKAGE);
      const card = page.getByRole("article", { name: PACKAGE });
      await card.getByRole("button", { name: "Ask for approval" }).click();
      const dialog = page.getByRole("dialog", { name: "Ask for approval" });
      await dialog.getByLabel("Who approves it").click();
      await page.getByRole("option", { name: "Dana Okafor" }).click();
      await dialog.getByLabel("Note").fill("They want it before the hearing");
      await dialog.getByRole("button", { name: "Ask", exact: true }).click();
      await expect(card).toContainText("asked Dana Okafor to approve it");
      // Newer ones, which the page lists first.
      for (const n of [1, 2, 3, 4]) await makePackage(page, `Cover note ${n} ${now}`);
    });
  });

  test.describe("Dana answers", () => {
    test.use({ storageState: AUTH_STATE.dana });
    test("from the notice, which opens the outbox at that package", async ({ page }) => {
      const asked = await notice(page, `Priya Natarajan asked you to approve ${PACKAGE} before it goes out`);
      await expect(asked).toContainText("“They want it before the hearing”");
      await expectAccessible(page);
      await shot(page, "told-2-approval");
      await asked.click();
      await expect(page).toHaveURL(/\/outbox#release-[0-9a-f-]{36}$/);
      const card = page.getByRole("article", { name: PACKAGE });
      await expect(card).toBeInViewport({ ratio: 1 });
      await shot(page, "told-3-outbox");
      await card.getByRole("button", { name: "Ask for changes" }).click();
      const dialog = page.getByRole("dialog", { name: "Ask for changes" });
      await dialog.getByLabel("What should change").fill("Name the clause they broke");
      await dialog.getByRole("button", { name: "Ask for changes" }).click();
      await expect(card).toContainText("Dana Okafor asked for changes");
    });
  });

  test.describe("Priya hears", () => {
    test.use({ storageState: AUTH_STATE.priya });
    test("what to change", async ({ page }) => {
      const answer = await notice(page, `Dana Okafor asked for changes to ${PACKAGE}`);
      await expect(answer).toContainText("“Name the clause they broke”");
      await shot(page, "told-4-changes");
      await answer.click();
      await expect(page.getByRole("article", { name: PACKAGE })).toBeInViewport({ ratio: 1 });
    });
  });
});

test.describe("a check on a matter's closing", () => {
  test.describe("Dana gives it", () => {
    test.use({ storageState: AUTH_STATE.dana });
    test("to Priya", async ({ page }) => {
      await page.goto(`/matters/${closing.id}/closing`);
      const owner = page.getByRole("button", { name: /sees to Closing letter to the client\. Give it to someone else$/ });
      await expectHydrated(owner);
      await owner.click();
      await page.getByRole("menuitemradio", { name: "Priya Natarajan" }).click();
      await expect(page.getByRole("button", { name: /^Priya Natarajan sees to Closing letter/ })).toBeVisible();
    });
  });

  test.describe("Priya hears", () => {
    test.use({ storageState: AUTH_STATE.priya });
    test("and opens the matter's closing page", async ({ page }) => {
      const given = await notice(page, "Dana Okafor asked you to see to the closing letter so Pier licence can close");
      await expectAccessible(page);
      await shot(page, "told-5-check");
      await given.click();
      await expect(page).toHaveURL(`/matters/${closing.id}/closing`);
      await expect(page.getByRole("region", { name: "Left to settle" })).toContainText("Closing letter to the client");
    });
  });
});
