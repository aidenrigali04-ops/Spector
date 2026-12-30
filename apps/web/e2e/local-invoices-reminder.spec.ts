import { expect, test, type Page } from "@playwright/test";
import { AUTH_STATE, CONTRACT, expectAccessible, expectHydrated, matterIdByNumber, shot } from "./docs-support";
import { sidewaysScroll } from "./portal-support";

/*
 * The note on a past-due invoice's email, drafted by Spector (M5, slice 6f), on local mode's seeded firm, answering from
 * recordings. Nothing is sent and no invoice changes: the call it's drafted from is all that's added. Named to run before
 * the payment specs, which pay these invoices. Seeded numbers: ML-2026-0141 is past due and part paid, ML-2026-0143 is
 * past due, ML-2026-0145 isn't due yet.
 */

const NOTES = "Went over the exhibits.\nMarcus hopes to pay the rest once their insurer pays the claim.\nA slow payer on every bill.";
const NOTE = /^Thank you for your payment of \$5,000\.00\.[\s\S]*You mentioned that you hoped to pay the rest once your insurer pays the claim\./;
const dialog = (page: Page) => page.getByRole("dialog", { name: /^Send (?:this )?invoice/ });
const note = (page: Page) => dialog(page).getByRole("textbox", { name: "Add a note" });

async function openSend(page: Page, number: string): Promise<void> {
  await page.goto(`/invoices?q=${number}`);
  await page.getByRole("link", { name: number, exact: true }).filter({ visible: true }).first().click();
  const send = page.getByRole("button", { name: /^Send (?:again|invoice)$/ });
  await expectHydrated(send);
  await send.click();
  await expect(dialog(page)).toBeVisible();
}

test.describe.configure({ mode: "serial" });
// The dev server compiles each page on first open.
test.setTimeout(180_000);
test.use({ storageState: AUTH_STATE.dana, viewport: { width: 1280, height: 900 } });

test("a past-due invoice's note is drafted from the file, and is Dana's to change", async ({ page }) => {
  const asked: string[] = [];
  page.on("request", (r) => void (r.url().endsWith("/reminder") && asked.push(r.url())));
  await page.goto(`/matters/${await matterIdByNumber(CONTRACT.number)}`);
  const call = page.getByRole("group", { name: "Quick actions" }).getByRole("button", { name: "Call", exact: true });
  await expectHydrated(call);
  await call.click();
  const sheet = page.getByRole("dialog", { name: "Log call" });
  await sheet.getByRole("combobox", { name: "Person" }).click();
  await page.getByRole("option", { name: "Marcus Hale" }).click();
  await sheet.getByRole("textbox", { name: "Notes" }).fill(NOTES);
  await sheet.getByRole("button", { name: "Log call" }).click();
  await expect(sheet).toBeHidden();

  await openSend(page, "ML-2026-0141");
  const draft = dialog(page).getByRole("button", { name: "Draft it" });
  await expect(draft).toBeVisible();
  expect(asked).toEqual([]);
  await expectAccessible(page);
  await draft.focus();
  await page.keyboard.press("Enter");
  await expect(note(page)).toHaveValue(NOTE);
  await expect(note(page)).toBeFocused();
  expect(asked).toHaveLength(1);
  // The third paragraph of the recording sets a day and adds interest, which nothing on file says.
  await expect(note(page)).not.toHaveValue(/7 days|interest/);
  await expect(dialog(page)).toContainText("One point was left out");
  // A second try finds the first one's call on file too.
  await dialog(page).getByText(/^Written from \d+ things on file$/).click();
  await expect(dialog(page).getByRole("listitem").filter({ hasText: "Marcus hopes to pay the rest once their insurer pays the claim." }).first()).toBeVisible();
  await expect(dialog(page)).not.toContainText("slow payer");
  await expect(dialog(page).getByTestId("email-preview")).toContainText("Hello Marcus Hale,\n\nThank you for your payment of $5,000.00.");
  await expectAccessible(page);
  await shot(page, "reminder-1-drafted");

  await note(page).press("ControlOrMeta+End");
  await note(page).pressSequentially(" Dana");
  await expect(dialog(page).getByTestId("email-preview")).toContainText("when we can expect it? Dana");
  // It never writes over what someone changed.
  await expect(dialog(page).getByRole("button", { name: "Draft again" })).toHaveCount(0);
  await dialog(page).getByRole("button", { name: "Cancel" }).click();
  await expect(dialog(page)).toBeHidden();
});

test("a note that says what the file doesn't isn't shown, and none is offered before an invoice is past due", async ({ page }) => {
  await openSend(page, "ML-2026-0143");
  await dialog(page).getByRole("button", { name: "Draft it" }).click();
  await expect(dialog(page)).toContainText("Spector wrote something, but couldn't show where it comes from, so it isn't shown.");
  await expect(note(page)).toHaveValue("");
  await openSend(page, "ML-2026-0145");
  await expect(dialog(page)).not.toContainText("Draft with Spector");
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 375, height: 760 }, hasTouch: true, isMobile: true });

  test("the draft fits", async ({ page }) => {
    await openSend(page, "ML-2026-0141");
    await dialog(page).getByRole("button", { name: "Draft it" }).click();
    await expect(note(page)).toHaveValue(NOTE);
    expect(await sidewaysScroll(page)).toBeLessThanOrEqual(0);
    const box = (await dialog(page).boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(375);
    await expectAccessible(page);
    await shot(page, "reminder-2-phone");
  });
});
