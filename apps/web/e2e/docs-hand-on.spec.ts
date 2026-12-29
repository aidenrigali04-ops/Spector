import { expect, test, type Locator, type Page } from "@playwright/test";
import { AUTH_STATE, CONTRACT, createTestDocument, deleteDocumentsTitledLike, documentContent, expectAccessible, expectHydrated, shot, type TestDocContent } from "./docs-support";

/*
 * Work handed on from a document (Slice 8, Task 44), from Spector's panel: tasks, a date for the calendar, time, a
 * message and an agreement, each on a card that can be changed and does nothing until it's confirmed. What's found is a
 * recording's (packages/evals/fixtures/features/docs-hand-on.json); what a card makes is real, and is undone here, since
 * the specs share one firm.
 */

const PREFIX = "Hand on spec:";
const p = (text: string): TestDocContent => ({ type: "paragraph", content: [{ type: "text", text }] });
const TERMS: TestDocContent = {
  type: "doc",
  content: [
    p("Bellhaven shall send Coastline the signed delivery receipts no later than March 5, 2031."),
    p("Coastline shall pay Bellhaven $18,500 at the closing."),
    p("Bellhaven shall dismiss the action within ten days after the payment."),
    p("The closing takes place on February 12, 2031 at 10:00 a.m."),
  ],
};
const body = (page: Page) => page.getByRole("textbox", { name: "Document text" });
const panel = (page: Page) => page.getByRole("complementary", { name: /^Spector/ });
const box = (page: Page) => page.getByRole("textbox", { name: "Ask Spector about this document" });
const cards = (page: Page) => panel(page).getByTestId("change-proposals").last().getByRole("listitem");
const confirm = (card: Locator) => card.getByRole("button", { name: /^Confirm/ });

test.afterAll(() => deleteDocumentsTitledLike(PREFIX));

async function openTerms(page: Page, title: string) {
  const id = await createTestDocument({ title: `${PREFIX} ${title}`, matterNumber: CONTRACT.number, content: TERMS });
  await page.goto(`/docs/${id}`);
  await expect(body(page)).toBeVisible();
  return id;
}
async function ask(page: Page, words: string) {
  await box(page).fill(words);
  await box(page).press("Enter");
}
/** Opens what a card made, in the tab its link opens. */
async function opened(page: Page, card: Locator, name: string) {
  const [tab] = await Promise.all([page.waitForEvent("popup"), card.getByRole("link", { name: new RegExp(`^${name}`) }).click()]);
  return tab;
}

test.describe("handing work on", () => {
  test.use({ storageState: AUTH_STATE.dana, viewport: { width: 1440, height: 900 } });

  test("makes the tasks a document leaves to the firm, one by one, as they're changed on their cards", async ({ page }) => {
    const id = await openTerms(page, "tasks");
    const before = JSON.stringify(await documentContent(id));
    await body(page).click();
    await page.keyboard.press("ControlOrMeta+j");
    await panel(page).getByRole("button", { name: "Make tasks from what this leaves us to do" }).click();
    await expect(cards(page)).toHaveCount(2);
    const [receipts, dismissal] = [cards(page).nth(0), cards(page).nth(1)];
    await expect(receipts.getByLabel(/^Due/)).toHaveValue("2031-03-05");
    await expect(receipts.getByLabel(/^For/)).toContainText("Dana Okafor (you)");
    // A day the document leaves to be counted is left open, and its card says why.
    await expect(dismissal.getByLabel(/^Due/)).toHaveValue("");
    await expect(dismissal).toContainText("isn't a day Spector can work out");
    await expectAccessible(page);
    await shot(page, "docs-hand-on");

    await receipts.getByRole("textbox", { name: "Task", exact: true }).fill("Send the hand-on receipts");
    await receipts.getByLabel(/^For/).selectOption({ label: "Sam Reyes" });
    await confirm(receipts).click();
    await expect(receipts).toContainText("Task made.");
    await expect(receipts).toContainText("Sam Reyes");
    await expect(confirm(dismissal)).toBeVisible();
    await expectAccessible(page);
    await shot(page, "docs-hand-on-made");
    const matter = await opened(page, receipts, "Open the tasks");
    await expect(matter.getByText("Send the hand-on receipts").first()).toBeVisible();
    await matter.close();

    await receipts.getByRole("button", { name: /^Undo/ }).click();
    await expect(receipts).toContainText("Task deleted.");
    await dismissal.getByRole("button", { name: /^Dismiss/ }).click();
    await expect(cards(page)).toHaveCount(1);
    // The document itself is as it was.
    expect(JSON.stringify(await documentContent(id))).toBe(before);
  });

  test("puts a date on the calendar at its time, and the card's link leads back to the place in the text", async ({ page }) => {
    await openTerms(page, "closing");
    await body(page).click();
    await page.keyboard.press("ControlOrMeta+j");
    await ask(page, "Add the closing to the calendar");
    const card = cards(page).first();
    await expect(card.getByLabel("Day")).toHaveValue("2031-02-12");
    await expect(card.getByLabel("Starts")).toHaveValue("10:00");
    await expect(card.getByLabel("Ends")).toHaveValue("11:00");
    await card.getByRole("button", { name: /^Go to / }).click();
    await expect(body(page).getByText("The closing takes place")).toBeInViewport();
    await card.getByRole("textbox", { name: "Title", exact: true }).fill("Hand-on closing");
    await confirm(card).click();
    await expect(card).toContainText("On the calendar.");
    const event = await opened(page, card, "Open the event");
    await expect(event.getByRole("textbox", { name: "Title" })).toHaveValue("Hand-on closing");
    await event.close();
    await card.getByRole("button", { name: /^Undo/ }).click();
    await expect(card).toContainText("Taken off the calendar.");
  });

  test("logs time, saves a message as a draft and starts an agreement, and takes each back", async ({ page }) => {
    await openTerms(page, "the rest");
    await body(page).click();
    await page.keyboard.press("ControlOrMeta+j");
    await ask(page, "Log 1.2 hours for drafting this");
    let card = cards(page).first();
    await expect(card.getByLabel("Hours")).toHaveValue("1.2");
    await card.getByLabel("Hours").fill("soon");
    await expect(confirm(card)).toBeDisabled();
    await card.getByLabel("Hours").fill("1h30m");
    await confirm(card).click();
    await expect(card).toContainText("Time logged.");
    await expect(card).toContainText("1.5 h");
    await card.getByRole("button", { name: /^Undo/ }).click();
    await expect(card).toContainText("Time entry deleted.");

    await ask(page, "Tell the team this is ready to review");
    card = cards(page).first();
    await expect(card).toContainText("Nothing is posted until you send it.");
    await expect(card.getByLabel(/^To the .* channel/)).toHaveValue(/ready to review[\s\S]*\/docs\//);
    await confirm(card).click();
    await expect(card).toContainText("Saved as your draft.");
    await card.getByRole("button", { name: /^Undo/ }).click();
    await expect(card).toContainText("Draft removed.");

    await ask(page, "Start an engagement letter for this client");
    card = cards(page).first();
    await expect(card).toContainText("From the template “Engagement letter”.");
    await confirm(card).click();
    await expect(card).toContainText("Agreement started, as a draft.");
    const agreement = await opened(page, card, "Open the agreement");
    await expect(agreement).toHaveURL(/\/agreements\/[0-9a-f-]{36}/);
    await agreement.close();
    await card.getByRole("button", { name: /^Undo/ }).click();
    await expect(card).toContainText("Draft deleted.");
  });
});

test.describe("on a phone", () => {
  test.use({ storageState: AUTH_STATE.dana, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test("a card fits the panel, with all it asks for", async ({ page }) => {
    await openTerms(page, "phone");
    const more = page.getByRole("button", { name: "More" });
    await expectHydrated(more);
    await more.tap();
    await page.getByRole("menuitem", { name: "Ask Spector" }).tap();
    const over = page.getByRole("dialog", { name: /^Spector/ });
    await ask(page, "Add the closing to the calendar");
    const card = over.getByTestId("change-proposals").getByRole("listitem");
    await expect(card.getByLabel("Day")).toHaveValue("2031-02-12");
    await confirm(card).scrollIntoViewIfNeeded();
    await expect(confirm(card)).toBeInViewport();
    const wide = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
    expect(wide).toBe(true);
    await expectAccessible(page);
    await shot(page, "docs-hand-on-phone");
  });
});
