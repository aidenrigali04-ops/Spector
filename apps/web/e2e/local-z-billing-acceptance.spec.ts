import { mkdirSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { ACQUISITION, AUTH_STATE, clientIdByName, CONTRACT, expectAccessible, expectHydrated, LEASE, matterIdByNumber, RIDGEWAY, tabTo } from "./docs-support";

/*
 * Invoicing's acceptance list (M5, slice 7), as local mode's seeded firm uses it. Each row of "Acceptance" in
 * docs/phases/m5-invoicing.md names its test; these are the ones that go through every part at once.
 *
 *   Sam (attorney)     logs a week on the acquisition, bills it and asks Dana, who leads it, to approve
 *   Dana (owner)       approves it and sends it; the client pays from the email, pressing twice; it is paid everywhere
 *   Priya (paralegal)  opens every billing page there is, and finds her own time and expenses and nothing else
 *
 * Named to run last: it adds invoices and a payment, and the other billing specs count theirs.
 */

const SHOTS = process.env.SPECTOR_E2E_SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/accept-${name}.png`, fullPage: true });
};
const PORT = process.env.SPECTOR_E2E_PORT ?? "3100";
const MAIL = join(process.env.SPECTOR_E2E_DATA_DIR ?? join(process.cwd(), ".spector-data", `e2e-${PORT}`), "sent-email");
const PAYER = "bills@ridgeway-holdings.example";

/** Sam's rate on the acquisition is $525 an hour: 8.2 hours come to $4,305.00. */
const WEEK = [
  { daysAgo: 4, hours: "1.5", words: "Acceptance: read the draft purchase agreement" },
  { daysAgo: 3, hours: "2", words: "Acceptance: marked up the indemnity article" },
  { daysAgo: 2, hours: "0.5", words: "Acceptance: call with the client on the escrow" },
  { daysAgo: 1, hours: "3", words: "Acceptance: drafted the closing checklist" },
  { daysAgo: 0, hours: "1.2", words: "Acceptance: revised the disclosure schedules" },
];
const TOTAL = "$4,305.00";

interface Mail {
  kind: string;
  at: string;
  to: { address: string }[];
  subject: string;
  text: string;
  attachments: { filename: string }[];
}
const mails = (): Mail[] => {
  try {
    return readdirSync(MAIL)
      .filter((n) => n.endsWith(".json"))
      .map((n) => JSON.parse(readFileSync(join(MAIL, n), "utf8")) as Mail)
      .filter((m) => m.to.some((t) => t.address === PAYER))
      .sort((a, b) => a.at.localeCompare(b.at));
  } catch {
    return [];
  }
};

const toast = (page: Page, text: string | RegExp) => expect(page.getByRole("status").filter({ hasText: text }).first()).toBeVisible();
/** A tab's count on the list: "Draft 3 $3,875.00". */
const countOf = async (page: Page, tab: string) => {
  const text = await page.getByRole("navigation", { name: "Invoice status" }).getByRole("link", { name: new RegExp(`^${tab}\\b`) }).innerText();
  return Number(text.split("\n").map((t) => t.trim()).filter(Boolean)[1]);
};
/** Shift+Tab to something above, as a person would on a long page. */
const tabBackTo = async (page: Page, target: Locator) => {
  for (let i = 0; i < 60; i += 1) {
    if (await target.evaluate((el) => el === document.activeElement)) return;
    await page.keyboard.press("Shift+Tab");
  }
  throw new Error(`Shift+Tab never reached ${target}`);
};
/** To the list by its own link, not by loading it afresh: what a person clicking there would see. */
const backToList = async (page: Page) => {
  await page.locator('main a[href="/invoices"]').first().click();
  await expect(page).toHaveURL(/\/invoices$/);
  await expect(page.getByRole("navigation", { name: "Invoice status" })).toBeVisible();
};

test.describe.configure({ mode: "serial" });
test.setTimeout(240_000);

let draftUrl = "";
let number = "";
let payUrl = "";
/** The email of that kind about this invoice. */
const about = (kind: string) => mails().find((m) => m.kind === kind && m.subject.includes(number));

test.describe("a week of work", () => {
  test.use({ storageState: AUTH_STATE.sam });

  test("Sam logs five days, bills them and asks for approval", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/invoices/time");
    const add = page.getByRole("button", { name: "New entry" });
    await expectHydrated(add);
    for (const day of WEEK) {
      await add.click();
      const sheet = page.getByRole("dialog", { name: "New time entry" });
      const matter = sheet.getByRole("combobox", { name: "Matter" });
      await matter.selectOption({ label: await matter.locator("option", { hasText: ACQUISITION.name }).first().innerText() });
      const date = sheet.getByLabel("Date");
      const today = await date.inputValue();
      await date.fill(new Date(Date.parse(`${today}T00:00:00Z`) - day.daysAgo * 86_400_000).toISOString().slice(0, 10));
      await sheet.getByRole("textbox", { name: "Time" }).fill(day.hours);
      await sheet.getByRole("textbox", { name: "Narrative" }).fill(day.words);
      await sheet.getByRole("button", { name: "Record time" }).click();
      await toast(page, `Recorded ${day.hours}`);
      await expect(sheet).toHaveCount(0);
    }
    await shot(page, "1-week");

    await page.goto("/invoices");
    const create = page.getByRole("button", { name: "Create invoice" });
    await expectHydrated(create);
    await create.click();
    const dialog = page.getByRole("dialog", { name: "New invoice" });
    await dialog.getByRole("combobox", { name: "Matter" }).click();
    await page.getByRole("option", { name: `${RIDGEWAY} · ${ACQUISITION.name}` }).click();
    await dialog.getByRole("button", { name: "Start draft" }).click();
    await expect(page).toHaveURL(/\/invoices\/[0-9a-f-]{36}\/edit$/);
    draftUrl = page.url().replace(/\/edit$/, "");
    await expectHydrated(page.getByRole("button", { name: "Review invoice" }));

    if ((await page.getByRole("textbox", { name: "Recipient 1 email" }).count()) === 0) await page.getByRole("button", { name: "Add recipient" }).click();
    await page.getByRole("textbox", { name: "Recipient 1 name" }).fill("Ridgeway bills");
    await page.getByRole("textbox", { name: "Recipient 1 email" }).fill(PAYER);
    await page.getByRole("button", { name: /^Add unbilled work \(\d+\)$/ }).click();
    const sheet = page.getByRole("dialog", { name: "Add unbilled work" });
    await expect(sheet.getByRole("checkbox", { name: new RegExp(WEEK[0]!.words) })).toBeVisible();
    // Other specs leave work on this matter: this bill is for the week alone.
    for (const box of await sheet.getByRole("checkbox").all()) await box.uncheck();
    for (const day of WEEK) await sheet.getByRole("checkbox", { name: new RegExp(day.words) }).check();
    await expect(sheet.getByText(`5 selected · ${TOTAL}`)).toBeVisible();
    await sheet.getByRole("button", { name: "Add 5 items" }).click();
    await expect(page.getByTestId("invoice-total")).toHaveText(TOTAL);
    await expect(page.getByRole("status").filter({ hasText: "Draft saved" })).toBeVisible();

    await page.getByRole("button", { name: "Review invoice" }).click();
    const review = page.getByRole("dialog", { name: "Review invoice" });
    await expect(review.getByText("Needs Dana Okafor's approval")).toBeVisible();
    await review.getByRole("textbox", { name: /Note to the approver/ }).fill("The week on the acquisition");
    await review.getByRole("button", { name: "Request approval" }).click();
    await expect(page).toHaveURL(draftUrl);
    await expect(page.getByText("Waiting for Dana Okafor's approval")).toBeVisible();
    await shot(page, "2-asked");
  });
});

test.describe("approved, sent and paid", () => {
  test.use({ storageState: AUTH_STATE.dana });

  test("Dana approves the week and sends it; the list changes with it, and the client pays once", async ({ page, browser }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/invoices");
    await expectHydrated(page.getByRole("button", { name: "Create invoice" }));
    const drafts = await countOf(page, "Draft");
    const outstanding = await countOf(page, "Outstanding");
    const paid = await countOf(page, "Paid");
    await expect(page.getByText(/waiting for your approval/)).toBeVisible();
    await page.locator(`main a[href="${new URL(draftUrl).pathname}"]`).first().click();
    await expect(page.getByText("The week on the acquisition")).toBeVisible();
    for (const day of WEEK) await expect(page.getByText(day.words).first()).toBeVisible();
    const approve = page.getByRole("button", { name: "Approve" });
    await expectHydrated(approve);
    await approve.click();
    await page.getByRole("dialog", { name: "Approve this draft?" }).getByRole("button", { name: "Approve" }).click();
    await expect(page.getByText(/^Approved by Dana Okafor/)).toBeVisible();

    await page.goto(`${draftUrl}/edit`);
    const reviewButton = page.getByRole("button", { name: "Review invoice" });
    await expectHydrated(reviewButton);
    await reviewButton.click();
    await page.getByRole("dialog", { name: "Review invoice" }).getByRole("button", { name: "Finalize and send…" }).click();
    const send = page.getByRole("dialog", { name: "Send invoice" });
    await expect(send.getByTestId("email-preview")).toContainText(TOTAL);
    await send.getByRole("button", { name: "Send", exact: true }).click();
    await toast(page, `Invoice sent to ${PAYER}`);
    number = (await page.getByRole("heading", { level: 1 }).first().innerText()).match(/ML-\d{4}-\d{4}/)?.[0] ?? "";
    expect(number).toMatch(/^ML-/);

    const mail = about("invoice");
    expect(mail).toMatchObject({ attachments: [{ filename: expect.stringMatching(/\.pdf$/) }] });
    expect(mail!.text).toContain(TOTAL);
    payUrl = mail!.text.match(/https?:\/\/\S+\/pay\/[A-Za-z0-9_-]{43}/)![0];

    await backToList(page);
    expect([await countOf(page, "Draft"), await countOf(page, "Outstanding"), await countOf(page, "Paid")]).toEqual([drafts - 1, outstanding + 1, paid]);
    await expect(page.getByRole("table", { name: "Invoices" }).getByRole("row").filter({ hasText: number })).toContainText("Open");

    // The client, who never signs in, presses Pay twice.
    const client = await browser.newContext({ storageState: undefined });
    const pay = await client.newPage();
    await pay.goto(payUrl);
    await expect(pay.getByTestId("pay-amount")).toHaveText(TOTAL);
    await pay.getByRole("button", { name: /4242 4242 4242 4242/ }).click();
    await pay.getByRole("button", { name: `Pay ${TOTAL}` }).dblclick();
    await expect(pay.getByTestId("pay-paid")).toContainText("Paid in full");
    await expect(pay.getByRole("button", { name: /^Pay \$/ })).toHaveCount(0);
    // The link shows this invoice and the way back to nothing else.
    expect(await pay.locator("a[href]").evaluateAll((all) => all.map((a) => new URL((a as HTMLAnchorElement).href).pathname).filter((p) => !p.startsWith("/pay/")))).toEqual([]);
    await shot(pay, "3-paid");
    await client.close();

    await expect.poll(() => about("receipt")?.text).toContain(TOTAL);
    expect(mails().filter((m) => m.kind === "receipt" && m.subject.includes(number))).toHaveLength(1);

    await page.goto(draftUrl);
    const received = page.getByRole("table", { name: "Payments" }).locator("tbody tr").filter({ hasText: "Card •••• 4242" });
    await expect(received).toHaveCount(1);
    await expect(received).toContainText(TOTAL);
    await backToList(page);
    expect([await countOf(page, "Draft"), await countOf(page, "Outstanding"), await countOf(page, "Paid")]).toEqual([drafts - 1, outstanding, paid + 1]);

    // On the client's record, beside the rest of what is known about them.
    await page.goto(`/clients/${await clientIdByName(RIDGEWAY)}`);
    const billing = page.getByRole("region", { name: /^Billing/ });
    await expect(billing.getByRole("listitem").filter({ hasText: number })).toContainText("Paid");
    await expect(billing.getByRole("listitem").filter({ hasText: number })).toContainText(TOTAL);
    await shot(page, "4-client");
  });

  test("a finalized invoice has no way to be edited", async ({ page }) => {
    await page.goto(`${draftUrl}/edit`);
    await expect(page).toHaveURL(draftUrl);
    await expect(page.getByRole("link", { name: "Edit invoice" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Delete draft" })).toHaveCount(0);
    const more = page.getByRole("button", { name: "More", exact: true });
    await expectHydrated(more);
    await more.click();
    await expect(page.getByRole("menuitem", { name: "Issue credit note" })).toBeVisible();
    await expect(page.getByRole("menuitem", { name: "Void invoice" })).toHaveCount(0);
  });

  test("an invoice is written and finalized from the keyboard alone, and its link is dead once it is voided", async ({ page, browser }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/invoices");
    const create = page.getByRole("button", { name: "Create invoice" });
    await expectHydrated(create);
    await tabTo(page, create, 80);
    await page.keyboard.press("Enter");
    const dialog = page.getByRole("dialog", { name: "New invoice" });
    const matter = dialog.getByRole("combobox", { name: "Matter" });
    if (!(await matter.evaluate((el) => el === document.activeElement))) await tabTo(page, matter);
    await page.keyboard.press("Enter");
    const wanted = page.getByRole("option", { name: new RegExp(CONTRACT.name) });
    await expect(wanted).toBeVisible();
    // The options are the matters: down to the one wanted, however many come before it.
    for (let i = 0; i < 30 && !(await wanted.evaluate((el) => el === document.activeElement || el.hasAttribute("data-highlighted"))); i += 1) await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await expect(matter).toContainText(CONTRACT.name);
    await tabTo(page, dialog.getByRole("button", { name: "Start draft" }));
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/invoices\/[0-9a-f-]{36}\/edit$/);
    await expectHydrated(page.getByRole("button", { name: "Review invoice" }));

    await tabTo(page, page.getByRole("button", { name: "Add item" }), 80);
    await page.keyboard.press("Enter");
    await expect(page.getByRole("menuitem", { name: "Time" })).toBeVisible();
    for (let i = 0; i < 6 && !(await page.getByRole("menuitem", { name: "Time" }).evaluate((el) => el === document.activeElement)); i += 1) await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    const words = page.getByRole("textbox", { name: "Line 1 description" });
    await expect(words).toBeFocused();
    await page.keyboard.type("Acceptance: typed without a mouse");
    await tabTo(page, page.getByRole("textbox", { name: "Line 1 hours" }));
    await page.keyboard.type("2");
    await tabTo(page, page.getByRole("textbox", { name: "Line 1 rate" }));
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.type("400");
    await expect(page.getByTestId("invoice-total")).toHaveText("$800.00");
    await expect(page.getByRole("status").filter({ hasText: "Draft saved" })).toBeVisible();
    await tabBackTo(page, page.getByRole("button", { name: "Review invoice" }));
    await page.keyboard.press("Enter");
    const review = page.getByRole("dialog", { name: "Review invoice" });
    await tabTo(page, review.getByRole("button", { name: "Finalize invoice" }), 20);
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/invoices\/[0-9a-f-]{36}$/);
    await expect(page.getByRole("heading", { level: 1 }).first()).toContainText(/ML-\d{4}-\d{4}/);

    // Its link, then the same link after it is voided.
    const open = page.getByRole("button", { name: "Open payment page" });
    await expectHydrated(open);
    const popup = page.waitForEvent("popup");
    await open.click();
    const link = await popup;
    await link.waitForURL(/\/pay\/[A-Za-z0-9_-]{43}$/);
    const more = page.getByRole("button", { name: "More", exact: true });
    await more.click();
    await page.getByRole("menuitem", { name: "Void invoice" }).click();
    const voiding = page.getByRole("dialog", { name: "Void invoice" });
    await voiding.getByRole("textbox").fill("Acceptance: a test of the keyboard");
    await voiding.getByRole("button", { name: "Void invoice" }).click();
    await expect(page.getByText("Void", { exact: true }).first()).toBeVisible();
    const client = await browser.newContext({ storageState: undefined });
    const pay = await client.newPage();
    await pay.goto(link.url());
    await expect(pay.getByRole("heading", { name: /^Invoice ML-\d{4}-\d{4} was voided$/ })).toBeVisible();
    await expect(pay.getByRole("button")).toHaveCount(0);
    await expect(pay.getByText("$800.00")).toHaveCount(0);
    await client.close();
  });
});

// ───────────────────────────── every page there is ─────────────────────────────

const APP = join(process.cwd(), "src/app/(paper)/(app)");
/** Every page under a folder of the app, as its address with the folder names left in: `/invoices/[id]/edit`. */
const pagesUnder = (folder: string): string[] =>
  readdirSync(join(APP, folder), { recursive: true, encoding: "utf8" })
    .filter((f) => f === "page.tsx" || f.endsWith("/page.tsx"))
    .map((f) => `/${folder}/${f}`.replace(/\/page\.tsx$/, ""))
    .sort();
const PAGES = [...pagesUnder("invoices"), ...pagesUnder("settings/invoicing")];
/** What stands for `[id]` in each: read off the lists by the test that opens them all. */
const addressed: { pattern: string; address: string }[] = [];

test.describe("every billing page", () => {
  test("opens for the owner, passes axe, and fits a phone", async ({ browser }) => {
    expect(PAGES.length).toBeGreaterThan(14);
    const context = await browser.newContext({ storageState: AUTH_STATE.dana, viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    const firstLink = async (list: string, inside: RegExp) => {
      await page.goto(list);
      await expect(page.locator("main")).toContainText(/\w/);
      await expect.poll(async () => (await page.locator("main a[href]").evaluateAll((all) => all.map((a) => a.getAttribute("href")!))).some((h) => inside.test(h)), { timeout: 15_000 }).toBe(true);
      return (await page.locator("main a[href]").evaluateAll((all) => all.map((a) => a.getAttribute("href")!))).find((h) => inside.test(h))!;
    };
    const ids: Record<string, string> = {
      "/invoices/[id]": new URL(draftUrl).pathname,
      "/invoices/[id]/edit": `${await firstLink("/invoices?tab=draft", /^\/invoices\/[0-9a-f-]{36}$/)}/edit`,
      "/invoices/retainers/[id]": await firstLink("/invoices/retainers", /^\/invoices\/retainers\/[0-9a-f-]{36}$/),
    };
    for (const pattern of PAGES) {
      // A billing run starts from this page's button; the runs' own spec opens one.
      if (pattern === "/invoices/runs/[id]") continue;
      const address = pattern.includes("[") ? ids[pattern] : pattern;
      expect(address, `no address for ${pattern}: give it one above`).toBeTruthy();
      addressed.push({ pattern, address: address! });
      await page.setViewportSize({ width: 1440, height: 900 });
      const res = await page.goto(address!);
      expect(res!.status(), address).toBe(200);
      await expect(page.locator("main")).toContainText(/\w/);
      await expect(page.locator("main [aria-busy=true]")).toHaveCount(0);
      await expectAccessible(page);
      await page.setViewportSize({ width: 390, height: 844 });
      await expect.configure({ soft: true }).poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth), { message: `${address} is wider than a phone` }).toBeLessThanOrEqual(0);
    }
    await context.close();
  });

  test("shows a paralegal their own time, expenses and rate, and nothing else", async ({ browser }) => {
    const context = await browser.newContext({ storageState: AUTH_STATE.priya, viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    const own = ["/invoices/time", "/invoices/expenses"];
    const main = page.locator("main");
    for (const { address } of addressed) {
      const res = await page.goto(address);
      expect(res!.status(), address).toBeLessThan(500);
      await expect(main.or(page.getByText(/not found|can't find/i)).first()).toContainText(/\w/);
      await page.waitForLoadState("networkidle");
      const text = await page.locator("body").innerText();
      // Invoices leads a paralegal to their own time, whose hours and amounts are theirs to see.
      const at = new URL(page.url()).pathname;
      if (own.includes(at)) continue;
      // Their own hourly rate is theirs to see too, and nobody else's.
      if (at === "/invoices/rates") {
        expect(text.match(/\$[\d,.]+/g), address).toEqual(["$175.00"]);
        for (const other of ["Dana Okafor", "Sam Reyes", RIDGEWAY]) expect(text, address).not.toContain(other);
        await expect(main.getByRole("button", { name: /Set|Save|Add|Delete/ }), address).toHaveCount(0);
        continue;
      }
      // No number of an invoice, no amount, and nothing to press but the way back.
      expect(text, address).not.toMatch(/ML-\d{4}-\d{4}/);
      expect(text, address).not.toMatch(/\$\d/);
      expect(text, address).not.toContain(RIDGEWAY);
      await expect(main.getByRole("button", { name: /Save|Create|Request|Add|Finalize|Export|Record/ }), address).toHaveCount(0);
    }
    await page.goto("/invoices");
    await expect(page).toHaveURL(/\/invoices\/time$/);
    await expect(page.getByRole("navigation", { name: "Billing" }).getByRole("link")).toHaveText(["Time", "Expenses"]);
    await expect(page.locator("main")).not.toContainText("Sam Reyes");
    await expect(page.locator("main")).not.toContainText(WEEK[0]!.words);

    // The addresses that aren't pages.
    expect((await page.request.get(`${draftUrl}/pdf`)).status()).toBe(404);
    const lease = await matterIdByNumber(LEASE.number);
    for (const at of [`matter/${lease}`, `matter/${await matterIdByNumber(CONTRACT.number)}`, `client/${await clientIdByName(RIDGEWAY)}`]) {
      const read = await page.request.get(`/api/billing/records/${at}`);
      expect(await read.text(), at).not.toMatch(/cents|number/i);
    }

    // Where billing shows outside Invoices.
    await page.goto(`/matters/${lease}`);
    await expect(page.getByRole("heading", { name: LEASE.name }).first()).toBeVisible();
    await page.waitForLoadState("networkidle");
    await expect(page.getByRole("region", { name: /^Billing/ })).toHaveCount(0);
    await page.goto("/clients");
    await expect(page.getByRole("columnheader").first()).toBeVisible();
    await expect(page.getByRole("columnheader", { name: /^Due/ })).toHaveCount(0);
    await context.close();
  });
});
