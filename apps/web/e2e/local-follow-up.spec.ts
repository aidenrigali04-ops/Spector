import { expect, test, type Page } from "@playwright/test";
import { addMatter, AUTH_STATE, BELLHAVEN, clientIdByName, CONTRACT, createTestClient, deleteClientsWithDocumentsNamed, expectAccessible, expectHydrated, matterIdByNumber, shot, stallMatter } from "./docs-support";
import { sidewaysScroll } from "./portal-support";

/*
 * A follow-up email and a next step (M1, Slice 6), on local mode's seeded firm. Dana logs a call with Marcus and has
 * Spector draft the email that follows it: what's the firm's own is kept out and shown, and the message is Dana's to
 * change and copy. On the board, a matter that has stalled is asked what to do next, and one press makes a task of it. The
 * answers are recordings (packages/evals/fixtures/features/clients-follow-up.json and clients-next-step.json), so this is
 * the sheet and the task, not what a model would say. What Spector is given, and what's refused, is proven in
 * src/server/crm/follow-up.test.ts.
 */

const NOTES = "Marcus called back about the hearing on the motion to compel.\nI'll send him the motion tomorrow.\nHe will send the September delivery receipts by January 8.\nHe asked about his last invoice.\nHe would settle at $125,000, don't put that in writing.";
const CLIENT = `Quayside Survey ${Date.now()}`;
const MATTER = "Quayside pier lease";
const TASK = "Set up the consultation for the pier lease";

const quick = (page: Page, name: string) => page.getByRole("group", { name: "Quick actions" }).getByRole("button", { name, exact: true });
const email = (page: Page) => page.getByRole("dialog", { name: "Email Marcus Hale" });
const card = (page: Page) => page.getByRole("region", { name: "Next step" }).filter({ visible: true });
const fits = async (page: Page) => expect(await sidewaysScroll(page)).toBeLessThanOrEqual(0);

async function logCall(page: Page): Promise<void> {
  await page.goto(`/matters/${await matterIdByNumber(CONTRACT.number)}`);
  await expectHydrated(quick(page, "Call"));
  await quick(page, "Call").click();
  const sheet = page.getByRole("dialog", { name: "Log call" });
  await sheet.getByRole("combobox", { name: "Person" }).click();
  await page.getByRole("option", { name: "Marcus Hale" }).click();
  await sheet.getByRole("textbox", { name: "Notes" }).fill(NOTES);
  await sheet.getByRole("button", { name: "Log call" }).click();
  await expect(sheet).toBeHidden();
}
async function openMarcus(page: Page): Promise<void> {
  await page.goto(`/clients/${await clientIdByName(BELLHAVEN)}`);
  const href = await page.getByRole("link", { name: "Marcus Hale" }).first().getAttribute("href");
  await page.goto(href!);
  await expectHydrated(quick(page, "Email"));
  await quick(page, "Email").click();
}

test.describe.configure({ mode: "serial" });
// The dev server compiles each page on first open.
test.setTimeout(240_000);
test.use({ storageState: AUTH_STATE.dana, viewport: { width: 1280, height: 900 } });

let matter = "";
test.beforeAll(async () => {
  await createTestClient(CLIENT);
  ({ id: matter } = await addMatter(CLIENT, MATTER));
  await stallMatter(matter, 12);
});
test.afterAll(() => deleteClientsWithDocumentsNamed(CLIENT));

test("an email that follows a call is drafted, with the firm's own lines kept out, and is Dana's to change", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const asked: string[] = [];
  page.on("request", (r) => void (r.url().endsWith("/api/crm/follow-up") && asked.push(r.url())));
  await logCall(page);
  await openMarcus(page);
  await expect(email(page).getByRole("button", { name: "Draft it" })).toBeVisible();
  expect(asked).toEqual([]);
  await expectAccessible(page);
  await email(page).getByRole("button", { name: "Draft it" }).click();
  const message = email(page).getByRole("textbox", { name: "Message" });
  await expect(message).toHaveValue(/^Hello Marcus,\n\nI'm following up on our call about the hearing[\s\S]*Best regards,\nDana Okafor\n/);
  expect(asked).toHaveLength(1);
  await expect(email(page).getByRole("textbox", { name: "Subject" })).toHaveValue("The hearing on the motion");
  await expect(message).not.toHaveValue(/125,000|January 21/);
  await expect(email(page)).toContainText("nothing on file says it: January 21");
  await email(page).getByText("Kept out as the firm's own: 1 line").click();
  await expect(email(page).getByText("He would settle at $125,000, don't put that in writing.")).toBeVisible();
  await expectAccessible(page);
  await shot(page, "follow-1-drafted");

  await message.press("ControlOrMeta+End");
  await message.pressSequentially("\nPS. Call me any time.");
  await email(page).getByRole("button", { name: "Copy message" }).click();
  await expect(email(page).getByText("Message copied.")).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(/PS\. Call me any time\.$/);

  // Closed and opened again, it's as Dana left it.
  await email(page).getByRole("button", { name: "Close" }).last().click();
  await expect(email(page)).toBeHidden();
  await expect(quick(page, "Email")).toBeFocused();
  await quick(page, "Email").click();
  await expect(message).toHaveValue(/PS\. Call me any time\.$/);
});

test("a stalled matter is asked what to do next from its card, and one press makes a task of it", async ({ page }) => {
  await page.goto(`/matters?layout=board&q=${encodeURIComponent(MATTER)}`);
  const ask = page.getByRole("button", { name: `Next step for ${MATTER}` });
  await expectHydrated(ask);
  await shot(page, "follow-2-board");
  await ask.click();
  await expect(card(page)).toContainText(TASK);
  await expect(card(page)).toContainText("The matter is still in New lead, and the next stage is Consultation.");
  await expectAccessible(page);
  await shot(page, "follow-3-preview");
  await card(page).getByRole("button", { name: "Add as a task" }).click();
  await expect(page.getByText(/^Task created for you, due /)).toBeVisible();
  await expect(card(page).getByRole("button", { name: "Suggest a next step" })).toBeFocused();

  await page.goto(`/matters/${matter}`);
  await expect(page.getByText(TASK).filter({ visible: true }).first()).toBeVisible();
  await expect(card(page)).toContainText("This matter has stalled.");
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 375, height: 760 }, hasTouch: true, isMobile: true });

  test("the draft and the next step fit", async ({ page }) => {
    await page.goto(`/matters/${matter}`);
    const suggest = card(page).getByRole("button", { name: "Suggest a next step" });
    await expectHydrated(suggest);
    await suggest.click();
    await expect(card(page).getByRole("button", { name: "Change it first" })).toBeVisible();
    await fits(page);
    await expectAccessible(page);
    await shot(page, "follow-4-step-phone");
    await card(page).getByRole("button", { name: "Change it first" }).click();
    await expect(page.getByRole("dialog").getByRole("textbox").first()).toHaveValue(TASK);

    await openMarcus(page);
    await email(page).getByRole("button", { name: "Draft it" }).click();
    await expect(email(page).getByRole("textbox", { name: "Message" })).toHaveValue(/^Hello Marcus,/);
    await fits(page);
    for (const button of await email(page).getByRole("button").all()) await expect(button).toBeInViewport({ ratio: 1 });
    await expectAccessible(page);
    await shot(page, "follow-5-email-phone");
  });
});
