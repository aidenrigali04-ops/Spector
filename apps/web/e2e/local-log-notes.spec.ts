import { expect, test, type Page } from "@playwright/test";
import { AUTH_STATE, clientIdByName, CONTRACT, expectAccessible, expectHydrated, matterIdByNumber, RIDGEWAY, shot } from "./docs-support";
import { sidewaysScroll } from "./portal-support";

/*
 * Log from notes (M1, Slice 6), on local mode's seeded firm. Dana logs a call with Marcus on the Bellhaven dispute from
 * rough notes. Spector writes them out, with what was typed one press away, and finds two tasks and a new number for
 * Marcus. Dana unticks one task, words the other afresh and logs the call: the call, the task and the number are all there, and
 * what was unticked isn't. On a phone the sheet fits, and what's saved is named beside the button. Notes that name a client
 * who declined AI use aren't read, and are logged as they were typed. The answer is a
 * recording (packages/evals/fixtures/features/clients-log.json), so this is the sheet and the save, not what a model
 * would say. What Spector is given, and what's refused, is proven in src/server/crm/log-notes.test.ts.
 */

const NOTES = "called back re the hearing on the motion to compel. wants to settle but not under $125k... said $125,000 firm\ndoes he have to be there in person? told him prob yes, I'll confirm\nnew cell (206) 555-0177\nhe'll send the sept delivery receipts by Friday\nasked @Sam Reyes to sit in next time";

const sheet = (page: Page) => page.getByRole("dialog", { name: "Log call" });
const notes = (page: Page) => sheet(page).getByRole("textbox", { name: "Notes" });

async function withMarcus(page: Page): Promise<void> {
  await sheet(page).getByRole("combobox", { name: "Person" }).click();
  await page.getByRole("option", { name: "Marcus Hale" }).click();
}

async function openCall(page: Page): Promise<void> {
  await page.goto(`/matters/${await matterIdByNumber(CONTRACT.number)}`);
  const call = page.getByRole("group", { name: "Quick actions" }).getByRole("button", { name: "Call" });
  await expectHydrated(call);
  await call.click();
  await withMarcus(page);
}

async function tidy(page: Page): Promise<void> {
  await notes(page).fill(NOTES);
  await sheet(page).getByRole("button", { name: "Tidy with Spector" }).click();
  await expect(sheet(page).getByRole("heading", { name: "From your notes" })).toBeVisible();
}

// The dev server compiles each page on first open.
test.setTimeout(240_000);
test.use({ storageState: AUTH_STATE.dana, viewport: { width: 1280, height: 900 } });

// First, while Marcus has no number on file: the other test gives him one.
test.describe("on a phone", () => {
  test.use({ viewport: { width: 375, height: 760 }, hasTouch: true, isMobile: true });

  test("the sheet fits, and what's saved is named beside the button", async ({ page }) => {
    await openCall(page);
    await tidy(page);
    expect(await sidewaysScroll(page)).toBeLessThanOrEqual(0);
    expect(await sheet(page).evaluate((el) => Math.max(...[el, ...el.querySelectorAll("*")].map((e) => e.getBoundingClientRect().right)) - window.innerWidth)).toBeLessThanOrEqual(0);
    await notes(page).scrollIntoViewIfNeeded();
    await expect(sheet(page).getByText(/^Saves the call, 2 tasks/)).toBeInViewport();
    await expect(sheet(page).getByRole("button", { name: "Log call" })).toBeInViewport();
    await expectAccessible(page);
    await shot(page, "log-3-phone");
    await sheet(page).getByRole("heading", { name: "From your notes" }).scrollIntoViewIfNeeded();
    await shot(page, "log-4-phone-parts");
    await sheet(page).getByRole("button", { name: "Save none of these" }).click();
    await expect(sheet(page).getByText(/^Saves the call/)).toHaveCount(0);
  });
});

test("rough notes are written out as the call is logged, and what's ticked is saved with it", async ({ page }) => {
  const asked: string[] = [];
  page.on("request", (r) => void (r.url().endsWith("/api/crm/log-notes") && asked.push(r.url())));
  await openCall(page);
  await expect(sheet(page).getByRole("button", { name: "Tidy with Spector" })).toHaveCount(0);
  await notes(page).fill(NOTES);
  await expect(sheet(page).getByRole("button", { name: "Tidy with Spector" })).toBeVisible();
  expect(asked).toEqual([]);
  await tidy(page);
  expect(asked).toHaveLength(1);

  // The notes, both ways.
  await expect(notes(page)).toHaveValue(/^Marcus called back about the hearing on the motion to compel\./);
  await expect(sheet(page)).toContainText("Sam Reyes is mentioned in what you typed, and not here, so they won't be told.");
  await sheet(page).getByRole("radio", { name: "As typed" }).click();
  await expect(notes(page)).toHaveValue(NOTES);
  await sheet(page).getByRole("radio", { name: "Tidied" }).click();

  // What was found, and what will be saved.
  await expect(sheet(page)).toContainText("Saves the call, 2 tasks, and a new phone number for Marcus Hale.");
  await expect(sheet(page).getByRole("textbox", { name: "Task 2", exact: true })).toHaveValue("Marcus: send the September delivery receipts");
  await expectAccessible(page);
  await shot(page, "log-1-tidied");
  await sheet(page).getByRole("checkbox", { name: "Save task 1" }).click();
  await sheet(page).getByRole("textbox", { name: "Task 2", exact: true }).fill("Marcus: send the delivery receipts for September");
  await expect(sheet(page)).toContainText("Saves the call, 1 task, and a new phone number for Marcus Hale.");
  await sheet(page).getByRole("heading", { name: "From your notes" }).scrollIntoViewIfNeeded();
  await shot(page, "log-2-parts");
  await sheet(page).getByRole("button", { name: "Log call" }).click();
  await expect(sheet(page)).toBeHidden();
  await expect(page.getByText("Call logged, with 1 task and 1 change")).toBeVisible();

  // It's all on the matter, and only what was ticked.
  await expect(page.getByText("Marcus: send the delivery receipts for September").filter({ visible: true }).first()).toBeVisible();
  await expect(page.getByText("Confirm whether Marcus has to attend")).toHaveCount(0);
  await page.getByRole("tab", { name: "Activities" }).click();
  await expect(page.getByText("Marcus called back about the hearing on the motion to compel.").filter({ visible: true }).first()).toBeVisible();

  // Marcus's number is on file: the next call dials it.
  await page.getByRole("group", { name: "Quick actions" }).getByRole("button", { name: "Call" }).click();
  await expect(notes(page)).toHaveValue("");
  await withMarcus(page);
  await expect(sheet(page).getByRole("link", { name: "Call (206) 555-0177" })).toBeVisible();
});

/** Sets AI use on the client's own page, as a person does; says what it was. */
async function setAiUse(page: Page, client: string, to: string): Promise<string> {
  await page.goto(`/clients/${client}`);
  const edit = page.getByRole("button", { name: "Edit AI use" });
  await expectHydrated(edit);
  const row = page.locator('dt:text-is("AI use") + dd');
  const was = /Declined|Allowed|Not on file/.exec(await row.innerText())![0];
  if (was === to) return was;
  await edit.click();
  const saving = page.waitForResponse((r) => r.request().method() === "POST" && r.request().headers()["next-action"] !== undefined);
  await page.getByRole("option", { name: to, exact: true }).click();
  await (await saving).finished();
  await page.reload();
  await expect(row).toContainText(to);
  return was;
}

test("notes that name a client who declined AI use aren't read, and are logged as they were typed", async ({ page }) => {
  const client = await clientIdByName(RIDGEWAY);
  // Put back after: the specs of a run share one firm.
  const was = await setAiUse(page, client, "Declined");
  try {
    const typed = `Asked for the delivery log.\nSame question for ${RIDGEWAY} next week.`;
    await openCall(page);
    await notes(page).fill(typed);
    const tidyIt = sheet(page).getByRole("button", { name: "Tidy with Spector" });
    await tidyIt.click();
    await expect(sheet(page).getByRole("status")).toHaveText(`This names ${RIDGEWAY}, a client who declined AI use, so Spector didn't read it. Take it out, then ask again.`);
    await expect(notes(page)).toHaveValue(typed);
    await expect(tidyIt).toHaveCount(0);
    await expectAccessible(page);
    await shot(page, "log-5-not-read");

    // Without the name they can be read; as they were, they're only logged.
    await notes(page).fill("Asked for the delivery log.");
    await expect(tidyIt).toBeVisible();
    await notes(page).fill(typed);
    await expect(tidyIt).toHaveCount(0);
    await sheet(page).getByRole("button", { name: "Log call" }).click();
    await expect(sheet(page)).toBeHidden();
    await page.getByRole("tab", { name: "Activities" }).click();
    await expect(page.getByText(`Same question for ${RIDGEWAY} next week.`).filter({ visible: true }).first()).toBeVisible();
  } finally {
    await setAiUse(page, client, was);
  }
});
