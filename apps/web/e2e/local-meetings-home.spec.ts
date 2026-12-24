import { expect, test } from "@playwright/test";
import { AUTH_STATE, expectAccessible, expectHydrated } from "./docs-support";

/*
 * Meetings redesign, R1 (Home and the shell), on local mode's seeded firm. Dana opens Meetings: Coming up holds her
 * calendar, and Take notes opens the event's meeting, which Coming up then offers to open again. Quick note starts
 * a phone call, which Home lists under Today as a phone call, Not filed holds, and search finds. The Ask bar opens
 * Chat with the question. Home passes axe, and on a phone its folders sit in a row above the list.
 */

const PHONE = { width: 390, height: 844 };

test("Home: Coming up takes notes, Quick note starts a call, folders and search find it, Ask opens Chat", async ({ browser }) => {
  const context = await browser.newContext({ storageState: AUTH_STATE.dana, viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();

  // 1. Coming up is Dana's calendar. Take notes opens the event's meeting.
  await page.goto("/meetings");
  await expect(page.getByRole("heading", { level: 1, name: "Coming up" })).toBeVisible();
  const coming = page.getByRole("region", { name: "Coming up" });
  const take = coming.getByRole("button", { name: /^Take notes: / }).first();
  await expectHydrated(take);
  const title = (await take.getAttribute("aria-label"))!.replace(/^Take notes: /, "");
  await take.click();
  await expect(page).toHaveURL(/\/meetings\/[0-9a-f-]{36}$/);
  const meeting = new URL(page.url()).pathname;
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();

  // Back on Home, the same item opens that meeting.
  await page.goto("/meetings");
  await coming.getByRole("link", { name: `Open notes: ${title}` }).first().click();
  await expect(page).toHaveURL(new RegExp(`${meeting}$`));
  await page.goto("/meetings");
  await expectAccessible(page);

  // 2. Quick note starts a phone call, now, and opens it.
  const more = page.getByRole("button", { name: "More ways to start" });
  await expectHydrated(more);
  await more.click();
  await page.getByRole("menuitem", { name: "Phone call" }).click();
  await expect(page).toHaveURL(/\/meetings\/[0-9a-f-]{36}$/);
  const call = new URL(page.url()).pathname;
  await expect(page.getByRole("heading", { level: 1, name: "Phone call" })).toBeVisible();

  // Home lists it under Today, as a phone call that isn't filed.
  await page.goto("/meetings");
  const line = page.getByRole("region", { name: "Today" }).locator(`a[href="${call}"]`);
  await expect(line).toContainText("Phone");
  await expect(line).toContainText("Not filed");

  // 3. The Not filed folder holds it.
  const folders = page.getByRole("navigation", { name: "Meetings folders" });
  await folders.getByRole("link", { name: /^Not filed/ }).click();
  await expect(page).toHaveURL(/\/meetings\?in=unfiled$/);
  await expect(page.getByRole("heading", { level: 1, name: "Not filed" })).toBeVisible();
  await expect(page.locator(`a[href="${call}"]`)).toBeVisible();

  // 4. Search finds the event's meeting by its title.
  const search = page.getByRole("searchbox", { name: "Search meetings" });
  await search.fill(title);
  await search.press("Enter");
  await expect(page).toHaveURL(/\/meetings\?q=/);
  await expect(page.getByRole("heading", { level: 1, name: `Results for “${title}”` })).toBeVisible();
  await expect(page.locator(`a[href="${meeting}"]`)).toBeVisible();

  // 5. The Ask bar opens Chat with the question, ready to send.
  const question = "What did we agree with Coastline about the March shipments?";
  await page.getByRole("textbox", { name: "Ask Spector" }).fill(question);
  await page.getByRole("button", { name: "Open in Chat" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByRole("combobox", { name: "Message Spector" })).toHaveText(question);
  await context.close();
});

test("Home on a phone: the folders sit in a row above the list, and it passes axe", async ({ browser }) => {
  const context = await browser.newContext({ storageState: AUTH_STATE.dana, viewport: PHONE });
  const page = await context.newPage();
  await page.goto("/meetings");
  await expect(page.getByRole("heading", { level: 1, name: "Coming up" })).toBeVisible();
  const folders = page.getByRole("navigation", { name: "Meetings folders" });
  await expect(folders.getByRole("link", { name: "Shared with me" })).toBeVisible();
  await expect(page.getByRole("complementary", { name: "Meetings" })).toBeHidden();
  await expect(page.getByRole("button", { name: "Quick note" })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Ask Spector" })).toBeVisible();
  await expectAccessible(page);
  await folders.getByRole("link", { name: "My notes" }).click();
  await expect(page).toHaveURL(/\/meetings\?in=mine$/);
  await expect(page.getByRole("heading", { level: 1, name: "My notes" })).toBeVisible();
  await context.close();
});
