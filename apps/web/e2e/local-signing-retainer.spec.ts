import { expect as baseExpect, test, type Page } from "@playwright/test";
import { asTheClient, CLIENT_SIGNER, copyLinkFromOutbox, LETTER, LETTER_ID, openAgreement, signOnPage } from "./agreements-support";
import { AUTH_STATE, expectAccessible, expectHydrated } from "./docs-support";

/*
 * A retainer asked for in the agreement, on local mode's seeded firm: Dana turns it on as they send a copy of the
 * Bellhaven letter, the client reads it before signing, and once both have signed the client pays it from the page they
 * signed on, on a phone. The agreement's page says where it stands throughout.
 *
 * Its name puts it after local-agreements-onboarding and local-run-retainers: a run's specs share one database and go in
 * name order, and this one leaves a signed engagement on the lease's matter, a retainer request and money in trust.
 */

/** Most steps here are a server action on PGlite under next dev: they get longer. */
const expect = baseExpect.configure({ timeout: 45_000 });
const SHOTS = process.env.SPECTOR_E2E_SHOTS;
const shot = async (page: Page, name: string) => void (SHOTS && (await page.screenshot({ path: `${SHOTS}/retainer-${name}.png` })));
const fitsAcross = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

test.use({ storageState: AUTH_STATE.dana, permissions: ["clipboard-read", "clipboard-write"] });

test("a retainer goes out with the agreement and is paid from the signed page", async ({ page, browser }) => {
  // One agreement all the way through, both signatures and the payment included.
  test.setTimeout(240_000);
  await openAgreement(page, LETTER_ID, LETTER);
  const more = page.getByRole("button", { name: "More actions" });
  await expectHydrated(more);
  await more.click();
  await page.getByRole("menuitem", { name: "Duplicate" }).click();
  const title = `Copy of ${LETTER}`;
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
  const id = new URL(page.url()).pathname.split("/").at(-1)!;

  await page.getByRole("button", { name: "Send", exact: true }).click();
  const send = page.getByRole("dialog", { name: "Send for signature" });
  const signFirst = send.getByRole("switch", { name: "Sign it yourself first" });
  await signFirst.click();
  await expect(signFirst).not.toBeChecked();
  const ask = send.getByRole("switch", { name: "Ask for a retainer once it's signed" });
  await expect(ask).not.toBeChecked();
  await ask.click();
  const amount = send.getByRole("textbox", { name: "Amount" });
  await amount.fill("");
  await send.getByRole("button", { name: "Send", exact: true }).click();
  await expect(send.getByText("Say how much.")).toBeVisible();
  await expect(amount).toBeFocused();
  await amount.fill("4,250");
  await send.getByRole("combobox", { name: "Due" }).click();
  await page.getByRole("option", { name: "7 days after signing" }).click();
  await expectAccessible(page);
  await amount.scrollIntoViewIfNeeded();
  await shot(page, "1-send");
  await send.getByRole("button", { name: "Send", exact: true }).click();
  await expect(send).toBeHidden();
  await page.getByRole("dialog", { name: "Pass the links on" }).getByRole("button", { name: "Done" }).click();

  const asked = page.getByRole("region", { name: "Retainer" });
  await expect(asked).toContainText("The client is asked for a $4,250.00 retainer once everyone has signed");
  await expectAccessible(page);
  await shot(page, "2-sent");

  const link = await copyLinkFromOutbox(page, title, CLIENT_SIGNER);
  const phone = await browser.newContext({ storageState: { cookies: [], origins: [] }, viewport: { width: 390, height: 844 } });
  try {
    const small = await phone.newPage();
    await small.goto(link);
    await expect(small.getByRole("region", { name: "Retainer" })).toContainText("A $4,250.00 retainer");
    expect(await fitsAcross(small)).toBe(true);
    await expectAccessible(small);
    await shot(small, "3-phone-before");
    // A short laptop window: the note is above the letter, and leaves the box they tick to agree clear of the button.
    await small.setViewportSize({ width: 1280, height: 720 });
    await expect(small.getByRole("main").getByRole("region", { name: "Retainer" })).toBeVisible();
    await expect(small.getByRole("region", { name: "Retainer" })).toHaveCount(1);
    await expectAccessible(small);
    await shot(small, "3-wide-before");
    await small.setViewportSize({ width: 390, height: 844 });

    await asTheClient(browser, link);
    await openAgreement(page, id, title);
    await page.getByRole("link", { name: /^Sign( now)?$/ }).first().click();
    await signOnPage(page, "Dana Okafor", true);
    await expect(asked).toContainText("The client was asked for a $4,250.00 retainer, due ");
    await shot(page, "4-signed");

    await small.goto(link);
    await expect(small.getByRole("region", { name: "Retainer" })).toContainText("Your $4,250.00 retainer is due ");
    expect(await fitsAcross(small)).toBe(true);
    await expectAccessible(small);
    await shot(small, "5-phone-after");
    await small.getByRole("link", { name: "Pay the retainer" }).click();
    await expect(small.getByTestId("pay-amount")).toHaveText("$4,250.00");
    const card = small.getByRole("button", { name: /4242 4242 4242 4242/ });
    await expectHydrated(card);
    await card.click();
    await small.getByRole("button", { name: "Pay $4,250.00" }).click();
    await expect(small.getByTestId("pay-paid")).toContainText("Paid in full");

    await small.goto(link);
    await expect(small.getByRole("region", { name: "Retainer" })).toContainText("Your $4,250.00 retainer is paid");
    await expect(small.getByRole("link", { name: "Pay the retainer" })).toHaveCount(0);
  } finally {
    await phone.close();
  }

  await openAgreement(page, id, title);
  await expect(asked).toContainText("The client paid the $4,250.00 retainer into trust.");
  await asked.getByRole("link", { name: "Open the request" }).click();
  await expect(page).toHaveURL(/\/invoices\/retainers\//);
  await expect(page.getByText("$4,250.00").first()).toBeVisible();
  await expectAccessible(page);
});
