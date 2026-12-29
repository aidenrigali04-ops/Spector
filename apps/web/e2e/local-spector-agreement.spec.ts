import { expect as baseExpect, test, type Locator, type Page } from "@playwright/test";
import { LETTER, LETTER_ID, openAgreement } from "./agreements-support";
import { AUTH_STATE, CONTRACT, expectAccessible, expectHydrated } from "./docs-support";

/*
 * Spector on a draft agreement (AI in Agreements), on local mode's seeded firm with recorded answers. Part 1 rewords
 * what's selected, from the button beside the words and from the toolbar. Part 2 finds or writes a clause, from the
 * toolbar and from the clause library. Part 3 proofreads the draft, in Spector's panel beside it, part 4 finds its
 * loose ends there, and part 5 fills in its blanks. Part 6 makes one from the lawyer's own words. Each is read first,
 * then goes in as the lawyer's own edit and is saved, on its own copy of the seeded letter (parts 5 and 6 on a new one,
 * with its values still empty): other specs count on the letter itself.
 */

const expect = baseExpect.configure({ timeout: 45_000 });
test.setTimeout(240_000);
test.use({ storageState: AUTH_STATE.dana, viewport: { width: 1440, height: 900 } });

const ENDING = "You may end our representation at any time.";
const SHORTER = "Otherwise it ends when the work described above is done.";
const IN_WRITING = "You may end our representation at any time by telling us in writing.";

const text = (page: Page) => page.getByRole("textbox", { name: "Agreement text" });
const toolbar = (page: Page) => page.getByRole("button", { name: "Spector on this draft" });
const own = (page: Page) => page.getByRole("dialog", { name: "Change what's selected" });
const saved = (page: Page) => expect(page.getByText("Saved", { exact: true }).first()).toBeVisible();
const select = (page: Page, words: string) => text(page).getByText(words).click({ clickCount: 3 });
const shot = async (page: Page, name: string) => {
  if (process.env.SPECTOR_E2E_SHOTS) await page.screenshot({ path: `${process.env.SPECTOR_E2E_SHOTS}/agreement-${name}.png` });
};
/** Opens a copy of the seeded letter, with a name of its own. */
const openCopy = async (page: Page, title: string) => {
  await openAgreement(page, LETTER_ID, LETTER);
  const more = page.getByRole("button", { name: "More actions" });
  await expectHydrated(more);
  await more.click();
  await page.getByRole("menuitem", { name: "Duplicate" }).click();
  await expect(page.getByRole("heading", { level: 1, name: `Copy of ${LETTER}` })).toBeVisible();
  const name = page.getByRole("textbox", { name: "Agreement name" });
  await name.fill(title);
  const renamed = page.waitForResponse((r) => r.request().method() === "POST" && r.url().includes("/agreements/"));
  await name.press("Enter");
  await renamed;
  await expect(text(page)).toBeVisible();
};
/** On a phone, all of the card is on the screen, and nothing pushes the page sideways. */
const fitsPhone = async (page: Page, card: Locator) => {
  const box = (await card.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(390);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
};

test("what's selected in a draft is reworded, read first, and saved as the lawyer's own edit", async ({ page }) => {
  await openCopy(page, "Engagement letter · Bellhaven reworded");
  const url = page.url();

  // With nothing selected there's nothing to reword.
  await toolbar(page).click();
  await expect(page.getByRole("menuitem", { name: "In your own words" })).toBeDisabled();
  await page.keyboard.press("Escape");
  // From the button beside the words, in one of the menu's ways.
  await select(page, ENDING);
  await page.getByRole("button", { name: "Spector, on what's selected" }).click();
  await expect(page.getByRole("menuitem", { name: "Plainer" })).toBeVisible();
  await expectAccessible(page);
  await shot(page, "reword-menu");
  await page.getByRole("menuitem", { name: "Shorter" }).click();
  const card = page.getByRole("dialog", { name: "Shorter" });
  await expect(card.locator("ins").first()).toBeVisible();
  await expect(card).toBeFocused();
  await expect(text(page)).not.toContainText(SHORTER);
  await expectAccessible(page);
  await shot(page, "reword-card");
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
  await expect(page.getByRole("menuitem", { name: "In your own words" })).toBeEnabled();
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
  await shot(page, "reword-own-words");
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
  await fitsPhone(page, own(page));
  await expectAccessible(page);
  await shot(page, "reword-phone");
  await page.keyboard.press("Escape");
  await expect(own(page)).toBeHidden();
});

const FEE_DISPUTES = "whose decision binds us both";
const NEW_ONE = "we will talk it through with you first";
const LATE = "unpaid 15 days after it is due carries a late charge of [NEEDED: the late charge's rate]";

test("a clause is the library's own where it has one, and written where it doesn't, with its blanks left to fill", async ({ page }) => {
  await openCopy(page, "Engagement letter · Bellhaven with clauses");
  const url = page.url();
  const card = page.getByRole("dialog", { name: "Write a clause" });
  const request = card.getByRole("textbox", { name: "What to write" });
  const draft = card.locator("[data-written]");

  // Every button of the toolbar is in view beside the tools.
  expect(await page.getByRole("toolbar", { name: "Formatting" }).evaluate((bar) => bar.scrollWidth - bar.clientWidth)).toBeLessThanOrEqual(0);
  // From the toolbar, with the keyboard alone: the library has this one.
  await toolbar(page).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menuitem", { name: "Write a clause…" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(request).toBeFocused();
  await expect(card).toContainText("Your clause library comes first.");
  await expectAccessible(page);
  await shot(page, "write-ask");
  await page.keyboard.type("What happens if we disagree about our fees");
  await page.keyboard.press("Enter");
  await expect(draft).toContainText(FEE_DISPUTES);
  await expect(card).toContainText("Spector's starter clause “Fee disputes go to arbitration”, word for word.");
  await expect(text(page)).not.toContainText(FEE_DISPUTES);
  await expectAccessible(page);
  await shot(page, "write-kept");
  await card.getByRole("button", { name: "Use it" }).click();
  await expect(card).toBeHidden();
  await expect(text(page)).toContainText(FEE_DISPUTES);
  await expect(text(page)).toBeFocused();
  // One undo takes it back.
  await page.keyboard.press("ControlOrMeta+z");
  await expect(text(page)).not.toContainText(FEE_DISPUTES);

  // Not the library's words, but new ones.
  await toolbar(page).click();
  await page.getByRole("menuitem", { name: "Write a clause…" }).click();
  await request.fill("What happens if we disagree about our fees");
  await page.keyboard.press("Enter");
  await card.getByRole("button", { name: "Write a new one" }).click();
  await expect(draft).toContainText(NEW_ONE);
  await expect(card).not.toContainText("word for word");
  await card.getByRole("button", { name: "Use it" }).click();
  await expect(text(page)).toContainText(NEW_ONE);

  // The library is searched for one it doesn't have.
  await page.getByRole("button", { name: "Clause", exact: true }).click();
  await page.getByRole("searchbox", { name: "Search clauses" }).fill("late fee");
  await expect(page.getByText("No clause matches “late fee”.")).toBeVisible();
  await page.getByRole("button", { name: "Write one with Spector" }).click();
  await expect(draft).toContainText("[NEEDED: number of days]");
  await expect(card).toContainText("Left blank for you: number of days, the late charge's rate");
  await expectAccessible(page);
  await shot(page, "write-blanks");
  await card.getByRole("textbox", { name: "What to change" }).fill("Make it after 15 days");
  await page.keyboard.press("Enter");
  await expect(draft).toContainText(LATE);
  await card.getByRole("button", { name: "Use it" }).click();
  await expect(text(page)).toContainText(LATE);
  await saved(page);
  await page.goto(url);
  await expect(text(page)).toContainText(LATE);
  await expect(text(page)).toContainText(NEW_ONE);
  await expect(text(page)).not.toContainText(FEE_DISPUTES);

  // On a phone. A line to sign on is never written.
  await page.setViewportSize({ width: 390, height: 844 });
  await expectHydrated(toolbar(page));
  await toolbar(page).click();
  await page.getByRole("menuitem", { name: "Write a clause…" }).click();
  await expect(request).toBeFocused();
  await fitsPhone(page, card);
  await expectAccessible(page);
  await page.keyboard.type("Add a signature block for Jordan");
  await page.keyboard.press("Enter");
  await expect(card).toContainText("Signatures are placed from the Fields tab.");
  await fitsPhone(page, card);
  await expectAccessible(page);
  await shot(page, "write-phone");
  await page.keyboard.press("Escape");
  await expect(card).toBeHidden();
});

const TYPED = "You agree to recieve our invoices by email. Each invoice are due in 30 days, and the principle contact is Jordan.";

test("a draft is proofread beside its text: the plain slips fixed together, the rest one by one, and saved as the lawyer's edit", async ({ page }) => {
  await openCopy(page, "Engagement letter · Bellhaven proofread");
  const url = page.url();
  const panel = page.getByRole("complementary", { name: /^Spector/ });
  const found = panel.getByRole("region", { name: "Check the text" });

  await select(page, "You agree to give us complete and accurate information");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  await page.keyboard.type(TYPED);
  await toolbar(page).click();
  await page.getByRole("menuitem", { name: "Proofread it" }).click();
  await expect(found).toContainText("3 slips found.");
  await expect(text(page)).toContainText(TYPED);
  await expect(found.getByRole("region", { name: "Look at these first" })).toContainText("This could change what it says.");
  await expectAccessible(page);
  await shot(page, "proofread");
  await found.getByRole("button", { name: "Fix all 2" }).click();
  await expect(text(page)).toContainText("You agree to receive our invoices by email. Each invoice is due in 30 days, and the principle contact is Jordan.");
  await expect(found).toContainText("3 slips found. 2 fixed.");
  await found.getByRole("button", { name: "Show “principle” in the text" }).click();
  await expect.poll(() => page.evaluate(() => getSelection()?.toString())).toBe("principle");
  await found.getByRole("button", { name: "Fix “principle”" }).click();
  await expect(text(page)).toContainText("the principal contact is Jordan.");
  await saved(page);
  await page.goto(url);
  await expect(text(page)).toContainText("You agree to receive our invoices by email. Each invoice is due in 30 days, and the principal contact is Jordan.");

  // On a phone the panel covers the page. Asked for in words, it's the same check, and nothing is left to fix.
  await page.setViewportSize({ width: 390, height: 844 });
  const sheet = page.getByRole("dialog", { name: /^Spector/ });
  if (!(await sheet.isVisible())) {
    const ai = page.getByRole("button", { name: "AI: ask Spector about this agreement" });
    await expectHydrated(ai);
    await ai.click();
  }
  await sheet.getByRole("textbox", { name: "Ask Spector about this agreement" }).fill("Fix the typos");
  await page.keyboard.press("Enter");
  await expect(sheet.getByRole("region", { name: "Check the text" })).toContainText("Spector found nothing to fix.");
  await fitsPhone(page, sheet);
  await expectAccessible(page);
  await shot(page, "proofread-phone");
});

const LOOSE = "As Section 9 says, each invoice is paid within 45 days, and the Deliverables stay with the Firm until then.";
const RESPONSIBILITIES = "Your responsibilities";
const COMPLETE = "You agree to give us complete and accurate information";

test("a draft's loose ends are found beside its text, each with a change to make or undo, and saved as the lawyer's edit", async ({ page }) => {
  await openCopy(page, "Engagement letter · Bellhaven improved");
  const url = page.url();
  const found = page.getByRole("complementary", { name: /^Spector/ }).getByRole("region", { name: "Improve it" });
  const heading = text(page).getByRole("heading", { name: RESPONSIBILITIES });

  // What its template says of the client is gone, and what's typed there has a loose end of each other kind.
  await select(page, COMPLETE);
  await page.keyboard.type(LOOSE);
  await heading.click({ clickCount: 3 });
  await page.keyboard.press("Backspace");
  await expect(heading).toHaveCount(0);
  await toolbar(page).click();
  await page.getByRole("menuitem", { name: "Improve it" }).click();
  await expect(found).toContainText("4 things to look at.");
  await expect(found).toContainText("It isn't a legal review");
  await expect(text(page)).toContainText(LOOSE);
  await expectAccessible(page);
  await shot(page, "improve");

  // Which of the two is right is the lawyer's to say, and the row that changed it undoes it.
  await found.getByRole("button", { name: "Use “within 30 days”" }).click();
  await expect(text(page)).toContainText("each invoice is paid within 30 days, and the Deliverables");
  await expect(found).toContainText("4 things to look at. 1 done.");
  await found.getByRole("button", { name: /^Undo/ }).click();
  await expect(text(page)).toContainText(LOOSE);
  await found.getByRole("button", { name: "Use “within 30 days”" }).click();
  await found.getByRole("button", { name: /^Show it in the text: .*Section 9/ }).click();
  await expect.poll(() => page.evaluate(() => getSelection()?.toString())).toContain("Section 9");
  // The template's own section, read first, goes in where the template has it.
  await found.getByText("Read it", { exact: true }).click();
  await expect(found).toContainText(COMPLETE);
  await found.getByRole("button", { name: `Add it: “${RESPONSIBILITIES}”` }).click();
  await expect(heading).toBeVisible();
  await expect(found).toContainText("4 things to look at. 2 done.");
  await expectAccessible(page);
  await shot(page, "improve-changed");
  await saved(page);
  await page.goto(url);
  await expect(heading).toBeVisible();
  await expect(text(page)).toContainText(COMPLETE);
  await expect(text(page)).toContainText("each invoice is paid within 30 days, and the Deliverables");

  // On a phone, asked for in words: what was put right isn't found again.
  await page.setViewportSize({ width: 390, height: 844 });
  const sheet = page.getByRole("dialog", { name: /^Spector/ });
  if (!(await sheet.isVisible())) {
    const ai = page.getByRole("button", { name: "AI: ask Spector about this agreement" });
    await expectHydrated(ai);
    await ai.click();
  }
  await sheet.getByRole("textbox", { name: "Ask Spector about this agreement" }).fill("Find the loose ends");
  await page.keyboard.press("Enter");
  const again = sheet.getByRole("region", { name: "Improve it" });
  await expect(again).toContainText("2 things to look at.");
  await fitsPhone(page, sheet);
  await expectAccessible(page);
  await shot(page, "improve-phone");
  // A definition is written like any other clause, after the words that need it.
  await again.getByRole("button", { name: "Write a definition of “Deliverables”" }).click();
  await expect(sheet).toBeHidden();
  await expect(page.getByRole("dialog", { name: "Write a clause" })).toBeVisible();
  await page.keyboard.press("Escape");
});

const BELLHAVEN_ID = "5eed0000-0000-4000-8000-0000000c11e1";
const SCOPE = "the breach-of-contract claim against Northwind Freight, through trial if needed";

test("a new draft's blanks are filled from the client's records, each to fill, undo or leave, and never a place to sign", async ({ page }) => {
  await page.goto(`/clients/${BELLHAVEN_ID}`);
  const start = page.getByRole("button", { name: "New agreement" }).filter({ visible: true });
  await expectHydrated(start);
  await start.click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: /^Engagement letter/ }).first().click();
  await dialog.getByRole("radio", { name: new RegExp(CONTRACT.name) }).check();
  await dialog.getByRole("textbox", { name: "Name" }).fill("Engagement letter · Bellhaven filled in");
  await dialog.getByRole("button", { name: /^Create/ }).click();
  await expect(page).toHaveURL(/\/agreements\/[0-9a-f-]{36}/);
  const url = page.url();

  // Beside its empty variables, two blanks are typed in the text: one the records answer, and one they don't.
  await select(page, COMPLETE);
  await page.keyboard.type("Each invoice is paid within ____ days.");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Work starts on [NEEDED: the start date].");
  await toolbar(page).click();
  await page.getByRole("menuitem", { name: "Fill in the blanks" }).click();
  const found = page.getByRole("complementary", { name: /^Spector/ }).getByRole("region", { name: "Fill in the blanks" });
  await expect(found).toContainText("6 blanks found, and the records have something for 5.");
  await expect(found).toContainText("6 fields are left for whoever signs.");
  await expect(found.getByRole("region", { name: "No clear answer on file" })).toContainText("the start date");
  await expect(found.getByRole("link", { name: /Bellhaven contract dispute/ }).first()).toHaveAttribute("href", /^\/agreements\//);
  // Nothing goes in until it's pressed.
  await expect(text(page)).toContainText("Our work covers Engagement.Scope.");
  await expectAccessible(page);
  await shot(page, "fill");

  await found.getByRole("button", { name: "Fill all 4" }).click();
  for (const filled of ["410 Harbor Road, Portland, ME 04101", `Our work covers ${SCOPE}.`, "a retainer of $5,000,", "is paid within 30 days."]) await expect(text(page)).toContainText(filled);
  await expect(found).toContainText("4 filled.");
  // Whose rate is meant is the lawyer's to say.
  await expect(found.getByRole("region", { name: "Look at these first" })).toContainText("Sam Reyes’s rate");
  await found.getByRole("button", { name: "Fill: Hourly rate" }).click();
  await expect(text(page)).toContainText("currently $475 per hour for");
  await expect(found).toContainText("5 filled.");
  await found.getByRole("button", { name: "Undo: Retainer" }).click();
  await expect(text(page)).toContainText("a retainer of Fee.Retainer,");
  await expect(found).toContainText("4 filled.");
  await expect(found.getByRole("button", { name: "Fill: Retainer" })).toBeFocused();
  await expectAccessible(page);
  await shot(page, "filled");
  await saved(page);
  await page.goto(url);
  for (const kept of [`Our work covers ${SCOPE}.`, "is paid within 30 days.", "a retainer of Fee.Retainer,", "Work starts on [NEEDED: the start date]."]) await expect(text(page)).toContainText(kept);

  // On a phone, asked for in words: only what's still blank is looked for.
  await page.setViewportSize({ width: 390, height: 844 });
  const sheet = page.getByRole("dialog", { name: /^Spector/ });
  if (!(await sheet.isVisible())) {
    const ai = page.getByRole("button", { name: "AI: ask Spector about this agreement" });
    await expectHydrated(ai);
    await ai.click();
  }
  await sheet.getByRole("textbox", { name: "Ask Spector about this agreement" }).fill("Fill in what's missing");
  await page.keyboard.press("Enter");
  const again = sheet.getByRole("region", { name: "Fill in the blanks" });
  await expect(again).toContainText("2 blanks found, and the records have something for 1.");
  await fitsPhone(page, sheet);
  await expectAccessible(page);
  await shot(page, "fill-phone");
});

const NEEDED = "An engagement letter at $350 an hour with a $5,000 retainer. Invoices are due in 15 days, keep their file for ten years, and they can end it at any time. Jordan Pike signs for them.";

test("a new agreement is made from the lawyer's words: the template named first and used word for word, and what it lacks put in one by one", async ({ page }) => {
  await page.goto(`/clients/${BELLHAVEN_ID}`);
  const start = page.getByRole("button", { name: "New agreement" }).filter({ visible: true });
  await expectHydrated(start);
  await start.click();
  const dialog = page.getByRole("dialog", { name: "New agreement" });
  await dialog.getByRole("button", { name: /^Describe it/ }).click();
  const words = dialog.getByRole("textbox", { name: "What do you need?" });
  await expect(words).toBeFocused();
  await dialog.getByRole("radio", { name: new RegExp(CONTRACT.name) }).check();
  await expectAccessible(page);
  await shot(page, "describe");
  await words.fill(NEEDED);
  await dialog.getByRole("button", { name: "Find a template" }).click();

  // The template is named, with a way to use another or none, before anything is made.
  const template = dialog.getByRole("region", { name: "Template" });
  await expect(template).toContainText("Engagement letter");
  await expect(template).toContainText("The closest of your templates. It goes in word for word.");
  const asked = dialog.getByRole("region", { name: "What you asked for" }).getByRole("listitem");
  await expect(asked).toHaveCount(3);
  await expect(asked.nth(0)).toContainText("“Invoices are due in 15 days”");
  await expect(asked.nth(0)).toContainText("The template says otherwise under “Fees and billing”. To change.");
  await expect(asked.nth(1)).toContainText("Not in the template. To add.");
  await expect(asked.nth(2)).toContainText("The template says it under “Ending the engagement”.");
  await expect(dialog.getByRole("textbox", { name: "Hourly rate" })).toHaveValue("$350");
  await expect(dialog).toContainText("“Jordan Pike signs for them”: that's yours to set. Pick who signs for the client here");
  await expectAccessible(page);
  await shot(page, "plan");
  await template.getByRole("button", { name: "None of these" }).click();
  await expect(template).toContainText("None of your templates is used.");
  await expect(asked.nth(0)).toContainText("Spector suggests it. To add.");
  await template.getByRole("button", { name: "Use a template" }).click();
  await page.getByRole("menuitem", { name: "Engagement letter", exact: true }).first().click();
  await expect(template).toContainText("The one you picked. It goes in word for word.");
  await expect(asked).toHaveCount(3);
  await dialog.getByRole("textbox", { name: "Name" }).fill("Engagement letter · Bellhaven described");
  await dialog.getByRole("button", { name: "Create agreement" }).click();
  await expect(page).toHaveURL(/\/agreements\/[0-9a-f-]{36}/);
  const url = page.url();

  // The template's own words, with what was typed in its blanks, and nothing else yet.
  await expect(text(page)).toContainText("currently $350 per hour for");
  await expect(text(page)).toContainText("a retainer of $5,000,");
  await expect(text(page)).toContainText("each is due within 30 days.");
  const list = page.getByRole("complementary", { name: /^Spector/ }).getByRole("region", { name: "What you asked for" });
  await expect(list).toContainText("2 to add or change");
  await expect(list).toContainText("“Jordan Pike signs for them”: set who signs in Recipients, and where in Fields.");
  await expectAccessible(page);
  await shot(page, "plan-list");

  // What the template says otherwise is changed in its own words, read first.
  await list.getByRole("button", { name: "Change it: Invoices" }).click();
  const change = page.getByRole("dialog", { name: "Change the agreement" });
  await expect(change.locator("ins")).toContainText(["15"]);
  await expect(text(page)).toContainText("each is due within 30 days.");
  await shot(page, "plan-change");
  await change.getByRole("button", { name: "Use it" }).click();
  await expect(text(page)).toContainText("each is due within 15 days.");
  await expect(list.getByRole("listitem").nth(0)).toContainText("Changed");

  // What it lacks is the clause library's, where that has it.
  await list.getByRole("button", { name: "Write it: Keeping the file" }).click();
  const card = page.getByRole("dialog", { name: "Write a clause" });
  await expect(card.locator("[data-written]")).toContainText("keep our file for ten years");
  await expect(text(page)).not.toContainText("keep our file for ten years");
  await expectAccessible(page);
  await shot(page, "plan-write");
  await card.getByRole("button", { name: "Use it" }).click();
  await expect(text(page)).toContainText("keep our file for ten years");
  await expect(list.getByRole("listitem").nth(1)).toContainText("Added, in Spector's words");
  await expect(list).toContainText("Nothing left to add");
  await saved(page);

  // It's all there after a reload, the list too, on a phone.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(url);
  await expect(text(page)).toContainText("each is due within 15 days.");
  await expect(text(page)).toContainText("keep our file for ten years");
  const sheet = page.getByRole("dialog", { name: /^Spector/ });
  if (!(await sheet.isVisible())) {
    const ai = page.getByRole("button", { name: "AI: ask Spector about this agreement" });
    await expectHydrated(ai);
    await ai.click();
  }
  const again = sheet.getByRole("region", { name: "What you asked for" });
  await expect(again.getByRole("listitem").nth(1)).toContainText("Added");
  await fitsPhone(page, sheet);
  await expectAccessible(page);
  await shot(page, "plan-phone");
  await again.getByRole("button", { name: "Put this list away" }).click();
  await expect(again).toBeHidden();
});
