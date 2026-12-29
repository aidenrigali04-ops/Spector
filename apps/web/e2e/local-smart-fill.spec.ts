import { expect, test, type Locator, type Page } from "@playwright/test";
import { AUTH_STATE, BELLHAVEN, clientIdByName, expectAccessible, expectHydrated, shot } from "./docs-support";
import { sidewaysScroll } from "./portal-support";

/*
 * Smart fill (M1, Slice 6), on local mode's seeded firm. Dana pastes an email signature into Create client: the form is
 * filled in, each value with the words it's from, and pressing Create client stops until what Spector filled in has been
 * looked at. The client is saved with an address the form has no box for. On a phone the same signature gives a person at
 * Bellhaven, and a pasted list is imported with only those Dana ticks. The answers are recordings
 * (packages/evals/fixtures/features/clients-paste.json), so this is the forms and the saves, not what a model would say.
 * What Spector is given, and what's refused, is proven in src/server/crm/paste.test.ts.
 */

const SIGNATURE = `Ines Calloway
Director of Operations
o: (206) 555-0150 | m: (206) 555-0163
ines@northlakecold.example

Northlake Cold Storage, Inc.
2210 Harbor Avenue SW
Seattle, WA 98126
www.northlakecold.example`;
const CONTACTS = `Contacts for the harbor permits

Tomas Reyes, Port engineer, Quayside Survey, tomas@quayside.example
Wren Adair, (206) 555-0188`;
const NAME = "Northlake Cold Storage, Inc.";
const ADDRESS = "2210 Harbor Avenue SW, Seattle, WA 98126";

async function fillFrom(sheet: Locator, text: string): Promise<void> {
  await sheet.getByRole("button", { name: "Fill from pasted text" }).click();
  await sheet.getByRole("textbox", { name: /^Paste / }).fill(text);
  await sheet.getByRole("button", { name: "Fill in", exact: true }).click();
  await expect(sheet.getByText(/^Filled in from what you pasted\./)).toBeVisible();
}
const fits = async (page: Page, sheet: Locator) => {
  expect(await sidewaysScroll(page)).toBeLessThanOrEqual(0);
  expect(await sheet.evaluate((el) => Math.max(...[el, ...el.querySelectorAll("*")].map((e) => e.getBoundingClientRect().right)) - window.innerWidth)).toBeLessThanOrEqual(0);
};

// The dev server compiles each page on first open.
test.setTimeout(240_000);
test.use({ storageState: AUTH_STATE.dana, viewport: { width: 1280, height: 900 } });

test("a client is made from a pasted signature, once what was filled in has been looked at", async ({ page }) => {
  const asked: string[] = [];
  page.on("request", (r) => void (r.url().endsWith("/api/crm/paste") && asked.push(r.url())));
  await page.goto("/clients");
  // The list behind it too: a sheet over a list that isn't ready leaves the dev server's error badge on top of it.
  await expectHydrated(page.getByRole("table", { name: "Clients" }));
  const open = page.getByRole("button", { name: "Create client" }).first();
  await expectHydrated(open);
  await open.click();
  const sheet = page.getByRole("dialog", { name: "Create client" });
  await sheet.getByRole("textbox", { name: "Phone" }).fill("(206) 555-0199");
  expect(asked).toEqual([]);
  await fillFrom(sheet, SIGNATURE);
  expect(asked).toHaveLength(1);

  // The name's conflict check runs on it as on a typed one, and the number Dana typed stays.
  await expect(sheet.getByRole("textbox", { name: "Name" })).toHaveValue(NAME);
  await expect(sheet.getByText("No matches in clients, former clients or parties")).toBeVisible();
  await expect(sheet.getByRole("textbox", { name: "Phone" })).toHaveValue("(206) 555-0199");
  await expect(sheet.getByText("What you pasted says (206) 555-0150")).toBeVisible();
  await expect(sheet.getByRole("group", { name: "Also from what you pasted" })).toContainText(ADDRESS);
  await expectAccessible(page);
  await shot(page, "fill-1-client");

  await sheet.getByRole("button", { name: "Use this: (206) 555-0163, for Phone" }).click();
  await sheet.getByRole("button", { name: "Looks right: Name" }).click();
  await expect(sheet.getByRole("button", { name: "Looks right: Email" })).toBeFocused();
  await sheet.getByRole("button", { name: "Create client" }).click();
  await expect(sheet.getByRole("alert").filter({ hasText: "Not saved yet." })).toHaveText("Not saved yet. Look at what Spector filled in: Email, Address, and Website. Then press Create client again.");
  await expect(sheet.getByRole("alert").filter({ hasText: "Not saved yet." })).toBeInViewport();
  await shot(page, "fill-2-stopped");
  await sheet.getByRole("button", { name: "Leave out Website" }).click();
  await sheet.getByRole("button", { name: "They all look right" }).click();
  await expect(sheet.getByText("You've looked at everything Spector filled in.")).toBeVisible();
  await sheet.getByRole("button", { name: "Create client" }).click();
  await expect(page.getByText("Client created", { exact: true })).toBeVisible();

  await page.goto(`/clients/${await clientIdByName(NAME)}`);
  const about = page.locator("#content");
  await expect(about.getByText(ADDRESS).filter({ visible: true }).first()).toBeVisible();
  await expect(about.getByText("(206) 555-0163").filter({ visible: true }).first()).toBeVisible();
  await expect(about.getByText("northlakecold.example", { exact: true }).filter({ visible: true })).toHaveCount(0);
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 375, height: 760 }, hasTouch: true, isMobile: true });

  test("someone is added to a client from their signature", async ({ page }) => {
    await page.goto(`/clients/${await clientIdByName(BELLHAVEN)}`);
    const add = page.getByRole("button", { name: "Add person" }).filter({ visible: true }).first();
    await expectHydrated(add);
    await add.click();
    const sheet = page.getByRole("dialog", { name: "Add person" });
    await fillFrom(sheet, SIGNATURE);
    await expect(sheet.getByRole("textbox", { name: "First name" })).toHaveValue("Ines");
    await expect(sheet.getByRole("textbox", { name: "Title" })).toHaveValue("Director of Operations");
    await sheet.getByRole("heading", { name: "Create person" }).scrollIntoViewIfNeeded();
    await fits(page, sheet);
    await expectAccessible(page);
    await shot(page, "fill-3-person-phone");
    await sheet.getByRole("button", { name: "They all look right" }).click();
    await sheet.getByRole("button", { name: "Create person" }).click();
    await expect(page.getByText("Person added")).toBeVisible();
    await expect(page.getByText("Ines Calloway").filter({ visible: true }).first()).toBeVisible();
  });

  test("a pasted list is imported, and only those who were ticked", async ({ page }) => {
    await page.goto("/clients/people");
    await expectHydrated(page.getByRole("table", { name: "People" }));
    const open = page.getByRole("button", { name: "Import", exact: true }).first();
    await expectHydrated(open);
    await open.click();
    const sheet = page.getByRole("dialog", { name: "Import people" });
    await sheet.getByRole("button", { name: /^Paste text instead/ }).click();
    await sheet.getByRole("textbox", { name: /^Paste / }).fill(CONTACTS);
    await sheet.getByRole("button", { name: "Read it" }).click();
    await expect(sheet.getByText("Spector found 2 people in what you pasted.")).toBeVisible();
    await expect(sheet.getByRole("button", { name: "Review", exact: true })).toBeDisabled();
    await fits(page, sheet);
    await expectAccessible(page);
    await shot(page, "fill-4-list-phone");
    await sheet.getByRole("checkbox", { name: "Tomas Reyes" }).click();
    await sheet.getByRole("button", { name: "Review 1 person" }).click();
    await sheet.getByRole("button", { name: "Import 1 person" }).click();
    await expect(sheet.getByText("Imported 1 person from Pasted text")).toBeVisible();
    await sheet.getByRole("button", { name: "Done" }).click();
    await page.goto("/clients/people?q=quayside");
    await expect(page.getByText("Tomas Reyes").filter({ visible: true }).first()).toBeVisible();
    await page.goto("/clients/people?q=adair");
    await expect(page.getByText("Wren Adair")).toHaveCount(0);
  });
});
