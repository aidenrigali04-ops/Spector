import { expect as baseExpect, test, type Page } from "@playwright/test";
import { LETTER, LETTER_ID, openAgreement } from "./agreements-support";
import { AUTH_STATE, expectAccessible, expectHydrated } from "./docs-support";

/*
 * Spector rewording what's selected in a draft agreement (AI in Agreements, part 1), on local mode's seeded firm with
 * recorded answers: from the button beside the words and from the toolbar, read first, put in as the lawyer's own edit
 * and saved. On a copy of the seeded letter: other specs count on the letter itself.
 */

const expect = baseExpect.configure({ timeout: 45_000 });
test.setTimeout(240_000);
test.use({ storageState: AUTH_STATE.dana, viewport: { width: 1440, height: 900 } });

const TITLE = "Engagement letter · Bellhaven reworded";
const ENDING = "You may end our representation at any time.";
const SHORTER = "Otherwise it ends when the work described above is done.";
const IN_WRITING = "You may end our representation at any time by telling us in writing.";

const text = (page: Page) => page.getByRole("textbox", { name: "Agreement text" });
const toolbar = (page: Page) => page.getByRole("button", { name: "Reword what's selected" });
const own = (page: Page) => page.getByRole("dialog", { name: "Change what's selected" });
const saved = (page: Page) => expect(page.getByText("Saved", { exact: true }).first()).toBeVisible();
const select = async (page: Page, words: string) => {
  await text(page).getByText(words).click({ clickCount: 3 });
  await expect(toolbar(page)).toBeEnabled();
};
const shot = async (page: Page, name: string) => {
  if (process.env.SPECTOR_E2E_SHOTS) await page.screenshot({ path: `${process.env.SPECTOR_E2E_SHOTS}/agreement-reword-${name}.png` });
};

test("what's selected in a draft is reworded, read first, and saved as the lawyer's own edit", async ({ page }) => {
  await openAgreement(page, LETTER_ID, LETTER);
  const more = page.getByRole("button", { name: "More actions" });
  await expectHydrated(more);
  await more.click();
  await page.getByRole("menuitem", { name: "Duplicate" }).click();
  await expect(page.getByRole("heading", { level: 1, name: `Copy of ${LETTER}` })).toBeVisible();
  const name = page.getByRole("textbox", { name: "Agreement name" });
  await name.fill(TITLE);
  const renamed = page.waitForResponse((r) => r.request().method() === "POST" && r.url().includes("/agreements/"));
  await name.press("Enter");
  await renamed;
  const url = page.url();

  // From the button beside the words, in one of the menu's ways.
  await expect(text(page)).toBeVisible();
  await expect(toolbar(page)).toBeDisabled();
  await select(page, ENDING);
  await page.getByRole("button", { name: "Spector, on what's selected" }).click();
  await expect(page.getByRole("menuitem", { name: "Plainer" })).toBeVisible();
  await expectAccessible(page);
  await shot(page, "menu");
  await page.getByRole("menuitem", { name: "Shorter" }).click();
  const card = page.getByRole("dialog", { name: "Shorter" });
  await expect(card.locator("ins").first()).toBeVisible();
  await expect(card).toBeFocused();
  await expect(text(page)).not.toContainText(SHORTER);
  await expectAccessible(page);
  await shot(page, "card");
  await card.getByRole("button", { name: "Use it" }).click();
  await expect(card).toBeHidden();
  await expect(text(page)).toContainText(SHORTER);
  await expect(text(page)).toBeFocused();
  // One undo takes it back.
  await page.keyboard.press("ControlOrMeta+z");
  await expect(text(page)).not.toContainText(SHORTER);

  // From the toolbar, in their own words, with the keyboard alone.
  await select(page, ENDING);
  await toolbar(page).focus();
  await page.keyboard.press("Enter");
  await page.getByRole("menuitem", { name: "In your own words" }).press("Enter");
  await expect(own(page).getByRole("textbox", { name: "What to change" })).toBeFocused();
  await expect(own(page)).toContainText("never the firm's notes");
  await expectAccessible(page);
  await page.keyboard.type("Sign it for Jordan");
  await page.keyboard.press("Enter");
  await expect(own(page)).toContainText("Only the people who sign this agreement can sign it.");
  await own(page).getByRole("textbox", { name: "What to change" }).fill("Say it has to be in writing");
  await page.keyboard.press("Enter");
  await expect(own(page).locator("ins")).toContainText(["by telling us in writing"]);
  await expectAccessible(page);
  await shot(page, "own-words");
  await own(page).getByRole("button", { name: "Use it" }).click();
  await expect(text(page)).toContainText(IN_WRITING);
  await saved(page);

  await page.goto(url);
  await expect(text(page)).toContainText(IN_WRITING);
  await expect(text(page)).not.toContainText(SHORTER);

  // On a phone it's in the toolbar, and the card fits.
  await page.setViewportSize({ width: 390, height: 844 });
  await select(page, "You agree to give us complete and accurate information");
  await toolbar(page).click();
  await page.getByRole("menuitem", { name: "In your own words" }).click();
  await expect(own(page).getByRole("textbox", { name: "What to change" })).toBeFocused();
  const box = (await own(page).boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(390);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await expectAccessible(page);
  await shot(page, "phone");
  await page.keyboard.press("Escape");
  await expect(own(page)).toBeHidden();
});
