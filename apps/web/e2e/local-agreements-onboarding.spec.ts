import { expect as baseExpect, test, type Page } from "@playwright/test";
import { asTheClient, CLIENT_SIGNER, copyLinkFromOutbox, LETTER, LETTER_ID, openAgreement, signOnPage } from "./agreements-support";
import { AUTH_STATE, expectAccessible, expectHydrated } from "./docs-support";

/*
 * After an engagement is signed (M6 Agreements, Slice 27), on local mode's seeded firm. Dana, the firm's owner, sets
 * the firm's checklist. A copy of the seeded Bellhaven engagement letter is signed by both sides, and the checklist
 * opens on its matter: opening waits for conflicts and for the people on it, asks for the fee terms the matter never
 * had, then the matter opens.
 */

const expect = baseExpect.configure({ timeout: 45_000 });

/** The letter's matter, Bellhaven lease renewal: SEED.matters.leaseRenewal in packages/db/src/seed.ts. */
const LEASE_ID = "5eed0000-0000-4000-8000-00000000a772";

test.setTimeout(240_000);
test.use({ storageState: AUTH_STATE.dana, permissions: ["clipboard-read", "clipboard-write"] });

/** Bellhaven Marine Supply Inc.: SEED.clients.bellhaven. */
const BELLHAVEN_ID = "5eed0000-0000-4000-8000-0000000c11e1";

/** A copy of the seeded letter, sent and signed by both sides. */
async function signedCopyOfLetter(page: Page, browser: Parameters<typeof asTheClient>[0]): Promise<string> {
  await openAgreement(page, LETTER_ID, LETTER);
  const more = page.getByRole("button", { name: "More actions" });
  await expectHydrated(more);
  await more.click();
  await page.getByRole("menuitem", { name: "Duplicate" }).click();
  await expect(page.getByRole("heading", { level: 1, name: `Copy of ${LETTER}` })).toBeVisible();
  // A name of its own: the signing spec copies the same letter.
  const title = "Engagement letter · Bellhaven onboarding";
  const name = page.getByRole("textbox", { name: "Agreement name" });
  await name.fill(title);
  const saved = page.waitForResponse((r) => r.request().method() === "POST" && r.url().includes("/agreements/"));
  await name.press("Enter");
  await saved;
  await sendAndSign(page, browser, title);
  return title;
}

/** Sends the draft that's open: Dana signs first, then the client from the copied link. */
async function sendAndSign(page: Page, browser: Parameters<typeof asTheClient>[0], title: string, signer = CLIENT_SIGNER): Promise<void> {
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await page.getByRole("dialog", { name: "Send for signature" }).getByRole("button", { name: "Send and sign" }).click();
  await expect(page).toHaveURL(/\/sign\/[^/?#]+\?from=spector$/);
  await signOnPage(page, "Dana Okafor", true);
  await page.getByRole("dialog", { name: "Pass the links on" }).getByRole("button", { name: "Done" }).click();
  await asTheClient(browser, await copyLinkFromOutbox(page, title, signer), signer);
}

test("a signed engagement's checklist opens on its matter, and the matter opens once it's settled", async ({ page, browser }) => {
  // The firm's checklist, from Templates.
  await page.goto("/agreements/templates");
  await page.getByRole("link", { name: "After signing" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "After signing" })).toBeVisible();
  const create = page.getByRole("button", { name: "New checklist" });
  await expectHydrated(create);
  await expectAccessible(page);
  await create.click();
  const sheet = page.getByRole("dialog", { name: "New checklist" });
  await sheet.getByRole("button", { name: "Add step" }).click();
  await sheet.getByRole("textbox", { name: "Step 3", exact: true }).fill("Collect the current lease");
  await sheet.getByRole("spinbutton", { name: "Days after signing for step 3" }).fill("0");
  await expectAccessible(page);
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(sheet).toBeHidden();
  await expect(page.getByText("Collect the current lease")).toBeVisible();

  const title = await signedCopyOfLetter(page, browser);

  await page.goto(`/matters/${LEASE_ID}`);
  const steps = page.getByRole("list", { name: `Steps after ${title}` });
  await expect(steps).toBeVisible();
  await expect(steps.getByRole("listitem")).toContainText(["Conflicts cleared", "Dana Okafor", "Priya Natarajan", "Open the client file", "Kickoff call with the client", "Collect the current lease"]);
  await expect(page.getByText("Opens once conflicts are cleared and 2 people are confirmed.").filter({ visible: true })).toBeVisible();
  await expectAccessible(page);

  // Too early: the database says why.
  const open = page.getByRole("button", { name: "Open the matter" });
  await expectHydrated(open);
  await open.click();
  await expect(page.getByText("Clear the matter's conflicts before it opens.")).toBeVisible();

  await page.getByRole("button", { name: "Run conflict search" }).click();
  await page.getByRole("button", { name: "Mark cleared" }).click();
  await expect(page.getByText("Cleared", { exact: true }).filter({ visible: true }).first()).toBeVisible();
  for (const name of ["Dana Okafor", "Priya Natarajan"]) {
    const confirm = steps.getByRole("button", { name: `Confirm ${name}` });
    await confirm.click();
    await expect(confirm).toHaveCount(0);
  }
  await expect(page.getByText(/^Opens once/).filter({ visible: true })).toHaveCount(0);

  // What the matter still needs before its stage takes it is asked for, as the stage track asks.
  await open.click();
  const needs = page.getByRole("dialog", { name: "Move to Open" });
  await expect(needs).toBeVisible();
  await expectAccessible(page);
  await needs.getByLabel("Practice area").fill("Real estate");
  await needs.getByLabel("Fee terms").click();
  await page.getByRole("option", { name: "Hourly" }).click();
  await needs.getByRole("button", { name: "Save and move" }).click();
  await expect(needs).toBeHidden();
  await expect(open).toHaveCount(0);
  // Its tasks are still to do, so the checklist stays.
  await expect(steps).toBeVisible();
  await page.reload();
  await expect(steps).toBeVisible();
  await expect(open).toHaveCount(0);
  // Open for good: the record says so, not only the notice, and its practice area's own stages have started.
  await expect(page.getByText("In Contract since today").filter({ visible: true })).toBeVisible();
  await expect(page.getByText("In New lead since today").filter({ visible: true })).toHaveCount(0);
  await expect(page.getByText("Open", { exact: true }).filter({ visible: true }).first()).toBeVisible();
  await expectAccessible(page);

  // Each dated step is on its owner's calendar.
  await page.goto("/calendar");
  await expect(page.getByText("Collect the current lease").filter({ visible: true }).first()).toBeVisible();
});

test("an engagement signed with no matter waits on Agreements' home until it's filed", async ({ page, browser }) => {
  // From the client's record: the engagement letter, filed under the client alone.
  await page.goto(`/clients/${BELLHAVEN_ID}`);
  const start = page.getByRole("button", { name: "New agreement" }).filter({ visible: true });
  await expectHydrated(start);
  await start.click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: /^Engagement letter/ }).first().click();
  await dialog.getByRole("radio", { name: /^No matter/ }).check();
  const title = "Engagement letter · Bellhaven, no matter";
  await dialog.getByRole("textbox", { name: "Name" }).fill(title);
  await dialog.getByRole("button", { name: /^Create/ }).click();
  await expect(page).toHaveURL(/\/agreements\/[0-9a-f-]{36}/);
  const empty = page.getByRole("textbox", { name: /Empty$/ });
  for (let left = await empty.count(); left > 0; left = await empty.count()) {
    await empty.first().fill("As agreed");
    await empty.first().press("Enter");
    await expect(empty).toHaveCount(left - 1);
  }
  // Bellhaven's own contact signs for it.
  await sendAndSign(page, browser, title, "Marcus Hale");

  await page.goto("/agreements");
  const queue = page.getByRole("region", { name: /^Signed, needs a matter/ });
  await expect(queue.getByRole("link", { name: title })).toBeVisible();
  const create = queue.getByRole("button", { name: "Create matter" });
  await expectHydrated(create);
  await expectAccessible(page);

  // A matter made for it, then filed there in one go.
  await create.click();
  const sheet = page.getByRole("dialog", { name: "Create matter" });
  await sheet.getByRole("textbox", { name: "Name" }).fill("Bellhaven pier extension");
  await sheet.getByRole("textbox", { name: "Number" }).fill("2026-0360");
  await sheet.getByRole("button", { name: "Create matter" }).click();
  await expect(page).toHaveURL(/\/matters\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("list", { name: `Steps after ${title}` })).toBeVisible();
  // The letter itself is there now too, among the matter's agreements.
  const letter = page.getByRole("region", { name: /^Agreements/ }).filter({ visible: true }).getByRole("link", { name: title }).first();
  await expect(letter).toBeVisible();

  // The wrong matter, say: from the letter, it comes off, and waits again.
  await letter.click();
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
  const more = page.getByRole("button", { name: "More actions" });
  await expectHydrated(more);
  await more.click();
  await page.getByRole("menuitem", { name: "Take it off its matter" }).click();
  const off = page.getByRole("dialog", { name: "Take it off its matter?" });
  await expect(off).toContainText("2026-0360 Bellhaven pier extension");
  await expectAccessible(page);
  await off.getByRole("button", { name: "Take it off" }).click();
  await expect(page).toHaveURL(/\/agreements$/);
  await expect(queue.getByRole("link", { name: title })).toBeVisible();

  // No matter is picked for them: they say which. Undone, it's back here; filed again, it stays.
  const file = queue.getByRole("button", { name: "File", exact: true });
  const fileIt = async () => {
    await expect(file).toBeDisabled();
    await queue.getByRole("combobox", { name: `Matter for ${title}` }).click();
    await page.getByRole("option", { name: "2026-0360 · Bellhaven pier extension" }).click();
    await file.click();
    await expect(page).toHaveURL(/\/matters\/[0-9a-f-]{36}$/);
  };
  await fileIt();
  await page.getByRole("status", { name: "Notifications" }).getByRole("button", { name: /^Undo/ }).click();
  await expect(page).toHaveURL(/\/agreements$/);
  await expect(queue.getByRole("link", { name: title })).toBeVisible();
  await fileIt();
  await expect(page.getByRole("list", { name: `Steps after ${title}` })).toBeVisible();
  await page.goto("/agreements");
  await expect(page.getByRole("heading", { level: 2, name: "Recent" })).toBeVisible();
  await expect(queue).toHaveCount(0);
});
