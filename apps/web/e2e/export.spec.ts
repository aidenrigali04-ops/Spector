import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { AUTH_STATE, createTestClient, deleteClientsNamedLike, expectAccessible, expectHydrated, latestAudit } from "./support";

/*
 * Export, as HubSpot's: the view as its table shows it, or the rows selected, as CSV or Excel. What
 * someone typed as a formula stays text, and the audit log says who took the file. At Hale & Ortiz
 * LLP; every name is invented.
 */

const PREFIX = "Exportwork";
const DAY = String.raw`\d{4}-\d{2}-\d{2}`;
const bulk = (page: Page) => page.getByRole("toolbar", { name: "Selected clients" });
const toasts = (page: Page) => page.getByRole("status", { name: "Notifications" });
const table = (page: Page) => page.getByRole("table", { name: "Clients" });
const range = (page: Page) => page.getByText(/^\d+–\d+ of \d+$/);

test.describe("export at Hale & Ortiz LLP", () => {
  test.use({ storageState: AUTH_STATE.rachel });
  const clean = async () => {
    await deleteClientsNamedLike(PREFIX);
    await deleteClientsNamedLike(`=${PREFIX}`);
  };
  test.beforeEach(async () => {
    await clean();
    await createTestClient(`${PREFIX} Alder LLC`, { status: "lead", phone: "+1 555-0141" });
    await createTestClient(`${PREFIX} Birch LLC`);
    // Someone typed a formula as a name.
    await createTestClient(`=${PREFIX} Cedar LLC`);
  });
  test.afterAll(clean);

  test("Export view downloads the filtered clients as CSV, and the audit log has it", async ({ page }) => {
    const before = await latestAudit("clients.exported");
    await page.goto(`/clients?q=${PREFIX}`);
    await expect(range(page)).toHaveText("1–3 of 3");
    const actions = page.getByRole("button", { name: "Actions" });
    await expectHydrated(actions);
    await actions.click();
    await page.getByRole("menuitem", { name: "Export view" }).click();
    const dialog = page.getByRole("dialog", { name: "Export view" });
    await expect(dialog).toContainText("3 clients");
    await expect(dialog.getByRole("radio", { name: /CSV/ })).toBeChecked();
    await expectAccessible(page);

    const downloading = page.waitForEvent("download");
    await dialog.getByRole("button", { name: "Export" }).click();
    const download = await downloading;
    expect(download.suggestedFilename()).toMatch(new RegExp(`^Clients – All clients – ${DAY}\\.csv$`));
    const csv = await readFile((await download.path())!, "utf8");
    // A byte-order mark, so Excel reads the names as UTF-8.
    expect(csv.startsWith("﻿")).toBe(true);
    const lines = csv.slice(1).split("\r\n").filter(Boolean);
    expect(lines[0]).toBe("Name,Status,Attorney,Practice area,Open matters,Last activity,Email,Phone,Created");
    expect(lines).toHaveLength(4);
    // The formula stays text, and so does a phone number's plus.
    expect(lines.filter((l) => l.startsWith(`'=${PREFIX} Cedar LLC,Client,`))).toHaveLength(1);
    const alder = lines.find((l) => l.startsWith(`${PREFIX} Alder LLC,Lead,`));
    expect(alder).toMatch(new RegExp(`,'\\+1 555-0141,${DAY}$`));
    await expect(toasts(page).getByText("Exported 3 clients")).toBeVisible();
    await expect(dialog).toBeHidden();

    await expect.poll(async () => (await latestAudit("clients.exported"))?.id).not.toBe(before?.id);
    expect(await latestAudit("clients.exported")).toMatchObject({
      summary: "Exported 3 clients to CSV",
      details: { format: "csv", count: 3, view: "All clients" },
    });
  });

  test("Export from the bulk bar downloads only the selection, as Excel", async ({ page }) => {
    const before = await latestAudit("clients.exported");
    await page.goto(`/clients?q=${PREFIX}`);
    await expect(range(page)).toHaveText("1–3 of 3");
    const alder = table(page).getByRole("checkbox", { name: `Select ${PREFIX} Alder LLC` });
    await expectHydrated(alder);
    await alder.click();
    await table(page).getByRole("checkbox", { name: `Select ${PREFIX} Birch LLC` }).click();
    await bulk(page).getByRole("button", { name: "Export" }).click();
    const dialog = page.getByRole("dialog", { name: "Export 2 clients" });
    await dialog.getByRole("radio", { name: /Excel/ }).click();

    const downloading = page.waitForEvent("download");
    await dialog.getByRole("button", { name: "Export" }).click();
    const download = await downloading;
    expect(download.suggestedFilename()).toMatch(new RegExp(`^Clients – All clients – ${DAY}\\.xlsx$`));
    // A stored zip: the sheet's XML sits in the file as written.
    const xlsx = (await readFile((await download.path())!)).toString("utf8");
    expect(xlsx.startsWith("PK")).toBe(true);
    expect(xlsx).toContain(`<t xml:space="preserve">${PREFIX} Alder LLC</t>`);
    expect(xlsx).toContain(`<t xml:space="preserve">${PREFIX} Birch LLC</t>`);
    expect(xlsx).not.toContain(`${PREFIX} Cedar LLC`);
    await expect(toasts(page).getByText("Exported 2 clients")).toBeVisible();

    await expect.poll(async () => (await latestAudit("clients.exported"))?.id).not.toBe(before?.id);
    expect(await latestAudit("clients.exported")).toMatchObject({
      summary: "Exported 2 clients to Excel",
      details: { format: "xlsx", count: 2, view: "All clients" },
    });
  });
});
