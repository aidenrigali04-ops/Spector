import { expect as baseExpect, test, type Page } from "@playwright/test";
import { asTheClient, CLIENT_SIGNER, copyLinkFromOutbox, LETTER, LETTER_ID, openAgreement, signOnPage } from "./agreements-support";
import { AUTH_STATE, expectAccessible, expectHydrated } from "./docs-support";

/*
 * A fee table in an agreement, from the draft to the signed copy, on local mode's seeded firm: Dana puts one in a copy
 * of the Bellhaven letter, is stopped by the price left out, fills it in and sends it. The client reads the same
 * table on the signing page, on a phone too, and once both have signed it's in the signed copy.
 *
 * Its name puts it after local-agreements-onboarding: a run's specs share one database and go in name order, and an
 * engagement signed here is one more on the lease's matter, where that spec looks for its own alone.
 */

/** Most steps here are a server action on PGlite under next dev: they get longer. */
const expect = baseExpect.configure({ timeout: 45_000 });
const SHOTS = process.env.SPECTOR_E2E_SHOTS;
const shot = async (page: Page, name: string) => void (SHOTS && (await page.screenshot({ path: `${SHOTS}/fees-${name}.png` })));

test.use({ storageState: AUTH_STATE.dana, permissions: ["clipboard-read", "clipboard-write"] });

const NOTE = "Work by the hour is billed as it's done and isn't in this total.";

test("a fee table goes from the draft to the signed copy, and can't be sent with a price left out", async ({ page, browser }) => {
  // One agreement all the way through, both signatures included.
  test.setTimeout(240_000);
  await openAgreement(page, LETTER_ID, LETTER);
  const more = page.getByRole("button", { name: "More actions" });
  await expectHydrated(more);
  await more.click();
  await page.getByRole("menuitem", { name: "Duplicate" }).click();
  const title = `Copy of ${LETTER}`;
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
  const id = new URL(page.url()).pathname.split("/").at(-1)!;

  // Into the text, by the keyboard: two services, one with no price yet.
  const text = page.getByRole("textbox", { name: "Agreement text" });
  await text.getByText("Bellhaven", { exact: false }).first().click();
  await page.getByRole("button", { name: "Fee table" }).click();
  const dialog = page.getByRole("dialog", { name: "Fee table" });
  await dialog.getByRole("textbox", { name: "Service" }).fill("Renewal of [Matter.Name]");
  await dialog.getByRole("textbox", { name: "What's included" }).fill("Two rounds of changes");
  await dialog.getByRole("button", { name: "Add a service" }).click();
  const second = dialog.getByRole("listitem").nth(1);
  await second.getByRole("textbox", { name: "Service" }).fill("Court time");
  await second.getByRole("combobox", { name: "How it's charged" }).click();
  await page.getByRole("option", { name: "By the hour" }).click();
  await second.getByRole("textbox", { name: "Rate an hour" }).fill("450");
  await expectAccessible(page);
  await shot(page, "dialog");
  await dialog.getByRole("button", { name: "Add to the agreement" }).click();
  await expect(dialog).toBeHidden();

  const table = page.getByRole("table", { name: "Fees" });
  await expect(table).toBeVisible();
  await expect(table).not.toContainText("Matter.Name");
  await expectAccessible(page);
  await shot(page, "draft");

  // Sending says what's missing, and its row is a click away.
  await page.getByRole("button", { name: "Send", exact: true }).click();
  const send = page.getByRole("dialog", { name: "Send for signature" });
  await expect(send.getByText(/has no price in the fee table\.$/)).toBeVisible();
  await expect(send.getByRole("button", { name: /^Send/ })).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(send).toBeHidden();
  // What's left takes them to the table, from the preview too, with the keyboard on its button.
  await page.getByRole("radio", { name: "Preview" }).click();
  await page.getByRole("button", { name: "AI: ask Spector about this agreement" }).click();
  await page.getByRole("button", { name: "Show the table" }).click();
  await expect(page.getByRole("button", { name: "Edit fees" })).toBeFocused();
  await page.keyboard.press("Enter");
  await dialog.getByRole("textbox", { name: "Price", exact: true }).fill("$2,500");
  await expect(dialog.getByText("$2,500.00")).toBeVisible();
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(table).toContainText("$2,500.00");
  await expect(table).toContainText(NOTE);

  // Spector's panel, still open, has a Send of its own.
  await page.getByRole("button", { name: "Send", exact: true }).first().click();
  const signFirst = send.getByRole("switch", { name: "Sign it yourself first" });
  await signFirst.click();
  await expect(signFirst).not.toBeChecked();
  await send.getByRole("button", { name: "Send", exact: true }).click();
  await expect(send).toBeHidden();
  await page.getByRole("dialog", { name: "Pass the links on" }).getByRole("button", { name: "Done" }).click();

  // What was sent is what reads on the page now, with nothing left to edit.
  await expect(table).toContainText("$2,500.00");
  await expect(page.getByRole("button", { name: "Edit fees" })).toHaveCount(0);

  const link = await copyLinkFromOutbox(page, title, CLIENT_SIGNER);
  const phone = await browser.newContext({ storageState: { cookies: [], origins: [] }, viewport: { width: 390, height: 844 } });
  try {
    const small = await phone.newPage();
    await small.goto(link);
    const theirs = small.getByRole("table", { name: "Fees" });
    await theirs.scrollIntoViewIfNeeded();
    await expect(theirs).toContainText("Two rounds of changes");
    await expect(theirs).toContainText("$450.00 an hour");
    // Nothing runs off the side of a phone.
    expect(await small.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    const box = (await theirs.boundingBox())!;
    expect(box.x + box.width).toBeLessThanOrEqual(390);
    await expectAccessible(small);
    await shot(small, "phone");
  } finally {
    await phone.close();
  }
  await asTheClient(browser, link);
  await openAgreement(page, id, title);
  await page.getByRole("link", { name: /^Sign( now)?$/ }).first().click();
  await signOnPage(page, "Dana Okafor", true);

  await page.goto(`/agreements/${id}/certificate`);
  await expect(page.getByRole("heading", { level: 2, name: "Certificate of completion" })).toBeVisible();
  await expect(table).toContainText("$2,500.00");
  await expect(table).toContainText(NOTE);
  await expectAccessible(page);
  await shot(page, "signed-copy");
});
