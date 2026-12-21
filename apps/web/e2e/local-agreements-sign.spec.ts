import { expect as baseExpect, test, type Browser, type Page } from "@playwright/test";
import { AUTH_STATE, expectAccessible, expectHydrated } from "./docs-support";

/*
 * Send and sign, end to end (M6 Agreements, Slice 26), on local mode's seeded firm, Marrow & Lisle LLP.
 *
 * The seeded "Engagement letter · Bellhaven lease renewal" is a draft Priya asked Dana to approve. Its signers are
 * Jordan Pike for the client and Dana for the firm. There's no email service: a signing link is copied from the
 * Outbox, and the client opens it in a browser with nobody signed in.
 *
 * Run one: Dana approves it and sends it with "Sign it yourself first" off. Jordan's link is in the Outbox; the
 * client signs in a fresh context; Dana then signs in Spector, and the agreement is completed with its signed copy.
 * Run two: a copy of the same letter, sent with "Sign it yourself first" on. Jordan has no link until Dana signs.
 *
 * Each run has its own agreement, so they don't depend on each other: run two duplicates the seeded letter, which
 * copies its text, values and recipients into a new draft whatever run one left the letter as.
 */

/** Most steps here are a server action on PGlite under next dev (approve, send, sign, duplicate): they get longer. */
const expect = baseExpect.configure({ timeout: 45_000 });

const LETTER = "Engagement letter · Bellhaven lease renewal";
/** The letter's id: SEED_AGREEMENTS.engagementDraft in packages/db/src/seed-agreements.ts. */
const LETTER_ID = "a9ee1000-0000-4000-8000-000000000007";
const CLIENT_SIGNER = "Jordan Pike";

test.use({ storageState: AUTH_STATE.dana, permissions: ["clipboard-read", "clipboard-write"] });

/** Opens an agreement's page, and waits for its title. */
async function openAgreement(page: Page, id: string, title: string): Promise<void> {
  await page.goto(`/agreements/${id}`);
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
}

/** The Outbox's row for this agreement's signing request to one person, if there is one. */
function requestRow(page: Page, title: string, to: string) {
  return page
    .getByRole("listitem")
    .filter({ hasText: "Signing request" })
    .filter({ hasText: to })
    .filter({ has: page.getByRole("link", { name: title, exact: true }) });
}

/** Copies one person's signing link from the Outbox, as a lawyer passing it on would, and reads it back. */
async function copyLinkFromOutbox(page: Page, title: string, to: string): Promise<string> {
  await page.goto("/agreements/outbox");
  await expect(page.getByRole("heading", { level: 1, name: "Outbox" })).toBeVisible();
  const row = requestRow(page, title, to);
  await expect(row).toHaveCount(1);
  const copy = row.getByRole("button", { name: "Copy link" });
  await expectHydrated(copy);
  await expectAccessible(page);
  await copy.click();
  await expect(page.getByText(`Link copied. Paste it in your message to ${to}.`)).toBeVisible();
  // Noted as sent on, it leaves the messages still waiting.
  await expect(row).toHaveCount(0);
  const link = await page.evaluate(() => navigator.clipboard.readText());
  expect(link).toMatch(/\/sign\/[^/?#]+$/);
  return link;
}

/**
 * Signs on a signing page as whoever it belongs to, on a wide screen: agree to sign electronically in the panel, start,
 * adopt a typed signature in each box left to sign, finish. A client stays on the page, which says where it stands; a
 * member who opened it from Spector is taken back to the agreement. Checks with axe once it's open and once it's signed.
 */
async function signOnPage(page: Page, name: string, inSpector = false): Promise<void> {
  const start = page.getByRole("button", { name: "Start signing" });
  await expect(start).toBeVisible();
  await expectHydrated(start);
  await expectAccessible(page);
  await page.getByRole("checkbox", { name: "I agree to use electronic records and signatures for this agreement." }).check();
  await start.click();

  const finish = page.getByRole("button", { name: "Finish signing" });
  const box = page.getByRole("button", { name: /: (sign|initial) here$/ });
  // Each box the signer fills, until the panel's button says there's none left.
  for (let i = 0; i < 10 && !(await finish.isVisible()); i++) {
    await box.first().click();
    const adopt = page.getByRole("dialog", { name: /^Adopt your (signature|initials)$/ });
    await expect(adopt).toBeVisible();
    const typed = adopt.getByRole("textbox", { name: /^Your (full name|initials)$/ });
    if ((await typed.inputValue()) === "") await typed.fill(name);
    await adopt.getByRole("button", { name: /^Adopt and (sign|initial)$/ }).click();
    await expect(adopt).toBeHidden();
  }
  await expect(box).toHaveCount(0);
  await finish.click();
  if (inSpector) {
    // Saving the signature, then the agreement's page: under next dev, its first compile can take a while.
    await expect(page).toHaveURL(/\/agreements\/[^/?#]+$/, { timeout: 60_000 });
    await expect(page).toHaveTitle(/^Agreement/);
  } else await expect(page.getByRole("region", { name: "Where this agreement stands" })).toBeVisible();
  await expectAccessible(page);
}

/** A browser context with nobody signed in: the client's own browser. */
async function asTheClient(browser: Browser, link: string): Promise<void> {
  const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  try {
    const page = await context.newPage();
    await page.goto(link);
    await signOnPage(page, CLIENT_SIGNER);
  } finally {
    await context.close();
  }
}

/** The agreement's page says it's completed, and its signed copy opens with both signatures. */
async function expectCompletedWithSignedCopy(page: Page, id: string, title: string): Promise<void> {
  await openAgreement(page, id, title);
  await expect(page.getByText("Completed", { exact: true }).first()).toBeVisible();
  await expectAccessible(page);

  await page.goto(`/agreements/${id}/certificate`);
  await expect(page.getByRole("heading", { level: 2, name: "Certificate of completion" })).toBeVisible();
  await expect(page.getByText(`Signed electronically by ${CLIENT_SIGNER}`).first()).toBeVisible();
  await expect(page.getByText("Signed electronically by Dana Okafor").first()).toBeVisible();
  await expectAccessible(page);
}

test("Dana approves and sends the Bellhaven letter, and the client signs from the copied link", async ({ page, browser }) => {
  await openAgreement(page, LETTER_ID, LETTER);

  // Priya asked Dana to approve it: approve first, then send.
  const approval = page.getByRole("region", { name: "Approval" });
  const approve = approval.getByRole("button", { name: "Approve" });
  await expectHydrated(approve);
  await approve.click();
  await expect(page.getByText(/^Approved/).first()).toBeVisible();

  const send = page.getByRole("button", { name: "Send", exact: true });
  await expect(send).toBeEnabled();
  await send.click();
  const dialog = page.getByRole("dialog", { name: "Send for signature" });
  await expect(dialog).toBeVisible();
  const signFirst = dialog.getByRole("switch", { name: "Sign it yourself first" });
  await signFirst.click();
  await expect(signFirst).not.toBeChecked();
  await expectAccessible(page);
  await dialog.getByRole("button", { name: "Send", exact: true }).click();
  await expect(dialog).toBeHidden();
  // The links to pass on: Jordan's, to copy.
  const passOn = page.getByRole("dialog", { name: "Pass the links on" });
  await expect(passOn.getByText(CLIENT_SIGNER)).toBeVisible();
  await expectAccessible(page);
  await passOn.getByRole("button", { name: "Done" }).click();

  const link = await copyLinkFromOutbox(page, LETTER, CLIENT_SIGNER);
  await asTheClient(browser, link);

  // Back as Dana: her turn, in Spector.
  await openAgreement(page, LETTER_ID, LETTER);
  await page.getByRole("link", { name: /^Sign( now)?$/ }).first().click();
  await signOnPage(page, "Dana Okafor", true);
  await expect(page.getByRole("listitem", { name: /^You signed \(Dana Okafor\)/ })).toBeVisible();

  await expectCompletedWithSignedCopy(page, LETTER_ID, LETTER);
});

test("Dana signs first, and the client's link appears only after she has", async ({ page, browser }) => {
  // A fresh draft of the same letter, with the same signers.
  await openAgreement(page, LETTER_ID, LETTER);
  const more = page.getByRole("button", { name: "More actions" });
  await expectHydrated(more);
  await more.click();
  await page.getByRole("menuitem", { name: "Duplicate" }).click();
  const copy = `Copy of ${LETTER}`;
  await expect(page.getByRole("heading", { level: 1, name: copy })).toBeVisible();
  const copyId = new URL(page.url()).pathname.split("/").at(-1)!;
  expect(copyId).not.toBe(LETTER_ID);

  await page.getByRole("button", { name: "Send", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Send for signature" });
  await expect(dialog.getByRole("switch", { name: "Sign it yourself first" })).toBeChecked();
  await dialog.getByRole("button", { name: "Send and sign" }).click();

  // Straight to Dana's own signing page. Jordan's link isn't open yet: nothing in the Outbox for him.
  await expect(page).toHaveURL(/\/sign\/[^/?#]+\?from=spector$/);
  const signing = page.url();
  await page.goto("/agreements/outbox");
  await expect(page.getByRole("heading", { level: 1, name: "Outbox" })).toBeVisible();
  await expect(requestRow(page, copy, CLIENT_SIGNER)).toHaveCount(0);

  await page.goto(signing);
  await signOnPage(page, "Dana Okafor", true);
  // Back on the agreement, Jordan's link is open now: the page offers it to pass on.
  const passOn = page.getByRole("dialog", { name: "Pass the links on" });
  await expect(passOn.getByText(CLIENT_SIGNER)).toBeVisible();
  await expect(passOn.getByRole("button", { name: "Copy link" })).toBeVisible();
  await passOn.getByRole("button", { name: "Done" }).click();

  // Now Jordan's link is waiting, and he signs a copy the firm has signed.
  const link = await copyLinkFromOutbox(page, copy, CLIENT_SIGNER);
  await asTheClient(browser, link);

  await expectCompletedWithSignedCopy(page, copyId, copy);
});
