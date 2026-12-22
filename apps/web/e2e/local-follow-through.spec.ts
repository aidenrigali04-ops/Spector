import { expect, test, type Page } from "@playwright/test";
import {
  AUTH_STATE,
  CONTRACT,
  expectAccessible,
  expectHydrated,
  matterIdByNumber,
} from "./docs-support";

/*
 * Status and follow-through (M1 Slice 8), on local mode's seeded firm. Dana adds a waiting item in two parts, logs one
 * as received and accepts it: the item reads Partly satisfied, and the status pane counts it. A client update she
 * confirms delivered becomes the matter's last verified client contact. Walls, the attorney-only moves and the counts
 * for Sam and Priya are proven in packages/db/test/follow-through.test.ts.
 */

const statusPane = (page: Page) => page.getByRole("region", { name: "Status" });

test.describe("follow-through on a matter, as Dana", () => {
  test.use({ storageState: AUTH_STATE.dana });
  // The dev server compiles the matter page, three sheets and the waiting list on first open.
  test.setTimeout(180_000);

  test("a waiting item in two parts is partly satisfied; a delivered update is the last client contact", async ({
    page,
  }) => {
    const stamp = Date.now();
    const expected = `Certified payment ledger ${stamp}`;
    const body = `We filed the response and will call after the hearing ${stamp}.`;
    const matterId = await matterIdByNumber(CONTRACT.number);
    await page.goto(`/matters/${matterId}`);
    await expectHydrated(page.getByRole("button", { name: "Add a waiting item" }));
    await expect(statusPane(page)).toBeVisible();

    // A waiting item with two parts.
    await page.getByRole("button", { name: "Add a waiting item" }).click();
    const sheet = page.getByRole("dialog", { name: "Add a waiting item" });
    await sheet.getByLabel("Expected result").fill(expected);
    await sheet.getByLabel("From").fill("Orbit Parts Inc");
    await sheet.getByLabel("Parts").fill("January to June\nJuly to December");
    await sheet.getByRole("button", { name: "Add waiting item" }).click();
    await expect(sheet).toBeHidden();
    const item = page.getByRole("article", { name: `${expected} from Orbit Parts Inc` });
    await expect(item).toBeVisible();

    // The first part comes back and Dana, an attorney, accepts it; the second is still owed.
    await item.getByRole("button", { name: "Received: January to June" }).click();
    const received = page.getByRole("dialog", { name: "Received: January to June" });
    await received.getByLabel("What came back").fill("Ledger pages 1 to 40, certified.");
    await received.getByRole("button", { name: "Log it" }).click();
    await expect(page.getByText("Logged as received")).toBeVisible();
    await item.getByRole("button", { name: "Accept January to June" }).click();
    await expect(page.getByText("Part accepted")).toBeVisible();
    await expect(item.getByText("Partly satisfied")).toBeVisible();
    await expect(statusPane(page)).toContainText(/partly satisfied/);

    // A client update, sent and then confirmed delivered, moves the last verified contact.
    await page.getByRole("button", { name: "Add a client update" }).click();
    const update = page.getByRole("dialog", { name: "Add a client update" });
    await update.getByLabel("What the client is told").fill(body);
    await update.getByRole("combobox", { name: "Status" }).click();
    await page.getByRole("option", { name: "Already sent" }).click();
    await update.getByRole("button", { name: /^Add/ }).click();
    await expect(update).toBeHidden();
    await page.getByRole("button", { name: `Move the update: ${body.slice(0, 40)}` }).click();
    await page.getByRole("menuitem", { name: "Confirm delivered" }).click();
    await expect(page.getByText("Delivery confirmed")).toBeVisible();
    await expect(statusPane(page)).toContainText("delivered update");
    await expectAccessible(page);

    // The firm's waiting list, filtered to the matter, has the item.
    await page.goto(`/clients/waiting?tab=open&matter=${matterId}`);
    await expect(
      page.getByRole("article", { name: `${expected} from Orbit Parts Inc` }),
    ).toBeVisible();
    await expectAccessible(page);
  });
});
