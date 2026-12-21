import { expect, test, type Page } from "@playwright/test";
import { AUTH_STATE, CONTRACT, expectAccessible, expectHydrated, matterIdByNumber } from "./docs-support";

/*
 * The discovery register (O: firm operations, slice 4), on local mode's seeded firm. Dana files a set served on her
 * client, adds a request with three subparts, answers two, and finds the third under Late. Replacing an answer keeps
 * the earlier version. Walls and attorney-only decisions are proven in packages/db/test/discovery-register.test.ts.
 */

const discoveryTab = (page: Page) => page.getByRole("tab", { name: "Discovery" });
const itemButton = (page: Page, label: string) => page.getByRole("button", { name: new RegExp(`^${label.replace(/[()]/g, "\\$&")} `) });

test.describe("the discovery register, as Dana", () => {
  test.use({ storageState: AUTH_STATE.dana });

  test("a request with three subparts, one overdue; replacing an answer keeps the first", async ({ page }) => {
    const title = `Orbit's first interrogatories ${Date.now()}`;
    await page.goto(`/matters/${await matterIdByNumber(CONTRACT.number)}`);
    await expectHydrated(discoveryTab(page));
    await discoveryTab(page).click();

    await page.getByRole("button", { name: "New set" }).click();
    const form = page.getByRole("form", { name: "New discovery set" });
    await form.getByLabel("Title").fill(title);
    await form.getByLabel("Served by").fill("Orbit Parts Inc");
    await form.getByLabel("Responses due").fill("2020-01-15");
    await form.getByRole("button", { name: "Add set" }).click();
    const set = page.getByRole("article", { name: title });
    await expect(set).toBeVisible();

    await set.getByRole("button", { name: "Add request" }).click();
    await set.getByLabel("Number").fill("3");
    await set.getByLabel("Request text").fill("Identify every supplier of flight-control parts.");
    await set.getByRole("button", { name: "Save request" }).click();
    await expect(itemButton(page, "3")).toBeVisible();

    // Three subparts, added from the request's own panel.
    await itemButton(page, "3").click();
    for (const [letter, text] of [
      ["a", "Name each supplier."],
      ["b", "State each contract's dates."],
      ["c", "Identify who approved each contract."],
    ] as const) {
      await set.getByRole("button", { name: "Add subpart" }).click();
      await set.getByLabel("Subpart text").fill(text);
      await set.getByRole("button", { name: "Save subpart" }).click();
      await expect(itemButton(page, `3(${letter})`)).toBeVisible();
    }
    await itemButton(page, "3").click();

    // Answer (a) and (b); (c) stays owed past the set's deadline.
    for (const [label, answer] of [
      ["3(a)", "Orbit Parts Inc."],
      ["3(b)", "March 2024 to March 2026."],
    ] as const) {
      await itemButton(page, label).click();
      await set.getByRole("button", { name: "Record response" }).click();
      await set.getByRole("textbox", { name: "Response", exact: true }).fill(answer);
      await set.getByRole("button", { name: "Save response" }).click();
      await expect(page.getByText("Response recorded.")).toBeVisible();
      await itemButton(page, label).click();
    }
    await expect(itemButton(page, "3")).toContainText("Partly answered");
    await expect(itemButton(page, "3")).toContainText("2 of 3 subparts answered");
    await expect(itemButton(page, "3(c)")).toContainText("Late");
    await expectAccessible(page);

    // Late shows the request with only its overdue subpart.
    await page.getByRole("radio", { name: /^Late/ }).click();
    await expect(itemButton(page, "3(c)")).toBeVisible();
    await expect(itemButton(page, "3(a)")).toHaveCount(0);
    await page.getByRole("radio", { name: /^All/ }).click();

    // Replacing (a)'s answer: version 2 is current, version 1 is kept.
    await itemButton(page, "3(a)").click();
    await set.getByRole("button", { name: "Replace response" }).click();
    await set.getByRole("textbox", { name: "Response", exact: true }).fill("Orbit Parts Inc and Delta Machining LLC.");
    await set.getByRole("button", { name: "Save response" }).click();
    await expect(page.getByText("Version 2 recorded; version 1 is kept.")).toBeVisible();
    await expect(set.getByText(/^Version 2 \(current\)/)).toBeVisible();
    await expect(set.getByText(/^Version 1 ·/)).toBeVisible();
    await expect(set.getByText("Orbit Parts Inc.", { exact: true })).toBeVisible();
    await expect(itemButton(page, "3(a)")).toContainText("Supplemented");
    await expectAccessible(page);
  });
});
