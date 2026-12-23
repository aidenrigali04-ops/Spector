import { readFile } from "node:fs/promises";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { AUTH_STATE, CONTRACT, expectAccessible, expectHydrated, matterIdByNumber } from "./docs-support";

/*
 * Offers and client instructions (O: firm operations, slice 3), on local mode's seeded firm. Dana logs an offer, two
 * counteroffers and an amended expiry, which show in order; records the client's instruction with who said it; and
 * adds an assessment that only counsel sees. The exported timeline carries no strategy. Priya, a paralegal, can log an
 * entry but sees no counsel notes and can't record an instruction. Walls and the database's refusals are proven in
 * packages/db/test/offer-timeline.test.ts.
 */

const negotiationsTab = (page: Page) => page.getByRole("tab", { name: "Negotiations" });

async function pick(page: Page, combobox: Locator, option: string) {
  await combobox.click();
  await page.getByRole("option", { name: option, exact: true }).click();
}

async function logEntry(page: Page, n: Locator, entry: { kind: string; ours?: boolean; amount?: string; expires?: string; source: string }) {
  await n.getByRole("button", { name: "Log an entry" }).click();
  const form = n.getByRole("form", { name: "Log an entry" });
  await pick(page, form.getByRole("combobox", { name: "What happened" }), entry.kind);
  if (entry.ours) await form.getByRole("radio", { name: "Our side" }).click();
  if (entry.amount) await form.getByLabel("Amount").fill(entry.amount);
  if (entry.expires) await form.getByLabel(/Expires|New expiry/).fill(entry.expires);
  await form.getByLabel("Source").fill(entry.source);
  await form.getByRole("button", { name: "Save entry" }).click();
  await expect(form).toBeHidden();
}

test.describe("offers and client instructions", () => {
  // The dev server compiles the matter page and the Negotiations tab on first open.
  test.setTimeout(180_000);
  const title = `Orbit settlement ${Date.now()}`;

  test.describe.configure({ mode: "serial" });

  test("as Dana: the timeline in order, the client's instruction, counsel's note, and an export without strategy", async ({ browser }) => {
    const context = await browser.newContext({ storageState: AUTH_STATE.dana });
    const page = await context.newPage();
    await page.goto(`/matters/${await matterIdByNumber(CONTRACT.number)}`);
    await expectHydrated(negotiationsTab(page));
    await negotiationsTab(page).click();

    await page.getByRole("button", { name: "New negotiation" }).click();
    const open = page.getByRole("form", { name: "New negotiation" });
    await open.getByLabel("Title").fill(title);
    await open.getByLabel("Other side").fill("Orbit Parts Inc");
    await open.getByRole("button", { name: "Start negotiation" }).click();
    const n = page.getByRole("article", { name: title });
    await expect(n).toBeVisible();

    await logEntry(page, n, { kind: "Offer", amount: "250000", source: "Orbit's letter of May 2" });
    await logEntry(page, n, { kind: "Counteroffer", ours: true, amount: "600000", source: "Our letter of May 9" });
    await logEntry(page, n, { kind: "Counteroffer", amount: "400000", source: "Orbit's email of May 14" });
    await logEntry(page, n, { kind: "Expiry amended", expires: "2027-06-30T17:00", source: "Call with Orbit's counsel" });
    const timeline = n.getByRole("list", { name: "Timeline" }).getByRole("listitem");
    await expect(timeline).toHaveCount(4);
    await expect(timeline.nth(0)).toContainText("Revision 1: Offer from Orbit Parts Inc");
    await expect(timeline.nth(1)).toContainText("Revision 2: Counteroffer from our side");
    await expect(timeline.nth(2)).toContainText("Revision 3: Counteroffer from Orbit Parts Inc");
    await expect(timeline.nth(3)).toContainText("Revision 4: Expiry amended");
    await expect(n.getByText("Waiting for the client's instruction")).toBeVisible();

    // The client's instruction names who said it; counsel's own view is a separate note.
    await n.getByRole("button", { name: "Record the client's instruction" }).click();
    const instruction = n.getByRole("form", { name: "Record the client's instruction" });
    await instruction.getByLabel("Who said it").fill("Marta Bell, CFO");
    await instruction.getByRole("button", { name: "Save instruction" }).click();
    await expect(instruction).toBeHidden();
    await expect(n.getByRole("region", { name: "Client's instructions" })).toContainText("Marta Bell, CFO");
    await expect(n.getByText("Client instructed")).toBeVisible();

    const strategy = "Settle anywhere above 450,000; trial risk on damages is high.";
    await n.getByRole("button", { name: "Add assessment or advice" }).click();
    const note = n.getByRole("form", { name: "Add assessment or advice" });
    await note.getByLabel("Assessment").fill(strategy);
    await note.getByRole("button", { name: "Save note" }).click();
    await expect(note).toBeHidden();
    await expect(n.getByRole("region", { name: "Counsel only" })).toContainText(strategy);
    await expectAccessible(page);

    // The export carries the timeline and the instruction, never counsel's note.
    const download = page.waitForEvent("download");
    await n.getByRole("button", { name: "Export timeline" }).click();
    const csv = await readFile((await (await download).path())!, "utf8");
    expect(csv).toContain("Orbit's email of May 14");
    expect(csv).not.toContain("trial risk");
    await context.close();
  });

  test("as Priya: a paralegal logs an entry but sees no strategy and records no instruction", async ({ browser }) => {
    const context = await browser.newContext({ storageState: AUTH_STATE.priya });
    const page = await context.newPage();
    await page.goto(`/matters/${await matterIdByNumber(CONTRACT.number)}`);
    await expectHydrated(negotiationsTab(page));
    await negotiationsTab(page).click();
    const n = page.getByRole("article", { name: title });
    await expect(n).toBeVisible();
    await expect(n.getByRole("region", { name: "Counsel only" })).toHaveCount(0);
    await expect(n.getByText("trial risk")).toHaveCount(0);
    await expect(n.getByRole("button", { name: "Record the client's instruction" })).toHaveCount(0);

    await logEntry(page, n, { kind: "Counteroffer", amount: "450000", source: "Orbit's fax of May 20" });
    await expect(n.getByRole("list", { name: "Timeline" }).getByRole("listitem")).toHaveCount(5);
    await context.close();
  });
});
