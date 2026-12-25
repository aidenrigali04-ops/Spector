import { expect, test, type Page } from "@playwright/test";
import { ACQUISITION, AUTH_STATE, BELLHAVEN, CONTRACT, expectAccessible, expectHydrated, RIDGEWAY } from "./docs-support";

/*
 * Pre-bill review and approval (M5, slice 2b), as the people of local mode's seeded firm use them.
 *
 *   Sam (attorney)  finds time recorded on the wrong matter and moves it; builds a draft on the contract dispute,
 *                   (and one on the acquisition, which Dana leads), writes a line down, marks one no charge, splits one, and asks for approval
 *   Dana (owner)    finds the draft waiting for her, sends it back with a note, then approves the corrected draft
 *   Sam             sees her note, corrects the draft, asks again, and finalizes it once it is approved
 */

const SHOTS = process.env.SPECTOR_E2E_SHOTS;
const DISPUTE = `${BELLHAVEN} · ${CONTRACT.name}`;
/** Dana leads the acquisition, so Sam's draft on it needs her approval. */
const REVIEW = `${RIDGEWAY} · ${ACQUISITION.name}`;
const MISFILED = "Prebill spec: acquisition call filed on the dispute";
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
};
const saved = (page: Page) => expect(page.getByRole("status").filter({ hasText: "Draft saved" })).toBeVisible();
const lineAction = async (page: Page, n: number, item: string) => {
  await page.getByRole("button", { name: `Line ${n} actions` }).click();
  await page.getByRole("menuitem", { name: item }).click();
};
const startDraft = async (page: Page, matter: string) => {
  await page.goto("/invoices");
  const create = page.getByRole("button", { name: "Create invoice" });
  await expectHydrated(create);
  await create.click();
  const dialog = page.getByRole("dialog", { name: "New invoice" });
  await dialog.getByRole("combobox", { name: "Matter" }).click();
  await page.getByRole("option", { name: matter }).click();
  await dialog.getByRole("button", { name: "Start draft" }).click();
  await expect(page).toHaveURL(/\/invoices\/[0-9a-f-]{36}\/edit$/);
  await expectHydrated(page.getByRole("button", { name: "Review invoice" }));
};
const addTime = async (page: Page, n: number, words: string, hours: string) => {
  await page.getByRole("button", { name: "Add item" }).click();
  await page.getByRole("menuitem", { name: "Time" }).click();
  await page.getByRole("textbox", { name: `Line ${n} description` }).fill(words);
  await page.getByRole("textbox", { name: `Line ${n} hours` }).fill(hours);
  await page.getByRole("textbox", { name: `Line ${n} rate` }).fill("400");
};

test.describe.configure({ mode: "serial" });

let draftUrl = "";

test.describe("Sam prepares the bill", () => {
  test.use({ storageState: AUTH_STATE.sam });

  test("time recorded on the wrong matter moves off the draft to the right one, with a note", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/invoices/time");
    const quick = page.getByRole("textbox", { name: /^Quick entry, for / });
    await expectHydrated(quick);
    await quick.fill(`0.5 contract ${MISFILED}`);
    await quick.press("Enter");
    await expect(page.getByRole("status").filter({ hasText: /Recorded 0\.5 h/ }).first()).toBeVisible();

    await startDraft(page, DISPUTE);
    const addWork = page.getByRole("button", { name: /^Add unbilled work \(\d+\)$/ });
    await addWork.click();
    const sheet = page.getByRole("dialog", { name: "Add unbilled work" });
    await expect(sheet.getByRole("checkbox", { name: new RegExp(MISFILED) })).toBeChecked();
    const adding = await sheet.getByRole("checkbox", { checked: true }).count();
    await sheet.getByRole("button", { name: new RegExp(`^Add ${adding} items?$`) }).click();
    const descriptions = page.getByRole("textbox", { name: /^Line \d+ description$/ });
    await expect(descriptions).toHaveCount(adding);
    await saved(page);
    const texts = await descriptions.evaluateAll((els) => els.map((el) => (el as HTMLTextAreaElement).value));
    const n = texts.indexOf(MISFILED) + 1;
    expect(n).toBeGreaterThan(0);

    await lineAction(page, n, "Move to another matter…");
    const move = page.getByRole("dialog", { name: `Move line ${n} to another matter` });
    await expect(move.getByRole("button", { name: "Move work" })).toBeDisabled();
    await move.getByRole("combobox", { name: "Matter" }).click();
    await expect(page.getByRole("option", { name: DISPUTE })).toHaveCount(0);
    await page.getByRole("option", { name: /Ridgeway acquisition review/ }).click();
    await move.getByRole("textbox", { name: "Why it is moving" }).fill("The call was about the acquisition");
    await expectAccessible(page);
    await shot(page, "prebill-move");
    await move.getByRole("button", { name: "Move work" }).click();
    await expectHydrated(page.getByRole("button", { name: "Review invoice" }));
    await expect(page.getByRole("textbox", { name: /^Line \d+ description$/ })).toHaveCount(adding - 1);
    await expect(page.getByText(MISFILED)).toHaveCount(0);

    const url = page.url().replace(/\/edit$/, "");
    await page.goto(url);
    await expect(page.getByText(/Sam .* moved time of .* to another matter: The call was about the acquisition/)).toBeVisible();
    // The draft is deleted, so the rest of the work is free for the next test's readers.
    await page.getByRole("button", { name: "Delete draft" }).click();
    await page.getByRole("dialog", { name: "Delete this draft?" }).getByRole("button", { name: "Delete draft" }).click();
    await expect(page).toHaveURL(/\/invoices$/);
    // The time now waits on the acquisition.
    await page.goto("/invoices/time");
    await expect(page.getByRole("button", { name: new RegExp(MISFILED) })).toContainText("Ridgeway acquisition review");
  });

  test("he writes a line down, marks one no charge, splits one, and asks Dana to approve", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await startDraft(page, REVIEW);
    draftUrl = page.url().replace(/\/edit$/, "");
    await addTime(page, 1, "Prebill spec: research on the limitation clause", "2");
    await addTime(page, 2, "Prebill spec: courtesy call with the client", "1");
    await addTime(page, 3, "Prebill spec: drafted and revised the demand letter", "1.5");
    await expect(page.getByTestId("line-1-amount")).toHaveText("$800.00");

    await lineAction(page, 1, "Write down");
    await page.getByRole("textbox", { name: "Line 1 write-down" }).fill("900");
    await expect(page.getByText("Enter $800.00 or less")).toBeVisible();
    await page.getByRole("textbox", { name: "Line 1 write-down" }).fill("100");
    await page.getByRole("textbox", { name: "Line 1 adjustment reason" }).fill("Overlapped with earlier research");
    await expect(page.getByTestId("line-1-amount")).toHaveText("$700.00");
    await expect(page.getByTestId("line-1-was")).toHaveText("Was $800.00");

    await lineAction(page, 2, "No charge");
    await expect(page.getByTestId("line-2-amount")).toHaveText("$0.00");
    await expect(page.getByTestId("line-2-was")).toHaveText("No charge, worth $400.00");
    await saved(page);
    await expectAccessible(page);
    await shot(page, "prebill-adjustments");

    // A written-down line doesn't split; the third does.
    await page.getByRole("button", { name: "Line 1 actions" }).click();
    await expect(page.getByRole("menuitem", { name: "Split in two…" })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await lineAction(page, 3, "Split in two…");
    const split = page.getByRole("dialog", { name: "Split line 3" });
    await split.getByRole("textbox", { name: "Hours on the first part" }).fill("1.5");
    await expect(split.getByRole("button", { name: "Split line" })).toBeDisabled();
    await split.getByRole("textbox", { name: "Hours on the first part" }).fill("0.5");
    await shot(page, "prebill-split");
    await split.getByRole("button", { name: "Split line" }).click();
    await expect(page.getByRole("textbox", { name: "Line 4 hours" })).toHaveValue("1");
    await expect(page.getByRole("textbox", { name: "Line 3 hours" })).toHaveValue("0.5");
    await expect(page.getByTestId("line-1-was")).toHaveText("Was $800.00");
    await expectHydrated(page.getByRole("button", { name: "Review invoice" }));

    await page.getByRole("button", { name: "Review invoice" }).click();
    const sheet = page.getByRole("dialog", { name: "Review invoice" });
    await expect(sheet.getByText("Needs Dana Okafor's approval")).toBeVisible();
    await expect(sheet.getByRole("button", { name: "Finalize invoice" })).toHaveCount(0);
    await sheet.getByRole("textbox", { name: /Note to the approver/ }).fill("March work on the acquisition, ready for you");
    await expectAccessible(page);
    await shot(page, "prebill-request");
    await sheet.getByRole("button", { name: "Request approval" }).click();
    await expect(page).toHaveURL(draftUrl);
    await expect(page.getByText("Waiting for Dana Okafor's approval")).toBeVisible();
    await expect(page.getByText("Courtesy discount of $100.00 from $800.00")).toBeVisible();
    await expect(page.getByText("No charge (value $400.00)")).toBeVisible();
    await expect(page.getByText("$1,300.00").first()).toBeVisible();
  });
});

test.describe("Dana reviews it", () => {
  test.use({ storageState: AUTH_STATE.dana });

  test("the draft waits on her list; she reads the adjustments and sends it back with a note", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/invoices");
    await expectHydrated(page.getByRole("button", { name: "Create invoice" }));
    await expect(page.getByText("1 draft is waiting for your approval")).toBeVisible();
    await expectAccessible(page);
    await shot(page, "prebill-waiting-list");
    await page.getByRole("link", { name: REVIEW, exact: true }).click();
    await expect(page).toHaveURL(draftUrl);
    await expect(page.getByText(/Sam .* asked for your approval/)).toBeVisible();
    await expect(page.getByText("March work on the acquisition, ready for you")).toBeVisible();
    await expect(page.getByText("Firm note: Overlapped with earlier research")).toBeVisible();
    await expectAccessible(page);
    await shot(page, "prebill-approver");

    const back = page.getByRole("button", { name: "Send back" });
    await expectHydrated(back);
    await back.click();
    const dialog = page.getByRole("dialog", { name: "Send this draft back?" });
    await expect(dialog.getByRole("button", { name: "Send back" })).toBeDisabled();
    await dialog.getByRole("textbox", { name: "What to change" }).fill("Bill the courtesy call; the client asked for it");
    await dialog.getByRole("button", { name: "Send back" }).click();
    await expect(page.getByText(/Dana Okafor sent this draft back/)).toBeVisible();
    await page.goto("/invoices");
    await expect(page.getByText(/waiting for your approval/)).toHaveCount(0);
  });
});

test.describe("Sam corrects it", () => {
  test.use({ storageState: AUTH_STATE.sam });

  test("her note is on the draft; he bills the call in full and asks again", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${draftUrl}/edit`);
    await expectHydrated(page.getByRole("button", { name: "Review invoice" }));
    await expect(page.getByText("Bill the courtesy call; the client asked for it")).toBeVisible();
    await shot(page, "prebill-returned");
    await lineAction(page, 2, "Bill in full");
    await expect(page.getByTestId("line-2-amount")).toHaveText("$400.00");
    await page.getByRole("button", { name: "Review invoice" }).click();
    const sheet = page.getByRole("dialog", { name: "Review invoice" });
    await sheet.getByRole("button", { name: "Request approval" }).click();
    await expect(page).toHaveURL(draftUrl);
    await expect(page.getByText("Waiting for Dana Okafor's approval")).toBeVisible();
  });
});

test.describe("Dana approves", () => {
  test.use({ storageState: AUTH_STATE.dana });

  test("she approves the corrected draft", async ({ page }) => {
    await page.goto(draftUrl);
    const approve = page.getByRole("button", { name: "Approve" });
    await expectHydrated(approve);
    await approve.click();
    await page.getByRole("dialog", { name: "Approve this draft?" }).getByRole("button", { name: "Approve" }).click();
    await expect(page.getByText(/^Approved by Dana Okafor/)).toBeVisible();
    await expectAccessible(page);
    await shot(page, "prebill-approved");
  });
});

test.describe("Sam finalizes", () => {
  test.use({ storageState: AUTH_STATE.sam });

  test("an approved draft finalizes for the person who prepared it, and the history says who did what", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${draftUrl}/edit`);
    const review = page.getByRole("button", { name: "Review invoice" });
    await expectHydrated(review);
    await expect(page.getByText("Any change to this draft means it needs approval again.")).toBeVisible();
    await review.click();
    const sheet = page.getByRole("dialog", { name: "Review invoice" });
    await sheet.getByRole("button", { name: "Finalize invoice" }).click();
    await expect(page).toHaveURL(draftUrl);
    await expect(page.getByRole("link", { name: "Edit invoice" })).toHaveCount(0);
    await expect(page.getByText("$1,700.00").first()).toBeVisible();
    for (const said of [/Sam .* asked for approval/, /Dana Okafor sent the draft back: Bill the courtesy call/, /Dana Okafor approved the draft/, /Sam .* split a time line in two/, /Sam .* finalized it as/]) {
      await expect(page.getByText(said).first()).toBeVisible();
    }
    await expect(page.getByText("Courtesy discount of $100.00 from $800.00")).toBeVisible();
    await expectAccessible(page);
    await shot(page, "prebill-finalized");
    const pdf = await page.request.get(`${draftUrl}/pdf`);
    expect(pdf.status()).toBe(200);
  });
});
